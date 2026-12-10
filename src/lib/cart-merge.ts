import { isRentalDayOption, RENTAL_PERIOD_DAYS } from "@/lib/rental-pricing";

export function mergePurchaseCartItems(
	current: Array<{ bookId: string; quantity: number }>,
	incoming: Array<{ bookId: string; quantity: number }>,
) {
	const quantities = new Map<string, number>();
	for (const item of [...current, ...incoming]) {
		quantities.set(item.bookId, Math.min(10, Math.max(quantities.get(item.bookId) ?? 0, item.quantity)));
	}
	return [...quantities].map(([bookId, quantity]) => ({ bookId, quantity }));
}

export function mergeRentalCartItems(
	current: Array<{ bookId: string; days?: number }>,
	incoming: Array<{ bookId: string; days?: number }>,
) {
	const items = new Map<string, number>();
	for (const item of [...current, ...incoming]) {
		const days = item.days ?? RENTAL_PERIOD_DAYS;
		items.set(item.bookId, isRentalDayOption(days) ? days : RENTAL_PERIOD_DAYS);
	}
	return [...items].map(([bookId, days]) => ({ bookId, days }));
}
