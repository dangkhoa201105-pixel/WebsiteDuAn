import type { ShippingMethod } from "@prisma/client";

export const SHIPPING_FEES: Record<ShippingMethod, number> = {
	STANDARD: 30_000,
	EXPRESS: 45_000,
};

export function getShippingFee(method: ShippingMethod) {
	return SHIPPING_FEES[method];
}
