"use client";

import Link from "next/link";
import { useState } from "react";
import { message } from "antd";
import { isRentalDayOption, RENTAL_DAY_OPTIONS, type RentalMode } from "@/lib/rental-pricing";
import { syncAddedCart } from "@/lib/sync-added-cart";
import { usePurchaseCartStore } from "@/store/purchase-cart-store";
import { useRentalCartStore } from "@/store/rental-cart-store";
import styles from "./book-details.module.css";

type ActionBook = {
	id: string;
	title: string;
	salePrice: number;
	saleStock: number;
	available: number;
	hasDigitalContent: boolean;
};

export default function BookActions({ book }: { book: ActionBook }) {
	const [days, setDays] = useState<number>(7);
	const [messageApi, contextHolder] = message.useMessage();
	const addPurchaseItem = usePurchaseCartStore((state) => state.addItem);
	const addRentalItem = useRentalCartStore((state) => state.addItem);

	const addToPurchaseCart = () => {
		const result = addPurchaseItem(book.id, book.saleStock);
        if (result === "added") void syncAddedCart("purchase").then(ok => { if (!ok) messageApi.warning("Mở giỏ mua để đồng bộ và ghi nhận nhiệm vụ."); });
		if (result === "added") messageApi.success(`Đã thêm “${book.title}” vào giỏ mua.`);
		else messageApi.warning(result === "limit"
			? "Giỏ mua tối đa 30 đầu sách, mỗi đầu sách tối đa 10 cuốn."
			: "Sách hiện không có sẵn để mua.");
	};

	const addToRentalCart = (mode: RentalMode) => {
		const result = addRentalItem(book.id, mode, days);
        if (result === "added") void syncAddedCart("rental").then(ok => { if (!ok) messageApi.warning("Mở giỏ thuê để đồng bộ và ghi nhận nhiệm vụ."); });
		if (result === "added") {
			messageApi.success(`Đã thêm “${book.title}” vào giỏ thuê ${mode === "ONLINE" ? "online" : "bản in"}.`);
		} else if (result === "already-added") {
			messageApi.info("Sách này đã có trong giỏ thuê.");
		} else if (result === "mode-mismatch") {
			messageApi.warning("Giỏ thuê hiện đang dùng hình thức khác. Hãy hoàn tất hoặc xóa giỏ trước khi đổi.");
		} else {
			messageApi.warning("Giỏ thuê tối đa 20 đầu sách.");
		}
	};

	return (
		<div className={styles.actions}>
			{contextHolder}
			<div className={styles.rentalControls}>
				<label htmlFor="rental-days">Thời hạn thuê</label>
				<select
					id="rental-days"
					value={days}
					onChange={(event) => {
						const value = Number(event.target.value);
						if (isRentalDayOption(value)) setDays(value);
					}}
				>
					{RENTAL_DAY_OPTIONS.map((option) => (
						<option key={option} value={option}>{option} ngày</option>
					))}
				</select>
			</div>

			<div className={styles.actionButtons}>
				<button
					className={styles.buyButton}
					type="button"
					disabled={book.salePrice <= 0 || book.saleStock <= 0}
					onClick={addToPurchaseCart}
				>
					Thêm vào giỏ mua
				</button>
				<button
					className={styles.rentButton}
					type="button"
					disabled={book.salePrice <= 0 || book.available <= 0}
					onClick={() => addToRentalCart("OFFLINE")}
				>
					Thuê bản in
				</button>
				{book.hasDigitalContent && (
					<button
						className={styles.onlineButton}
						type="button"
						disabled={book.salePrice <= 0}
						onClick={() => addToRentalCart("ONLINE")}
					>
						Thuê online
					</button>
				)}
			</div>
			<div className={styles.cartLinks}>
				<Link href="/purchase/cart">Mở giỏ mua</Link>
				<Link href="/rental/cart">Mở giỏ thuê</Link>
			</div>
		</div>
	);
}
