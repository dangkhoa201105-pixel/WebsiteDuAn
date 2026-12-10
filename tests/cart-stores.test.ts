import assert from "node:assert/strict";
import { afterEach, before, test } from "node:test";

let usePurchaseCartStore: typeof import("../src/store/purchase-cart-store").usePurchaseCartStore;
let useRentalCartStore: typeof import("../src/store/rental-cart-store").useRentalCartStore;

before(async () => {
	const values = new Map<string, string>();
	const localStorage = {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => values.set(key, value),
		removeItem: (key: string) => values.delete(key),
	};
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: { localStorage },
	});

	({ usePurchaseCartStore } = await import("../src/store/purchase-cart-store"));
	({ useRentalCartStore } = await import("../src/store/rental-cart-store"));
});

afterEach(() => {
	usePurchaseCartStore.getState().clear();
	useRentalCartStore.getState().clear();
});

test("purchase cart enforces stock, per-book quantity, and book-type limits", () => {
	const purchase = usePurchaseCartStore.getState();

	assert.equal(purchase.addItem("", 1), "unavailable");
	assert.equal(purchase.addItem("book-a", 0), "unavailable");
	assert.equal(purchase.addItem("book-a", 3), "added");
	assert.equal(purchase.setQuantity("book-a", 4, 3), false);
	assert.equal(purchase.setQuantity("book-a", 3, 3), true);

	for (let index = 1; index < 30; index += 1) {
		assert.equal(purchase.addItem(`book-${index}`, 1), "added");
	}
	assert.equal(purchase.addItem("book-31", 1), "limit");
});

test("rental cart keeps a single mode and clears the mode when empty", () => {
	const rental = useRentalCartStore.getState();

	assert.equal(rental.addItem("book-a", "ONLINE"), "added");
	assert.equal(useRentalCartStore.getState().items[0].days, 7);
	assert.equal(rental.setDays("book-a", 5), true);
	assert.equal(useRentalCartStore.getState().items[0].days, 5);
	assert.equal(rental.setDays("book-a", 4), false);
	assert.equal(rental.addItem("book-a", "ONLINE"), "already-added");
	assert.equal(rental.addItem("book-b", "OFFLINE"), "mode-mismatch");
	assert.equal(useRentalCartStore.getState().rentalMode, "ONLINE");

	rental.removeItem("book-a");
	assert.equal(useRentalCartStore.getState().rentalMode, null);
});

test("rental cart stays within the server limit", () => {
	const rental = useRentalCartStore.getState();

	for (let index = 0; index < 20; index += 1) {
		assert.equal(rental.addItem(`book-${index}`, "OFFLINE"), "added");
	}
	assert.equal(rental.addItem("book-21", "OFFLINE"), "limit");
});
