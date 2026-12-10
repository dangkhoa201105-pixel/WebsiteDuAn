import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import {
	buildSePayQrPayload,
	extractSePayPaymentCode,
	verifySePaySignature,
	type SePayWebhookData,
} from "../src/lib/sepay";

function parseTlv(payload: string) {
	const fields = new Map<string, string>();
	let offset = 0;
	while (offset < payload.length) {
		assert.ok(offset + 4 <= payload.length, "each TLV field must have a complete header");
		const id = payload.slice(offset, offset + 2);
		const length = Number(payload.slice(offset + 2, offset + 4));
		const valueStart = offset + 4;
		const valueEnd = valueStart + length;
		assert.ok(valueEnd <= payload.length, "each TLV field must contain its declared length");
		fields.set(id, payload.slice(valueStart, valueEnd));
		offset = valueEnd;
	}
	return fields;
}

function crc16Ccitt(payload: string) {
	let crc = 0xffff;
	for (const byte of Buffer.from(payload, "utf8")) {
		crc ^= byte << 8;
		for (let bit = 0; bit < 8; bit += 1) {
			crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
			crc &= 0xffff;
		}
	}
	return crc.toString(16).toUpperCase().padStart(4, "0");
}

test("VietQR payload encodes the bank account, exact amount, reference and CRC", () => {
	const paymentCode = "BN0123456789ABCDEF";
	const payload = buildSePayQrPayload({
		bankBin: "970436",
		accountNumber: "0123456789",
		amount: 5000,
		paymentCode,
	});
	const fields = parseTlv(payload);
	const merchantAccount = parseTlv(fields.get("38") ?? "");
	const bankAccount = parseTlv(merchantAccount.get("01") ?? "");
	const additionalData = parseTlv(fields.get("62") ?? "");

	assert.equal(fields.get("00"), "01");
	assert.equal(fields.get("01"), "12");
	assert.equal(merchantAccount.get("00"), "A000000727");
	assert.equal(bankAccount.get("00"), "970436");
	assert.equal(bankAccount.get("01"), "0123456789");
	assert.equal(bankAccount.get("02"), "QRIBFTTA");
	assert.equal(fields.get("54"), "5000");
	assert.equal(additionalData.get("08"), paymentCode);
	assert.equal(fields.get("63"), crc16Ccitt(payload.slice(0, -4)));
});

test("SePay signature verification rejects tampering and replayed timestamps", () => {
	const secret = "local-test-secret-that-is-long-enough";
	const timestamp = "1700000000";
	const body = Buffer.from('{"id":123,"transferType":"in"}');
	const signature = createHmac("sha256", secret)
		.update(`${timestamp}.`, "utf8")
		.update(body)
		.digest("hex");
	const headers = {
		rawBody: body,
		timestampHeader: timestamp,
		signatureHeader: `sha256=${signature}`,
		nowSeconds: Number(timestamp),
		secret,
	};

	assert.equal(verifySePaySignature(headers), true);
	assert.equal(verifySePaySignature({ ...headers, rawBody: Buffer.from("tampered") }), false);
	assert.equal(verifySePaySignature({ ...headers, nowSeconds: Number(timestamp) + 301 }), false);
	assert.equal(verifySePaySignature({ ...headers, signatureHeader: "sha256=invalid" }), false);
});

test("payment-reference extraction requires the exact generated code in transfer content", () => {
	const paymentCode = "BN0123456789ABCDEF";
	const data = {
		id: 123,
		gateway: "Vietcombank",
		transactionDate: "2026-11-25 12:00:00",
		accountNumber: "0123456789",
		content: `Thanh toan ${paymentCode}`,
		transferType: "in",
		transferAmount: 5000,
		code: paymentCode,
	} satisfies SePayWebhookData;

	assert.equal(extractSePayPaymentCode(data), paymentCode);
	assert.equal(extractSePayPaymentCode({ ...data, content: "Thanh toan BNAAAAAAAAAAAAAAAA" }), null);
});
