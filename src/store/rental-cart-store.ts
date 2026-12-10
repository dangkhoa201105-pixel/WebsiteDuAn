import { create } from "zustand";
import { persist } from "zustand/middleware";
import { isRentalDayOption, RENTAL_PERIOD_DAYS, type RentalDays, type RentalMode } from "@/lib/rental-pricing";

export type RentalCartItem = {
	bookId: string;
	days?: RentalDays;
};

type AddRentalResult =
	| "added"
	| "already-added"
	| "mode-mismatch"
	| "limit";

type RentalCartState = {
	items: RentalCartItem[];
	rentalMode: RentalMode | null;
	addItem: (bookId: string, mode: RentalMode, days?: number) => AddRentalResult;
	setDays: (bookId: string, days: number) => boolean;
	setRentalMode: (mode: RentalMode) => void;
	removeItem: (bookId: string) => void;
	clear: () => void;
};

const MAX_RENTAL_BOOKS = 20;

export const useRentalCartStore = create<RentalCartState>()(
	persist(
		(set, get) => ({
			items: [],
			rentalMode: null,

			addItem: (bookId, mode, days = RENTAL_PERIOD_DAYS) => {
				if (!bookId) return "limit";
				if (!isRentalDayOption(days)) return "limit";

				const { items, rentalMode } = get();

				if (items.some((item) => item.bookId === bookId)) {
					return "already-added";
				}

				if (rentalMode !== null && rentalMode !== mode) {
					return "mode-mismatch";
				}

				if (items.length >= MAX_RENTAL_BOOKS) {
					return "limit";
				}

				set({
					items: [...items, { bookId, days }],
					rentalMode: mode,
				});

				return "added";
			},

			setDays: (bookId, days) => {
				if (!isRentalDayOption(days)) return false;
				const items = get().items;
				if (!items.some((item) => item.bookId === bookId)) return false;
				set({ items: items.map((item) => item.bookId === bookId ? { ...item, days } : item) });
				return true;
			},

			setRentalMode: (mode) => set({ rentalMode: mode }),

			removeItem: (bookId) =>
				set((state) => {
					const items = state.items.filter((item) => item.bookId !== bookId);

					return {
						items,
						rentalMode: items.length === 0 ? null : state.rentalMode,
					};
				}),

			clear: () => set({ items: [], rentalMode: null }),
		}),
		{ name: "booknest-rental-cart-v1" },
	),
);
