import assert from "node:assert/strict";
import test from "node:test";
import { calculateVoucherDiscount, normalizeVoucherCode } from "../src/lib/vouchers";

test("voucher discounts honor minimum subtotal and maximum discount", () => {
	assert.equal(calculateVoucherDiscount(99_000, {
		type: "PERCENT",
		value: 20,
		minSubtotal: 100_000,
		maxDiscount: 10_000,
	}), 0);
	assert.equal(calculateVoucherDiscount(200_000, {
		type: "PERCENT",
		value: 20,
		minSubtotal: 100_000,
		maxDiscount: 10_000,
	}), 10_000);
	assert.equal(calculateVoucherDiscount(50_000, {
		type: "FIXED",
		value: 100_000,
		minSubtotal: 0,
		maxDiscount: null,
	}), 50_000);
});

test("voucher codes normalize consistently", () => {
	assert.equal(normalizeVoucherCode("  book-10 "), "BOOK-10");
});
