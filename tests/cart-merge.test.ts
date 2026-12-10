import assert from "node:assert/strict";
import test from "node:test";
import { mergePurchaseCartItems, mergeRentalCartItems } from "../src/lib/cart-merge";

test("purchase cart merge is safe to retry and keeps the larger per-device quantity", () => {
	const server = [{ bookId: "book-a", quantity: 2 }];
	const local = [{ bookId: "book-a", quantity: 3 }, { bookId: "book-b", quantity: 1 }];
	const merged = mergePurchaseCartItems(server, local);

	assert.deepEqual(merged, [
		{ bookId: "book-a", quantity: 3 },
		{ bookId: "book-b", quantity: 1 },
	]);
	assert.deepEqual(mergePurchaseCartItems(merged, local), merged);
});

test("rental cart merge deduplicates books", () => {
	assert.deepEqual(
		mergeRentalCartItems(
			[{ bookId: "book-a", days: 5 }],
			[{ bookId: "book-a", days: 3 }, { bookId: "book-b", days: 7 }],
		),
		[{ bookId: "book-a", days: 3 }, { bookId: "book-b", days: 7 }],
	);
});
