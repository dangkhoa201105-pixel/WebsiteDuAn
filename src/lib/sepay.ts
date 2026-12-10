import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const confirmationPhrase = "I_UNDERSTAND_REAL_PAYMENTS";
const replayWindowSeconds = 300;

const webhookSchema = z.object({
	id: z.number().int().positive().safe(),
	gateway: z.string().min(1).max(100),
	transactionDate: z.string().min(1).max(100),
	accountNumber: z.string().min(1).max(100),
	subAccount: z.string().max(100).nullable().optional(),
	code: z.string().max(200).nullable().optional(),
	content: z.string().max(2000),
	transferType: z.enum(["in", "out", "IN", "OUT"]),
	transferAmount: z.number().int().nonnegative().safe(),
	referenceCode: z.string().max(200).nullable().optional(),
	accumulated: z.number().int().nonnegative().safe().optional(),
}).passthrough();

export type SePayMode = "live" | "test";
export type SePayWebhookData = z.infer<typeof webhookSchema>;

export class SePayConfigurationError extends Error {}

function isValidAmount(value: number) {
	return Number.isSafeInteger(value) && value > 0 && value <= 2_000_000_000;
}

function getConfiguredMode(mode: SePayMode) {
	if (mode === "live") {
		if (process.env.SEPAY_REAL_PAYMENTS_ENABLED !== "true" ||
			process.env.SEPAY_REAL_PAYMENTS_CONFIRMATION !== confirmationPhrase) {
			throw new SePayConfigurationError("Live SePay payments are not explicitly enabled");
		}
		const accountNumber = process.env.SEPAY_BANK_ACCOUNT?.trim();
		const bankBin = process.env.SEPAY_BANK_BIN?.trim();
		const webhookSecret = process.env.SEPAY_WEBHOOK_SECRET;
		const maxAmount = Number(process.env.SEPAY_MAX_PAYMENT_AMOUNT_VND);
		if (!accountNumber || !/^[0-9]{6,30}$/.test(accountNumber) ||
			!bankBin || !/^\d{6}$/.test(bankBin) ||
			!webhookSecret || webhookSecret.length < 16 || !isValidAmount(maxAmount)) {
			throw new SePayConfigurationError("Live SePay account, bank, webhook secret, and payment limit are required");
		}
		return { mode, accountNumber, bankBin, webhookSecret, maxAmount };
	}

	if (process.env.NODE_ENV === "production" || process.env.SEPAY_TEST_ENABLED !== "true") {
		throw new SePayConfigurationError("SePay Test mode is only available when explicitly enabled outside production");
	}
	const accountNumber = process.env.SEPAY_TEST_BANK_ACCOUNT?.trim();
	const bankBin = process.env.SEPAY_TEST_BANK_BIN?.trim();
	const webhookSecret = process.env.SEPAY_TEST_WEBHOOK_SECRET;
	const maxAmount = Number(process.env.SEPAY_TEST_MAX_PAYMENT_AMOUNT_VND ?? "2000000000");
	if (!accountNumber || !/^[0-9]{6,30}$/.test(accountNumber) ||
		!bankBin || !/^\d{6}$/.test(bankBin) ||
		!webhookSecret || webhookSecret.length < 16 || !isValidAmount(maxAmount)) {
		throw new SePayConfigurationError("SePay Test account, bank, webhook secret, and payment limit are required");
	}
	return { mode, accountNumber, bankBin, webhookSecret, maxAmount };
}

export function getSePayConfiguration(mode: SePayMode) {
	return getConfiguredMode(mode);
}

export function getSePayReadiness() {
	let liveReady = false;
	let testReady = false;
	try {
		getConfiguredMode("live");
		liveReady = true;
	} catch (error) {
		if (!(error instanceof SePayConfigurationError)) throw error;
	}
	try {
		getConfiguredMode("test");
		testReady = true;
	} catch (error) {
		if (!(error instanceof SePayConfigurationError)) throw error;
	}
	return { liveReady, testReady };
}

export function sePayModeForPaymentMethod(paymentMethod: string): SePayMode | null {
	if (paymentMethod === "SEPAY") return "live";
	if (paymentMethod === "SEPAY_TEST") return "test";
	return null;
}

