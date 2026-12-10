import type { VoucherDiscountType } from "@prisma/client";
import type { Prisma } from "@prisma/client";

export type VoucherTerms = {
	type: VoucherDiscountType;
	value: number;
	minSubtotal: number;
	maxDiscount: number | null;
};

export function normalizeVoucherCode(code: string) {
	return code.trim().toUpperCase();
}

export function calculateVoucherDiscount(subtotal: number, voucher: VoucherTerms) {
	if (!Number.isSafeInteger(subtotal) || subtotal < voucher.minSubtotal || subtotal <= 0) return 0;
	const raw = voucher.type === "FIXED" ? voucher.value : Math.floor(subtotal * voucher.value / 100);
	return Math.max(0, Math.min(subtotal, raw, voucher.maxDiscount ?? Number.MAX_SAFE_INTEGER));
}

export async function releaseVoucherRedemption(tx: Prisma.TransactionClient, orderId: string) {
	const redemption = await tx.voucherRedemption.findUnique({
		where: { orderId },
		select: { id: true, voucherId: true },
	});
	if (!redemption) return false;
	await tx.voucherRedemption.delete({ where: { id: redemption.id } });
	const updated = await tx.voucher.updateMany({
		where: { id: redemption.voucherId, usedCount: { gt: 0 } },
		data: { usedCount: { decrement: 1 } },
	});
	if (updated.count !== 1) throw new Error("VOUCHER_USAGE_INCONSISTENT");
	return true;
}
