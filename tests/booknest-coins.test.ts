import assert from "node:assert/strict";
import test from "node:test";
import {
	calculateEarnedCoins,
	getCoinDiscount,
	getMaxRedeemableCoins,
} from "../src/lib/booknest-coins";

test("coin redemption respects wallet balance and the combined 30 percent discount cap", () => {
	assert.equal(getMaxRedeemableCoins({
		balance: 10_000,
		productSubtotal: 100_000,
		voucherDiscount: 10_000,
	}), 2_000);
	assert.equal(getMaxRedeemableCoins({
		balance: 500,
		productSubtotal: 100_000,
		voucherDiscount: 10_000,
	}), 500);
	assert.equal(getMaxRedeemableCoins({
		balance: 10_000,
		productSubtotal: 100_000,
		voucherDiscount: 30_001,
	}), 0);
});

test("coin values convert to VND and reject invalid redemption amounts", () => {
	assert.equal(getCoinDiscount(1_250), 12_500);
	assert.throws(() => getCoinDiscount(-1), { message: "INVALID_COIN_AMOUNT" });
	assert.throws(() => getCoinDiscount(0.5), { message: "INVALID_COIN_AMOUNT" });
});

test("earned coins use eligible book spend after voucher and coin discounts", () => {
	assert.equal(calculateEarnedCoins({
		productSubtotal: 200_000,
		voucherDiscount: 10_000,
		coinDiscount: 20_000,
	}), 170);
	assert.equal(calculateEarnedCoins({
		productSubtotal: 999,
		voucherDiscount: 0,
		coinDiscount: 0,
	}), 0);
});
