import { createHash } from "node:crypto";

type PurchaseItemInput = { bookId: string; quantity: number };
type RentalItemInput = { bookId: string; days: number };
type PurchasePaymentMethod = "CASH" | "SIMULATED" | "PAYOS" | "PAYOS_SANDBOX" | "SEPAY" | "SEPAY_TEST";
type ShippingMethod = "STANDARD" | "EXPRESS";
type RentalMode = "ONLINE" | "OFFLINE";
export type PurchaseAddress = {
	recipientName: string;
	recipientPhone: string;
	addressDetail: string;
	addressWard: string;
	addressDistrict?: string | null;
	addressProvince: string;
	deliveryNote?: string | null;
};

export function aggregatePurchaseItems(items: PurchaseItemInput[]) {
	const quantities = new Map<string, number>();
	for (const item of items) {
		const quantity = (quantities.get(item.bookId) ?? 0) + item.quantity;
		if (quantity > 10) throw new Error("ITEM_QUANTITY_TOO_LARGE");
		quantities.set(item.bookId, quantity);
	}
	return quantities;
}

export function hashPurchaseRequest(
	quantities: Map<string, number>,
	paymentMethod: PurchasePaymentMethod,
	address: PurchaseAddress,
	shippingMethod: ShippingMethod = "STANDARD",
	voucherCode: string | null = null,
	coinsToUse = 0,
) {
	return createHash("sha256")
		.update(JSON.stringify({
			items: [...quantities.entries()].sort(([a], [b]) => a.localeCompare(b)),
			paymentMethod,
			shippingMethod,
			voucherCode,
			coinsToUse,
			address,
		}))
		.digest("hex");
}

export function hashRentalRequest(items: RentalItemInput[], rentalMode: RentalMode, paymentMethod = "SIMULATED") {
	return createHash("sha256")
		.update(JSON.stringify({
			rentalMode,
			paymentMethod,
			items: [...items].sort((a, b) => a.bookId.localeCompare(b.bookId)),
		}))
		.digest("hex");
}
