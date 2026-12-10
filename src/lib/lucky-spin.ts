export type LuckySpinPrize = {
	type: "COINS" | "VOUCHER_10" | "VOUCHER_20";
	amount: number;
	label: string;
	weight: number;
};

export const LUCKY_SPIN_PRIZES: readonly LuckySpinPrize[] = [
	{ type: "COINS", amount: 5, label: "5 xu", weight: 3_500 },
	{ type: "COINS", amount: 10, label: "10 xu", weight: 2_500 },
	{ type: "COINS", amount: 25, label: "25 xu", weight: 1_800 },
	{ type: "COINS", amount: 50, label: "50 xu", weight: 1_200 },
	{ type: "COINS", amount: 100, label: "100 xu", weight: 600 },
	{ type: "COINS", amount: 200, label: "200 xu", weight: 300 },
	{ type: "COINS", amount: 500, label: "500 xu", weight: 50 },
	{ type: "VOUCHER_10", amount: 10, label: "Voucher giảm 10%", weight: 40 },
	{ type: "VOUCHER_20", amount: 20, label: "Voucher giảm 20%", weight: 10 },
];

export const LUCKY_SPIN_TOTAL_WEIGHT = LUCKY_SPIN_PRIZES.reduce((sum, prize) => sum + prize.weight, 0);

export function chooseLuckySpinPrize(ticket: number) {
	if (!Number.isSafeInteger(ticket) || ticket < 0 || ticket >= LUCKY_SPIN_TOTAL_WEIGHT) {
		throw new Error("INVALID_LUCKY_SPIN_TICKET");
	}
	let boundary = 0;
	for (const prize of LUCKY_SPIN_PRIZES) {
		boundary += prize.weight;
		if (ticket < boundary) return prize;
	}
	throw new Error("LUCKY_SPIN_PRIZE_NOT_FOUND");
}

export function getVietnamSpinDate(date = new Date()) {
	const parts = new Intl.DateTimeFormat("en", {
		timeZone: "Asia/Ho_Chi_Minh",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).formatToParts(date);
	const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value;
	const year = part("year");
	const month = part("month");
	const day = part("day");
	if (!year || !month || !day) throw new Error("LUCKY_SPIN_DATE_UNAVAILABLE");
	return `${year}-${month}-${day}`;
}
