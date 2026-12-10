export const COIN_VALUE_VND = 10;
export const COINS_PER_1000_VND_SPENT = 1;
export const MAX_COMBINED_DISCOUNT_PERCENT = 30;

export function getMaxRedeemableCoins(input: {
	balance: number;
	productSubtotal: number;
	voucherDiscount: number;
}) {
	const { balance, productSubtotal, voucherDiscount } = input;
	if (!Number.isSafeInteger(balance) || balance <= 0 ||
		!Number.isSafeInteger(productSubtotal) || productSubtotal <= 0 ||
		!Number.isSafeInteger(voucherDiscount) || voucherDiscount < 0) return 0;
	const maximumCombinedDiscount = Math.floor(productSubtotal * MAX_COMBINED_DISCOUNT_PERCENT / 100);
	const remainingDiscount = maximumCombinedDiscount - voucherDiscount;
	return remainingDiscount <= 0
		? 0
		: Math.min(balance, Math.floor(remainingDiscount / COIN_VALUE_VND));
}

export function getCoinDiscount(coins: number) {
	if (!Number.isSafeInteger(coins) || coins < 0) throw new Error("INVALID_COIN_AMOUNT");
	const discount = coins * COIN_VALUE_VND;
	if (!Number.isSafeInteger(discount)) throw new Error("INVALID_COIN_AMOUNT");
	return discount;
}

export function calculateEarnedCoins(input: {
	productSubtotal: number;
	voucherDiscount: number;
	coinDiscount: number;
}) {
	const { productSubtotal, voucherDiscount, coinDiscount } = input;
	if (![productSubtotal, voucherDiscount, coinDiscount].every(Number.isSafeInteger) ||
		productSubtotal < 0 || voucherDiscount < 0 || coinDiscount < 0) {
		throw new Error("INVALID_COIN_REWARD_AMOUNT");
	}
	const eligibleSpend = Math.max(0, productSubtotal - voucherDiscount - coinDiscount);
	return Math.floor(eligibleSpend / 1_000) * COINS_PER_1000_VND_SPENT;
}
