import assert from "node:assert/strict";
import test from "node:test";
import {
	chooseLuckySpinPrize,
	getVietnamSpinDate,
	LUCKY_SPIN_PRIZES,
	LUCKY_SPIN_TOTAL_WEIGHT,
} from "../src/lib/lucky-spin";

test("Lucky Spin odds cover the complete 10,000-ticket range", () => {
	assert.equal(LUCKY_SPIN_TOTAL_WEIGHT, 10_000);
	assert.deepEqual(
		LUCKY_SPIN_PRIZES.map(({ type, amount, weight }) => [type, amount, weight]),
		[
			["COINS", 5, 3_500],
			["COINS", 10, 2_500],
			["COINS", 25, 1_800],
			["COINS", 50, 1_200],
			["COINS", 100, 600],
			["COINS", 200, 300],
			["COINS", 500, 50],
			["VOUCHER_10", 10, 40],
			["VOUCHER_20", 20, 10],
		],
	);
	assert.equal(chooseLuckySpinPrize(0).amount, 5);
	assert.equal(chooseLuckySpinPrize(3_500).amount, 10);
	assert.equal(chooseLuckySpinPrize(9_950).type, "VOUCHER_10");
	assert.equal(chooseLuckySpinPrize(9_990).type, "VOUCHER_20");
	assert.throws(() => chooseLuckySpinPrize(-1), { message: "INVALID_LUCKY_SPIN_TICKET" });
	assert.throws(() => chooseLuckySpinPrize(10_000), { message: "INVALID_LUCKY_SPIN_TICKET" });
});

test("the daily eligibility key follows the Vietnam calendar day", () => {
	assert.equal(getVietnamSpinDate(new Date("2026-12-06T16:59:59.000Z")), "2026-12-06");
	assert.equal(getVietnamSpinDate(new Date("2026-12-06T17:00:00.000Z")), "2026-12-07");
});