function emvField(id: string, value: string) {
	if (value.length > 99) throw new SePayConfigurationError("VietQR field is too long");
	return `${id}${String(value.length).padStart(2, "0")}${value}`;
}

function crc16Ccitt(value: string) {
	let crc = 0xffff;
	for (const byte of Buffer.from(value, "utf8")) {
		crc ^= byte << 8;
		for (let bit = 0; bit < 8; bit += 1) {
			crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
			crc &= 0xffff;
		}
	}
	return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function buildSePayQrPayload(input: {
	bankBin: string;
	accountNumber: string;
	amount: number;
	paymentCode: string;
}) {
	if (!isValidAmount(input.amount)) throw new SePayConfigurationError("Payment amount is invalid");
	if (!/^\d{6}$/.test(input.bankBin) || !/^\d{6,30}$/.test(input.accountNumber) ||
		!/^BN[A-F0-9]{16}$/.test(input.paymentCode)) {
		throw new SePayConfigurationError("VietQR account details or payment reference are invalid");
	}
	const accountInfo = emvField("00", input.bankBin) +
		emvField("01", input.accountNumber) +
		emvField("02", "QRIBFTTA");
	const merchantAccount = emvField("00", "A000000727") + emvField("01", accountInfo);
	const fields = emvField("00", "01") +
		emvField("01", "12") +
		emvField("38", merchantAccount) +
		emvField("52", "0000") +
		emvField("53", "704") +
		emvField("54", String(input.amount)) +
		emvField("58", "VN") +
		emvField("62", emvField("08", input.paymentCode));
	const crcInput = `${fields}6304`;
	return `${crcInput}${crc16Ccitt(crcInput)}`;
}

export function verifySePaySignature(input: {
	rawBody: Uint8Array;
	timestampHeader: string | null;
	signatureHeader: string | null;
	nowSeconds?: number;
	secret: string;
}) {
	const { timestampHeader, signatureHeader, secret } = input;
	if (!timestampHeader || !/^\d{1,12}$/.test(timestampHeader) ||
		!signatureHeader || !/^sha256=[a-f0-9]{64}$/i.test(signatureHeader)) return false;
	const timestamp = Number(timestampHeader);
	const nowSeconds = input.nowSeconds ?? Math.floor(Date.now() / 1000);
	if (!Number.isSafeInteger(timestamp) || Math.abs(nowSeconds - timestamp) > replayWindowSeconds) return false;

	const expected = createHmac("sha256", secret)
		.update(`${timestampHeader}.`, "utf8")
		.update(input.rawBody)
		.digest();
	const received = Buffer.from(signatureHeader.slice("sha256=".length), "hex");
	return received.length === expected.length && timingSafeEqual(received, expected);
}

export async function verifySePayWebhook(request: Request, mode: SePayMode) {
	const configuration = getConfiguredMode(mode);
	const rawBody = new Uint8Array(await request.arrayBuffer());
	const signatureValid = verifySePaySignature({
		rawBody,
		timestampHeader: request.headers.get("x-sepay-timestamp"),
		signatureHeader: request.headers.get("x-sepay-signature"),
		secret: configuration.webhookSecret,
	});
	if (!signatureValid) throw new Error("INVALID_SEPAY_SIGNATURE");

	let body: unknown;
	try {
		body = JSON.parse(new TextDecoder().decode(rawBody));
	} catch {
		throw new Error("INVALID_SEPAY_WEBHOOK");
	}
	const parsed = webhookSchema.safeParse(body);
	if (!parsed.success) throw new Error("INVALID_SEPAY_WEBHOOK");
	return {
		configuration,
		data: parsed.data,
		payload: body,
	};
}

export function normalizeSePayReference(value: string) {
	return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function extractSePayPaymentCode(data: SePayWebhookData) {
	const content = normalizeSePayReference(data.content);
	const codeValue = data.code ? normalizeSePayReference(data.code) : "";
	const contentCode = content.match(/BN[A-F0-9]{16}/)?.[0];
	const candidate = codeValue.startsWith("BN") ? codeValue : contentCode;
	return candidate && content.includes(candidate) ? candidate : null;
}
