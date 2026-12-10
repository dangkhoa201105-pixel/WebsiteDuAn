import { create } from "zustand";
import { persist } from "zustand/middleware";

export type PurchaseCartItem = {
	bookId: string;
	quantity: number;
};

type AddPurchaseResult = "added" | "limit" | "unavailable";

type PurchaseCartState = {
	items: PurchaseCartItem[];
	addItem: (bookId: string, saleStock: number) => AddPurchaseResult;
	setQuantity: (bookId: string, quantity: number, saleStock: number) => boolean;
	removeItem: (bookId: string) => void;
	clear: () => void;
};

const MAX_BOOK_TYPES = 30;
const MAX_QUANTITY_PER_BOOK = 10;

export const usePurchaseCartStore = create<PurchaseCartState>()(
	persist(
		(set, get) => ({
			items: [],

			addItem: (bookId, saleStock) => {
				if (!bookId || !Number.isInteger(saleStock) || saleStock <= 0) {
					return "unavailable";
				}

				const items = get().items;
				const existing = items.find((item) => item.bookId === bookId);
				const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);

				if (totalQuantity >= MAX_BOOK_TYPES * MAX_QUANTITY_PER_BOOK) {
					return "limit";
				}

				if (existing) {
					if (
						existing.quantity >= MAX_QUANTITY_PER_BOOK ||
						existing.quantity >= saleStock
					) {
						return "limit";
					}

					set({
						items: items.map((item) =>
							item.bookId === bookId
								? { ...item, quantity: item.quantity + 1 }
								: item,
						),
					});

					return "added";
				}

				if (items.length >= MAX_BOOK_TYPES) return "limit";

				set({
					items: [...items, { bookId, quantity: 1 }],
				});

				return "added";
			},

			setQuantity: (bookId, quantity, saleStock) => {
				if (
					!Number.isInteger(quantity) ||
					quantity < 1 ||
					quantity > MAX_QUANTITY_PER_BOOK ||
					quantity > saleStock
				) {
					return false;
				}

				const items = get().items;
				const current = items.find((item) => item.bookId === bookId);

				if (!current) return false;

				const otherQuantity = items
					.filter((item) => item.bookId !== bookId)
					.reduce((sum, item) => sum + item.quantity, 0);

				if (otherQuantity + quantity > MAX_BOOK_TYPES * MAX_QUANTITY_PER_BOOK) {
					return false;
				}

				set({
					items: items.map((item) =>
						item.bookId === bookId ? { ...item, quantity } : item,
					),
				});

				return true;
			},

			removeItem: (bookId) =>
				set((state) => ({
					items: state.items.filter((item) => item.bookId !== bookId),
				})),

			clear: () => set({ items: [] }),
		}),
		{ name: "booknest-purchase-cart-v1" },
	),
);
