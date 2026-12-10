export type RentalMode = "ONLINE" | "OFFLINE";

export const RENTAL_PERIOD_DAYS = 7;
export const RENTAL_DAY_OPTIONS = [3, 5, 7] as const;
export type RentalDays = (typeof RENTAL_DAY_OPTIONS)[number];
export const ONLINE_RENT_PERCENT = 70;
export const OFFLINE_RENT_PERCENT = 60;
export const OFFLINE_REFUND_PERCENT = 40;

export type RentalQuote = {
	rentalFee: number;
	amountDue: number;
	refundableDeposit: number;
};

export function isRentalDayOption(value: number): value is RentalDays {
	return RENTAL_DAY_OPTIONS.some((days) => days === value);
}

export function getRentalQuote(bookPrice: number, rentalMode: RentalMode, days = RENTAL_PERIOD_DAYS): RentalQuote {
	if (!Number.isSafeInteger(bookPrice) || bookPrice <= 0) {
		throw new Error("BOOK_PRICE_MUST_BE_POSITIVE");
	}
	if (!isRentalDayOption(days)) {
		throw new Error("RENTAL_DAYS_NOT_SUPPORTED");
	}
	if (rentalMode === "ONLINE") {
		const rentalFee = Math.max(1, Math.round(bookPrice * ONLINE_RENT_PERCENT * days / (100 * RENTAL_PERIOD_DAYS)));
		return { rentalFee, amountDue: rentalFee, refundableDeposit: 0 };
	}
	const rentalFee = Math.max(1, Math.round(bookPrice * OFFLINE_RENT_PERCENT * days / (100 * RENTAL_PERIOD_DAYS)));
	const refundableDeposit = bookPrice;
	const amountDue = rentalFee + Math.round(bookPrice * (100 - OFFLINE_RENT_PERCENT) / 100);
	return { rentalFee, amountDue, refundableDeposit };
}

export function getOfflineDepositRefund(
	depositAmount: number,
	dueDate: Date,
	returnedAt: Date,
	alreadyForfeited = false,
) {
	if (alreadyForfeited || returnedAt.getTime() > dueDate.getTime()) return 0;
	return Math.round(depositAmount * OFFLINE_REFUND_PERCENT / 100);
}
