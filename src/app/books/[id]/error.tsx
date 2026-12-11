"use client";

import { useEffect } from "react";
import Link from "next/link";
import styles from "./book-details.module.css";

export default function BookDetailsError({
	error,
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	useEffect(() => {
		console.error("Book detail failed to load:", error);
	}, [error]);

	return (
		<main className={styles.page}>
			<section className={styles.notFound} role="alert">
				<p className={styles.eyebrow}>KHÔNG THỂ TẢI DỮ LIỆU</p>
				<h1>Đang có sự cố kết nối</h1>
				<p>Thông tin sách chưa tải được. Hãy thử lại hoặc quay về danh sách sách.</p>
				<div className={styles.errorActions}>
					<button type="button" onClick={reset}>Thử lại</button>
					<Link href="/#catalog">Về danh sách sách</Link>
				</div>
			</section>
		</main>
	);
}
