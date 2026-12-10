import assert from "node:assert/strict";
import { test } from "node:test";
import {
	aggregatePurchaseItems,
	hashPurchaseRequest,
	hashRentalRequest,
	type PurchaseAddress,
} from "../src/lib/commerce-requests";

const address: PurchaseAddress = {
	recipientName: "Nguyen Van A",
	recipientPhone: "0900000000",
	addressDetail: "12 Duong Sach",
	addressWard: "Phuong 1",
	addressProvince: "Ho Chi Minh",
};

test("purchase requests aggregate repeated books and normalize item order", () => {
	const items = aggregatePurchaseItems([
		{ bookId: "book-b", quantity: 1 },
		{ bookId: "book-a", quantity: 2 },
		{ bookId: "book-b", quantity: 2 },
	]);
	const reordered = aggregatePurchaseItems([
		{ bookId: "book-b", quantity: 3 },
		{ bookId: "book-a", quantity: 2 },
	]);

	assert.deepEqual([...items.entries()].sort(), [["book-a", 2], ["book-b", 3]]);
	assert.equal(hashPurchaseRequest(items, "CASH", address), hashPurchaseRequest(reordered, "CASH", address));
});

test("purchase requests reject quantities above the existing per-book limit", () => {
	assert.throws(
		() => aggregatePurchaseItems([
			{ bookId: "book-a", quantity: 6 },
			{ bookId: "book-a", quantity: 5 },
		]),
		{ message: "ITEM_QUANTITY_TOO_LARGE" },
	);
});

test("purchase request hashes include payment method", () => {
	const items = aggregatePurchaseItems([{ bookId: "book-a", quantity: 1 }]);

	assert.notEqual(hashPurchaseRequest(items, "CASH", address), hashPurchaseRequest(items, "PAYOS", address));
});

test("purchase request hashes include shipping address details", () => {
	const items = aggregatePurchaseItems([{ bookId: "book-a", quantity: 1 }]);
	const differentAddress = { ...address, addressProvince: "Ha Noi" };

	assert.notEqual(
		hashPurchaseRequest(items, "SIMULATED", address),
		hashPurchaseRequest(items, "SIMULATED", differentAddress),
	);
});

test("purchase request hashes include delivery option and voucher", () => {
	const items = aggregatePurchaseItems([{ bookId: "book-a", quantity: 1 }]);

	assert.notEqual(
		hashPurchaseRequest(items, "SIMULATED", address, "STANDARD"),
		hashPurchaseRequest(items, "SIMULATED", address, "EXPRESS"),
	);
	assert.notEqual(
		hashPurchaseRequest(items, "SIMULATED", address, "STANDARD", "BOOK10"),
		hashPurchaseRequest(items, "SIMULATED", address, "STANDARD", null),
	);
	assert.notEqual(
		hashPurchaseRequest(items, "SIMULATED", address, "STANDARD", null, 100),
		hashPurchaseRequest(items, "SIMULATED", address, "STANDARD", null, 200),
	);
});

test("rental request hashes normalize book order but distinguish rental mode", () => {
	const online = [
		{ bookId: "book-b", days: 7 },
		{ bookId: "book-a", days: 7 },
	];
	const reordered = [
		{ bookId: "book-a", days: 7 },
		{ bookId: "book-b", days: 7 },
	];

	assert.equal(hashRentalRequest(online, "ONLINE"), hashRentalRequest(reordered, "ONLINE"));
	assert.notEqual(hashRentalRequest(online, "ONLINE"), hashRentalRequest(online, "OFFLINE"));
	assert.notEqual(hashRentalRequest(online, "ONLINE", "SIMULATED"), hashRentalRequest(online, "ONLINE", "PAYOS"));
	assert.notEqual(
		hashRentalRequest(online, "ONLINE"),
		hashRentalRequest(online.map((item) => item.bookId === "book-a" ? { ...item, days: 5 } : item), "ONLINE"),
	);
});
