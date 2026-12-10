"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { usePurchaseCartStore } from "@/store/purchase-cart-store";
import { useRentalCartStore } from "@/store/rental-cart-store";
import { isRentalDayOption, RENTAL_PERIOD_DAYS } from "@/lib/rental-pricing";

type CartKind = "purchase" | "rental";
type CartStatus = "syncing" | "synced" | "local" | "conflict" | "error";
type CartResponse = { data?: { items?: unknown[]; rentalMode?: "ONLINE" | "OFFLINE" }; message?: string };
const purchaseItemsSchema = z.array(z.object({ bookId: z.string().min(1), quantity: z.number().int().min(1).max(10) })).max(30);
const rentalItemsSchema = z.array(z.object({
	bookId: z.string().min(1),
	days: z.number().int().refine(isRentalDayOption).default(RENTAL_PERIOD_DAYS),
})).max(20);

export function useCartServerSync(kind: CartKind) {
	const purchaseItems = usePurchaseCartStore((state) => state.items);
	const rentalItems = useRentalCartStore((state) => state.items);
	const rentalMode = useRentalCartStore((state) => state.rentalMode);
	const isReady = useRef(false);
	const syncInFlight = useRef(false);
	const [status, setStatus] = useState<CartStatus>("syncing");
	const [error, setError] = useState("");

	const syncLocalCart = useCallback(async () => {
		if (syncInFlight.current) return;
		syncInFlight.current = true;
		setStatus("syncing");
		setError("");
		try {
			const path = `/api/cart/${kind}`;
			const local = kind === "purchase"
				? { items: usePurchaseCartStore.getState().items }
				: {
					items: useRentalCartStore.getState().items,
					rentalMode: useRentalCartStore.getState().rentalMode ?? "OFFLINE",
				};
			const response = await fetch(path, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(local),
			});
			const result = await response.json() as CartResponse;
			if (response.status === 401) {
				setStatus("local");
				return;
			}
			if (!response.ok) {
				setError(result.message ?? "Không thể đồng bộ giỏ hàng với tài khoản.");
				setStatus(response.status === 409 ? "conflict" : "error");
				return;
			}
			if (!result.data) throw new Error("Phản hồi đồng bộ giỏ hàng không hợp lệ.");
			if (kind === "purchase") {
				const parsedItems = purchaseItemsSchema.safeParse(result.data?.items);
				if (!parsedItems.success) throw new Error("Phản hồi đồng bộ giỏ mua không hợp lệ.");
				usePurchaseCartStore.setState({ items: parsedItems.data });
			} else {
				if (result.data.rentalMode !== "ONLINE" && result.data.rentalMode !== "OFFLINE") {
					throw new Error("Phản hồi đồng bộ giỏ thuê không hợp lệ.");
				}
				const parsedItems = rentalItemsSchema.safeParse(result.data.items);
				if (!parsedItems.success) throw new Error("Phản hồi đồng bộ giỏ thuê không hợp lệ.");
				useRentalCartStore.setState({
					items: parsedItems.data,
					rentalMode: parsedItems.data.length > 0 ? result.data.rentalMode : null,
				});
			}
			isReady.current = true;
			setStatus("synced");
		} catch (syncError) {
			setError(syncError instanceof Error ? syncError.message : "Không thể đồng bộ giỏ hàng với tài khoản.");
			setStatus("error");
		} finally {
			syncInFlight.current = false;
		}
	}, [kind]);

	useEffect(() => {
		isReady.current = false;
		const store = kind === "purchase" ? usePurchaseCartStore : useRentalCartStore;
		const start = () => { void syncLocalCart(); };
		const unsubscribe = store.persist.onFinishHydration(start);
		if (store.persist.hasHydrated()) start();
		return () => {
			unsubscribe();
			isReady.current = false;
		};
	}, [kind, syncLocalCart]);

	useEffect(() => {
		if (!isReady.current) return;
		const timer = window.setTimeout(async () => {
			try {
				const payload = kind === "purchase"
					? { items: purchaseItems }
					: { items: rentalItems, rentalMode: rentalMode ?? "OFFLINE" };
				const response = await fetch(`/api/cart/${kind}`, {
					method: "PUT",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(payload),
				});
				const result = await response.json() as CartResponse;
				if (!response.ok) throw new Error(result.message ?? "Không thể lưu giỏ hàng.");
				setError("");
				setStatus("synced");
			} catch (saveError) {
				setError(saveError instanceof Error ? saveError.message : "Không thể lưu giỏ hàng.");
				setStatus("error");
			}
		}, 350);
		return () => window.clearTimeout(timer);
	}, [kind, purchaseItems, rentalItems, rentalMode]);

	return { status, error, retry: syncLocalCart };
}
