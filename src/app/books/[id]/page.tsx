import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { findBookByIdentifier, findRelatedBooks } from "@/lib/book-details";
import { getRentalQuote } from "@/lib/rental-pricing";
import BookActions from "./book-actions";
import styles from "./book-details.module.css";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

const formatPrice = (price: number) => `${price.toLocaleString("vi-VN")}đ`;

export default async function BookDetailsPage({ params }: Props) {
	const { id } = await params;
	const book = await findBookByIdentifier(id);
	if (!book) notFound();

	const relatedBooks = await findRelatedBooks(book);
	const rentalQuote = book.salePrice > 0
		? getRentalQuote(book.salePrice, "OFFLINE")
		: null;

	return (
		<main className={styles.page}>
			<header className={styles.header}>
				<Link className={styles.brand} href="/" aria-label="BookNest - Trang chủ">
					<span className={styles.brandMark}>B</span>
					<span>BookNest</span>
				</Link>
				<nav aria-label="Điều hướng mua sắm">
					<Link href="/#catalog">Khám phá sách</Link>
					<Link href="/purchase/cart">Giỏ mua</Link>
					<Link href="/rental/cart">Giỏ thuê</Link>
				</nav>
			</header>

			<div className={styles.content}>
				<nav className={styles.breadcrumb} aria-label="Đường dẫn">
					<Link href="/">Trang chủ</Link>
					<span aria-hidden="true">/</span>
					<Link href="/#catalog">Danh sách sách</Link>
					<span aria-hidden="true">/</span>
					<span aria-current="page">{book.title}</span>
				</nav>

				<section className={styles.product}>
					<div className={styles.coverPanel}>
						{book.coverUrl ? (
							<Image
								className={styles.cover}
								src={book.coverUrl}
								alt={`Bìa sách ${book.title}`}
								width={560}
								height={760}
								unoptimized
								priority
							/>
						) : (
							<div className={styles.coverFallback} role="img" aria-label={`Chưa có ảnh bìa cho ${book.title}`}>
								<span>BOOKNEST</span>
								<strong>{book.title}</strong>
								<small>{book.author}</small>
							</div>
						)}
						{book.featured && <span className={styles.featured}>Được yêu thích</span>}
					</div>

					<div className={styles.details}>
						<p className={styles.eyebrow}>{book.category.name}</p>
						<h1>{book.title}</h1>
						<p className={styles.author}>Tác giả: {book.author}</p>
						<p className={styles.summary}>{book.description}</p>

						<div className={styles.stockPanel} aria-label="Tình trạng tồn kho hiện tại">
							<div>
								<span>Bản bán có sẵn</span>
								<strong className={book.saleStock > 0 ? styles.inStock : styles.outOfStock}>
									{book.saleStock > 0 ? `${book.saleStock} cuốn` : "Tạm hết"}
								</strong>
							</div>
							<div>
								<span>Bản in có thể thuê</span>
								<strong className={book.available > 0 ? styles.inStock : styles.outOfStock}>
									{book.available > 0 ? `${book.available} cuốn` : "Tạm hết"}
								</strong>
							</div>
							<div>
								<span>Đọc online</span>
								<strong className={book.hasDigitalContent ? styles.inStock : styles.outOfStock}>
									{book.hasDigitalContent ? "Có nội dung số" : "Chưa có nội dung số"}
								</strong>
							</div>
						</div>

						<div className={styles.pricing}>
							<article className={styles.purchasePrice}>
								<span>Giá mua</span>
								<strong>{book.salePrice > 0 ? formatPrice(book.salePrice) : "Chưa có giá bán"}</strong>
								<small>Quyền đọc online chỉ áp dụng nếu sách có nội dung số.</small>
							</article>
							<article className={styles.rentalPrice}>
								<span>Thuê bản in · 7 ngày</span>
								<strong>{rentalQuote ? formatPrice(rentalQuote.amountDue) : "Chưa có giá thuê"}</strong>
								<small>
									{rentalQuote
										? `Phí thuê ${formatPrice(rentalQuote.rentalFee)} · khoản cọc/thu trước được xác nhận trong giỏ thuê.`
										: "Sách chưa có giá phù hợp để tính phí thuê."}
								</small>
							</article>
							{book.hasDigitalContent && book.salePrice > 0 && (
								<article className={styles.onlinePrice}>
									<span>Thuê online · 7 ngày</span>
									<strong>{formatPrice(getRentalQuote(book.salePrice, "ONLINE").amountDue)}</strong>
									<small>Không chiếm bản in; quyền đọc bắt đầu sau khi thuê được xác nhận.</small>
								</article>
							)}
						</div>

						<BookActions
							book={{
								id: book.id,
								title: book.title,
								salePrice: book.salePrice,
								saleStock: book.saleStock,
								available: book.available,
								hasDigitalContent: book.hasDigitalContent,
							}}
						/>

						<div className={styles.ratingNote}>
							<span aria-hidden="true">☆</span>
							<span>Đánh giá người đọc chưa được lưu trong hệ thống.</span>
						</div>
					</div>
				</section>

				<section className={styles.descriptionSection}>
					<p className={styles.eyebrow}>GIỚI THIỆU</p>
					<h2>Về cuốn sách</h2>
					<p>{book.description}</p>
				</section>

				{relatedBooks.length > 0 && (
					<section className={styles.relatedSection}>
						<div className={styles.sectionHeading}>
							<div>
								<p className={styles.eyebrow}>CÙNG THỂ LOẠI</p>
								<h2>Có thể bạn cũng thích</h2>
							</div>
							<Link href="/#catalog">Xem toàn bộ sách <span aria-hidden="true">→</span></Link>
						</div>
						<div className={styles.relatedGrid}>
							{relatedBooks.map((related) => (
								<Link
									className={styles.relatedCard}
									href={`/books/${encodeURIComponent(related.slug)}`}
									key={related.id}
								>
									{related.coverUrl ? (
										<Image
											src={related.coverUrl}
											alt={`Bìa sách ${related.title}`}
											width={180}
											height={240}
											unoptimized
										/>
									) : (
										<span className={styles.relatedFallback}>BOOKNEST</span>
									)}
									<span className={styles.relatedTitle}>{related.title}</span>
									<span className={styles.relatedAuthor}>{related.author}</span>
									<span className={styles.relatedPrice}>
										{related.salePrice > 0 ? formatPrice(related.salePrice) : "Chưa có giá bán"}
									</span>
								</Link>
							))}
						</div>
					</section>
				)}
			</div>
		</main>
	);
}
