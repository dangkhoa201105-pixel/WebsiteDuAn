/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useCallback, useEffect, useState } from "react";
import { BookOutlined, ClockCircleOutlined, ReadOutlined } from "@ant-design/icons";
import { Button, Empty, Tag, Typography, message } from "antd";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styles from "./library.module.css";

type LibraryBook = {
	id: string;
	title: string;
	author: string;
	coverUrl: string | null;
	hasDigitalContent: boolean;
	accessType: "PURCHASE" | "RENTAL";
	expiresAt: string | null;
};
type LibraryTab = "PURCHASE" | "RENTAL";

export default function DigitalLibraryPage() {
	const router = useRouter();
	const [books, setBooks] = useState<LibraryBook[]>([]);
	const [loading, setLoading] = useState(true);
	const [activeTab, setActiveTab] = useState<LibraryTab>("PURCHASE");
	const [messageApi, contextHolder] = message.useMessage();

	const load = useCallback(async () => {
		try {
			const response = await fetch("/api/reading/library", { cache: "no-store" });
			if (response.status === 401) {
				router.push("/login?next=%2Faccount%2Flibrary");
				return;
			}
			const result = await response.json();
			if (!response.ok) throw new Error(result.message ?? "Không thể tải tủ sách online");
			setBooks(result.data);
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể tải tủ sách online");
		} finally {
			setLoading(false);
		}
	}, [messageApi, router]);

	useEffect(() => { void load(); }, [load]);

	const purchasedBooks = books.filter((book) => book.accessType === "PURCHASE");
	const rentedBooks = books.filter((book) => book.accessType === "RENTAL");
	const visibleBooks = activeTab === "PURCHASE" ? purchasedBooks : rentedBooks;

	return (
		<main className={styles.page}>
			{contextHolder}
			<div className={styles.breadcrumb}><Link href="/account">Tài khoản</Link><span>›</span><span>Tủ sách online</span></div>
			<header className={styles.pageHeader}>
				<div className={styles.pageIcon}><BookOutlined /></div>
				<div>
					<p className={styles.eyebrow}>KHO SÁCH CỦA BẠN</p>
					<h1>Tủ sách online</h1>
					<p>Sách bạn đã mua hoặc đang thuê và có quyền đọc trực tuyến.</p>
				</div>
			</header>

			<div className={styles.libraryTabs} role="tablist" aria-label="Lọc sách theo hình thức sở hữu">
				<button className={activeTab === "PURCHASE" ? styles.activeTab : ""} onClick={() => setActiveTab("PURCHASE")} role="tab" aria-selected={activeTab === "PURCHASE"} type="button">
					Sách đã mua <span>{purchasedBooks.length}</span>
				</button>
				<button className={activeTab === "RENTAL" ? styles.activeTab : ""} onClick={() => setActiveTab("RENTAL")} role="tab" aria-selected={activeTab === "RENTAL"} type="button">
					Sách đang thuê <span>{rentedBooks.length}</span>
				</button>
			</div>

			<div className={styles.libraryLayout}>
				<section className={styles.bookPanel} aria-label={activeTab === "PURCHASE" ? "Sách đã mua" : "Sách đang thuê"}>
					{loading ? (
						<div className={styles.loadingState}>Đang tải tủ sách...</div>
					) : visibleBooks.length === 0 ? (
						<div className={styles.emptyState}><Empty description={activeTab === "PURCHASE" ? "Bạn chưa có sách đã mua được cấp quyền đọc online" : "Bạn chưa có sách thuê online còn hạn đọc"} /></div>
					) : (
						<div className={styles.bookGrid}>
							{visibleBooks.map((book) => (
								<article className={styles.bookCard} key={book.id}>
									<div className={styles.cover}>
										{book.coverUrl
											? <img src={book.coverUrl} alt={`Bìa sách ${book.title}`} />
											: <div className={styles.coverFallback}><BookOutlined /></div>}
									</div>
									<div className={styles.bookInfo}>
										<Typography.Title level={4}>{book.title}</Typography.Title>
										<Typography.Text type="secondary">{book.author}</Typography.Text>
										<div className={styles.accessStatus}>
											{book.accessType === "PURCHASE"
												? <Tag color="purple">Đã mua · đọc vô thời hạn</Tag>
												: <Tag color="blue"><ClockCircleOutlined /> Hạn đọc {book.expiresAt ? new Date(book.expiresAt).toLocaleDateString("vi-VN") : "đang cập nhật"}</Tag>}
											{!book.hasDigitalContent && <Tag color="orange">Nội dung ebook đang được bổ sung</Tag>}
										</div>
										<Button className={styles.readButton} type="primary" disabled={!book.hasDigitalContent} href={`/books/${book.id}/read`} icon={<ReadOutlined />}>
											{book.hasDigitalContent ? "Đọc online" : "Chưa có nội dung"}
										</Button>
									</div>
								</article>
							))}
						</div>
					)}
				</section>

				<aside className={styles.summaryPanel}>
					<div className={styles.summaryIcon}><BookOutlined /></div>
					<h2>Tổng sách có quyền đọc</h2>
					<strong className={styles.totalCount}>{books.length}</strong>
					<div className={styles.summaryCounts}>
						<div><span>Sách đã mua</span><strong>{purchasedBooks.length}</strong></div>
						<div><span>Sách đang thuê</span><strong>{rentedBooks.length}</strong></div>
					</div>
					<p>Sách đã mua được đọc vô thời hạn sau khi đơn thanh toán. Sách thuê chỉ đọc được trong thời hạn thuê.</p>
				</aside>
			</div>
		</main>
	);
}
