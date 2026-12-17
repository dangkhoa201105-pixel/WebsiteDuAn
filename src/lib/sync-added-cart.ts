"use client";

import { usePurchaseCartStore } from "@/store/purchase-cart-store";
import { useRentalCartStore } from "@/store/rental-cart-store";

// Existing POST merges with max quantity rather than adding again. Keep local cart usable for guests.
export async function syncAddedCart(kind: "purchase" | "rental") {
  const payload = kind === "purchase"
    ? { items: usePurchaseCartStore.getState().items }
    : { items: useRentalCartStore.getState().items, rentalMode: useRentalCartStore.getState().rentalMode ?? "OFFLINE" };
  try {
    const response = await fetch("/api/cart/" + kind, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    });
    return response.ok || response.status === 401;
  } catch { return false; }
}
