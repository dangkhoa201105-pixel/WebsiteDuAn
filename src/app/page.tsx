"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { message } from "antd";
import AccountMenu from "./account-menu";
import ChatWidget from "./ai/chat-widget";
import { getRentalQuote, type RentalMode } from "@/lib/rental-pricing";
import { normalizeCatalogResponse, type CatalogBook, type CatalogMode } from "@/lib/catalog-types";
import { syncAddedCart } from "@/lib/sync-added-cart";
import { usePurchaseCartStore } from "@/store/purchase-cart-store";
import { useRentalCartStore } from "@/store/rental-cart-store";
import styles from "./page.module.css";

const formatPrice = (price: number) => `${price.toLocaleString("vi-VN")}đ`;
const modeOptions: { value: CatalogMode; label: string }[] = [
	{ value: "ALL", label: "Tất cả" },
	{ value: "PURCHASE", label: "Mua sách" },
	{ value: "RENT_OFFLINE", label: "Thuê bản in (cọc)" },
	{ value: "RENT_ONLINE", label: "Thuê online" },
];

export default function HomePage() {
	const [books, setBooks] = useState<CatalogBook[]>([]);
	const [categories, setCategories] = useState<string[]>([]);
	const [searchInput, setSearchInput] = useState("");
	const [query, setQuery] = useState("");
	const [category, setCategory] = useState("");
	const [sort, setSort] = useState("featured");
	const [mode, setMode] = useState<CatalogMode>("ALL");
	const [page, setPage] = useState(1);
	const [pageCount, setPageCount] = useState(1);
	const [total, setTotal] = useState(0);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [retry, setRetry] = useState(0);
	const purchaseCartCount = usePurchaseCartStore((state) => state.items.reduce((sum, item) => sum + item.quantity, 0));
	const rentalCartCount = useRentalCartStore((state) => state.items.length);
	const addPurchaseItem = usePurchaseCartStore((state) => state.addItem);
	const addRentalItem = useRentalCartStore((state) => state.addItem);

	const addToPurchaseCart = (book: CatalogBook) => {
		if (!book.salePrice || book.salePrice <= 0 || book.saleStock <= 0) {
			message.error("Sách hiện không có sẵn để mua.");
			return;
		}
		const result = addPurchaseItem(book.id, book.saleStock);
        if (result === "added") void syncAddedCart("purchase").then(ok => { if (!ok) message.warning("Mở giỏ mua để đồng bộ và ghi nhận nhiệm vụ."); });
		if (result === "added") message.success(`Đã thêm “${book.title}” vào giỏ mua.`);
		else message.warning(result === "limit" ? "Giỏ mua tối đa 30 đầu sách, mỗi đầu sách tối đa 10 cuốn." : "Không thể thêm sách vào giỏ.");
	};

	const addToRentalCart = (book: CatalogBook, mode: RentalMode) => {
		if (!book.salePrice || book.salePrice <= 0) {
			message.error("Sách chưa có giá thuê hợp lệ.");
			return;
		}
		if (mode === "ONLINE" && !book.hasDigitalContent) {
			message.error("Sách này chưa có bản đọc online.");
			return;
		}
		if (mode === "OFFLINE" && book.available <= 0) {
			message.error("Sách bản in hiện đã hết.");
			return;
		}
		const result = addRentalItem(book.id, mode);
        if (result === "added") void syncAddedCart("rental").then(ok => { if (!ok) message.warning("Mở giỏ thuê để đồng bộ và ghi nhận nhiệm vụ."); });
		if (result === "added") message.success(`Đã thêm “${book.title}” vào giỏ thuê ${mode === "ONLINE" ? "online" : "bản in"}.`);
		else if (result === "already-added") message.info("Sách này đã có trong giỏ thuê.");
		else if (result === "mode-mismatch") message.warning("Giỏ thuê chỉ hỗ trợ một hình thức mỗi lần. Hãy hoàn tất hoặc xóa giỏ hiện tại trước khi đổi hình thức.");
		else message.warning("Giỏ thuê tối đa 30 đầu sách.");
	};

	// Read the account-shell query after hydration to avoid a server/client markup mismatch.
	useEffect(() => {
		const initialQuery = new URLSearchParams(window.location.search).get("q")?.trim() ?? "";
		if (!initialQuery) return;
		// eslint-disable-next-line react-hooks/set-state-in-effect
		setSearchInput(initialQuery);
		setQuery(initialQuery);
	}, []);

	useEffect(() => {
		const controller = new AbortController();
		const params = new URLSearchParams({ limit: "50", page: String(page), sort, mode });
		if (query) params.set("q", query);
		if (category) params.set("category", category);

		void fetch(`/api/books?${params}`, { signal: controller.signal, cache: "no-store" })
			.then(async (response) => {
				if (!response.ok) throw new Error("Không thể tải danh sách sách.");
				return normalizeCatalogResponse(await response.json());
			})
			.then((result) => {
				setBooks(result.data);
				setTotal(result.meta.total);
				setPageCount(result.meta.pageCount);
				setError("");
				if (!query && !category && mode === "ALL" && page === 1) {
					setCategories([...new Set(result.data.map((book) => book.category.name))]);
				}
			})
			.catch((requestError: unknown) => {
				if (requestError instanceof Error && requestError.name === "AbortError") return;
				setError(requestError instanceof Error ? requestError.message : "Đã xảy ra lỗi khi tải sách.");
			})
			.finally(() => {
				if (!controller.signal.aborted) setLoading(false);
			});

		return () => controller.abort();
	}, [category, mode, page, query, retry, sort]);

	const submitSearch = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setLoading(true);
		setError("");
		const nextQuery = searchInput.trim();
		setQuery(nextQuery);
		setPage(1);
		if (nextQuery === query) setRetry((value) => value + 1);
	};

	const resetFilters = () => {
		setSearchInput("");
		setQuery("");
		setCategory("");
		setSort("featured");
		setMode("ALL");
		setPage(1);
		setLoading(true);
		setError("");
		setRetry((value) => value + 1);
	};

	return (
		<main className={styles.site}>
			<header className={styles.header}>
				<Link className={styles.brand} href="/" aria-label="BookNest - Trang chủ">
					<span className={styles.brandMark}>B</span>
					<span>BookNest</span>
				</Link>
				<nav className={styles.nav} aria-label="Điều hướng chính">
					<a href="#catalog">Khám phá sách</a>
					<a href="#about">Về BookNest</a>
					<Link href="/purchase/cart">Giỏ mua ({purchaseCartCount})</Link>
					<Link href="/rental/cart">Giỏ thuê ({rentalCartCount})</Link>
					<Link className={styles.luckySpinLink} href="/account/lucky-spin">
						<span aria-hidden="true">🎁</span> Vòng quay may mắn
					</Link>
				</nav>
				<AccountMenu />
			</header>
			<nav className={styles.mobileCarts} aria-label="Điều hướng nhanh">
				<Link href="/purchase/cart">Giỏ mua ({purchaseCartCount})</Link>
				<Link href="/rental/cart">Giỏ thuê ({rentalCartCount})</Link>
				<Link className={styles.luckySpinLink} href="/account/lucky-spin">
					<span aria-hidden="true">🎁</span> Vòng quay may mắn
				</Link>
			</nav>

			<section className={styles.hero}>
				<div className={styles.heroCopy}>
					<span className={styles.eyebrow}>MỘT CUỐN SÁCH, MỘT HÀNH TRÌNH MỚI</span>
					<h1>
						Đọc nhiều hơn.
						<br />
						<span>Thuê nhẹ nhàng.</span>
					</h1>
					<p>
						Khám phá những cuốn sách bạn yêu thích và thuê theo nhịp đọc của riêng mình.
					</p>
					<a className={styles.heroButton} href="#catalog">
						Khám phá tủ sách <span aria-hidden="true">→</span>
					</a>
					<div className={styles.heroNote}>
						<span className={styles.noteDot} />
						Thư viện sách dành cho những người luôn tò mò
					</div>
				</div>
				<div className={styles.heroArt} aria-hidden="true">
					<div className={styles.artHalo} />
					<div className={`${styles.artBook} ${styles.artBookBack}`} />
					<div className={`${styles.artBook} ${styles.artBookFront}`}>
						<div className={styles.bookSun} />
						<div className={styles.bookLandscape} />
						<span>THE ART<br />OF SLOW<br />LIVING</span>
						<small>BOOKNEST EDITION</small>
					</div>
					<span className={styles.artSparkle}>✳</span>
					<span className={styles.artCaption}>MỞ RA<br />MỘT THẾ GIỚI</span>
				</div>
			</section>

			<section className={styles.catalog} id="catalog">
				<div className={styles.sectionHeading}>
					<div>
						<span className={styles.eyebrow}>GÓC ĐỌC CỦA BẠN</span>
						<h2>Chọn cuốn tiếp theo</h2>
						<p>Sách hay cho những ngày bạn muốn đi xa hơn bằng trí tưởng tượng.</p>
					</div>
					<span className={styles.resultCount}>{total} đầu sách</span>
				</div>

				<form className={styles.searchBar} onSubmit={submitSearch}>
					<label className={styles.searchInputWrap}>
						<span aria-hidden="true">⌕</span>
						<input
							aria-label="Tìm tên sách hoặc tác giả"
							placeholder="Tìm tên sách hoặc tác giả..."
							value={searchInput}
							onChange={(event) => setSearchInput(event.target.value)}
						/>
					</label>
					<label className={styles.sortLabel}>
						<span className={styles.visuallyHidden}>Sắp xếp sách</span>
						<select
							value={sort}
							onChange={(event) => {
								setLoading(true);
								setError("");
								setSort(event.target.value);
								setPage(1);
							}}
						>
							<option value="featured">Nổi bật</option>
							<option value="newest">Mới nhất</option>
							<option value="price_asc">Giá tham khảo/ngày thấp đến cao</option>
							<option value="price_desc">Giá tham khảo/ngày cao đến thấp</option>
							<option value="title">Tên sách A–Z</option>
						</select>
					</label>
					<button className={styles.searchButton} type="submit">Tìm sách</button>
				</form>

				<p className={styles.filterHeading}>Hình thức</p>
				<div className={styles.modeList} role="group" aria-label="Lọc theo hình thức">
					{modeOptions.map((option) => (
						<button
							className={`${styles.categoryButton} ${mode === option.value ? styles.categoryActive : ""}`}
							key={option.value}
							type="button"
							aria-pressed={mode === option.value}
							onClick={() => {
								if (mode === option.value) return;
								setMode(option.value);
								setPage(1);
								setLoading(true);
								setError("");
							}}
						>
							{option.label}
						</button>
					))}
					<button className={`${styles.categoryButton} ${styles.resetButton}`} type="button" onClick={resetFilters}>
						Đặt lại
					</button>
				</div>

				<div className={styles.categoryList} aria-label="Lọc theo thể loại">
					<button
						className={`${styles.categoryButton} ${category === "" ? styles.categoryActive : ""}`}
						type="button"
						aria-pressed={category === ""}
						onClick={() => {
							if (!category) return;
							setLoading(true);
							setError("");
							setCategory("");
							setPage(1);
						}}
					>
						Tất cả sách
					</button>
					{categories.map((name) => (
						<button
							className={`${styles.categoryButton} ${category === name ? styles.categoryActive : ""}`}
							key={name}
							type="button"
							aria-pressed={category === name}
							onClick={() => {
								setLoading(true);
								setError("");
								setCategory(category === name ? "" : name);
								setPage(1);
							}}
						>
							{name}
						</button>
					))}
				</div>

				{error ? (
					<div className={styles.feedback} role="alert">
						<p>{error} Vui lòng kiểm tra kết nối cơ sở dữ liệu rồi thử lại.</p>
						<button
							type="button"
							onClick={() => {
								setLoading(true);
								setError("");
								setRetry((value) => value + 1);
							}}
						>
							Thử tải lại
						</button>
					</div>
				) : loading ? (
					<div className={styles.feedback} role="status">Đang tải tủ sách...</div>
				) : books.length === 0 ? (
					<div className={styles.feedback} role="status">Không tìm thấy sách phù hợp. Hãy thử bộ lọc khác.</div>
				) : (
					<>
						<div className={styles.bookGrid}>
							{books.map((book) => (
								<article className={styles.bookCard} key={book.id}>
									<div className={styles.coverWrap}>
										{book.coverUrl ? (
											<Link
												className={styles.coverLink}
												href={`/books/${encodeURIComponent(book.slug)}`}
												aria-label={`Xem chi tiết ${book.title}`}
											>
												<div
													className={styles.cover}
													role="img"
													aria-label={`Bìa sách ${book.title}`}
													style={{ backgroundImage: `url("${book.coverUrl.replaceAll('"', "%22")}")` }}
												/>
											</Link>
										) : (
											<Link
												className={styles.coverLink}
												href={`/books/${encodeURIComponent(book.slug)}`}
												aria-label={`Xem chi tiết ${book.title}`}
											>
												<div className={`${styles.cover} ${styles.coverFallback}`} aria-label={`Sách ${book.title}`}>
													<span>BOOK<br />NEST</span>
												</div>
											</Link>
										)}
										{book.featured && <span className={styles.featuredBadge}>Được yêu thích</span>}
										<span className={styles.formatBadge}>
											{book.hasDigitalContent ? "Có bản đọc online" : "Sách bản in"}
										</span>
									</div>
									<div className={styles.bookInfo}>
										<span className={styles.bookCategory}>{book.category.name}</span>
										<h3><Link href={`/books/${encodeURIComponent(book.slug)}`}>{book.title}</Link></h3>
										<p className={styles.author}>{book.author}</p>
										<p className={styles.description}>{book.description}</p>
										<div className={styles.bookFooter}>
											<div>
												<strong>{book.salePrice ? formatPrice(book.salePrice) : "Chưa có giá"}</strong>
												<span>giá mua</span>
											</div>
											<span className={book.saleStock > 0 ? styles.available : styles.unavailable}>
												{book.saleStock > 0 ? `Còn ${book.saleStock} bản bán` : "Tạm hết bản bán"}
											</span>
										</div>
										<p className={styles.rentalPriceNote}>
											Giá tham khảo 7 ngày (có thể chọn 3, 5 hoặc 7 ngày trong giỏ): online {book.salePrice ? formatPrice(getRentalQuote(book.salePrice, "ONLINE").amountDue) : "—"}
											{book.available > 0 && book.salePrice ? ` · bản in phí ${formatPrice(getRentalQuote(book.salePrice, "OFFLINE").rentalFee)} + cọc ${formatPrice(getRentalQuote(book.salePrice, "OFFLINE").amountDue - getRentalQuote(book.salePrice, "OFFLINE").rentalFee)}; thu ${formatPrice(getRentalQuote(book.salePrice, "OFFLINE").amountDue)}, hoàn cọc nếu đúng hạn` : ""}
										</p>
										<div className={styles.bookActions}>
											<button
												className={styles.purchaseButton}
												type="button"
												disabled={!book.salePrice || book.saleStock <= 0}
												onClick={() => addToPurchaseCart(book)}
											>
												Thêm giỏ mua
											</button>
											{book.hasDigitalContent && (
												<button
													className={styles.rentButton}
													type="button"
													disabled={!book.salePrice}
													onClick={() => addToRentalCart(book, "ONLINE")}
												>
													Thuê online
												</button>
											)}
											{book.available > 0 && (
												<button
													className={styles.rentButton}
													type="button"
													disabled={!book.salePrice}
													onClick={() => addToRentalCart(book, "OFFLINE")}
												>
													Thuê bản in
												</button>
											)}
										</div>
									</div>
								</article>
							))}
						</div>
						{pageCount > 1 && (
							<nav className={styles.pagination} aria-label="Phân trang danh sách sách">
								<button
									type="button"
									disabled={page <= 1}
									onClick={() => {
										setPage((current) => Math.max(1, current - 1));
										setLoading(true);
										setError("");
									}}
								>
									Trang trước
								</button>
								<span>Trang {page} / {pageCount}</span>
								<button
									type="button"
									disabled={page >= pageCount}
									onClick={() => {
										setPage((current) => Math.min(pageCount, current + 1));
										setLoading(true);
										setError("");
									}}
								>
									Trang sau
								</button>
							</nav>
						)}
					</>
				)}
			</section>

			<section className={styles.about} id="about">
				<span className={styles.aboutMark}>B</span>
				<div>
					<span className={styles.eyebrow}>ĐỌC THEO CÁCH CỦA BẠN</span>
					<h2>Những câu chuyện hay luôn đáng để sẻ chia.</h2>
					<p>BookNest giúp bạn tìm cuốn sách phù hợp, thuê dễ dàng và dành chỗ cho câu chuyện tiếp theo.</p>
				</div>
				<Link href="/register">Tạo tài khoản miễn phí <span aria-hidden="true">→</span></Link>
			</section>

			<footer className={styles.footer}>
				<Link className={styles.brand} href="/">
					<span className={styles.brandMark}>B</span>
					<span>BookNest</span>
				</Link>
				<span>Thêm một trang sách, thêm một thế giới.</span>
			</footer>
			<ChatWidget />
		</main>
	);
}
