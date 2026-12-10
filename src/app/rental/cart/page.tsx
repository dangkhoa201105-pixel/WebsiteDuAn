"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { QRCode } from "antd";
import Link from "next/link";
import styles from "../../commerce-cart.module.css";
import {
	getRentalQuote,
	OFFLINE_REFUND_PERCENT,
	RENTAL_DAY_OPTIONS,
	RENTAL_PERIOD_DAYS,
} from "@/lib/rental-pricing";
import { useCatalogBooks } from "@/lib/use-catalog-books";
import { useCartServerSync } from "@/lib/use-cart-server-sync";
import { useRentalCartStore } from "@/store/rental-cart-store";

function getResponseMessage(payload: unknown, fallback: string) {
	if (payload && typeof payload === "object" && "message" in payload && typeof payload.message === "string") {
		return payload.message;
	}
	return fallback;
}

function getPayment(payload: unknown, provider: "PAYOS" | "PAYOS_SANDBOX" | "SEPAY" | "SEPAY_TEST") {
	if (!payload || typeof payload !== "object" || !("payment" in payload) || !payload.payment ||
		typeof payload.payment !== "object") return null;
	const payment = payload.payment;
	if (!("qrCode" in payment) || typeof payment.qrCode !== "string" ||
		!("amount" in payment) || typeof payment.amount !== "number" ||
		!("expiresAt" in payment) || (typeof payment.expiresAt !== "string" && !(payment.expiresAt instanceof Date)) ||
		!("loanRequestId" in payload) || typeof payload.loanRequestId !== "string") return null;
	return {
		loanRequestId: payload.loanRequestId,
		provider,
		qrCode: payment.qrCode,
		checkoutUrl: "checkoutUrl" in payment && typeof payment.checkoutUrl === "string" ? payment.checkoutUrl : "",
		amount: payment.amount,
		expiresAt: payment.expiresAt instanceof Date ? payment.expiresAt.toISOString() : payment.expiresAt,
		sandbox: provider === "PAYOS_SANDBOX",
		...(provider.startsWith("SEPAY") && "paymentCode" in payment && typeof payment.paymentCode === "string" ? { paymentCode: payment.paymentCode } : {}),
		...(provider.startsWith("SEPAY") && "bankBin" in payment && typeof payment.bankBin === "string" ? { bankBin: payment.bankBin } : {}),
		...(provider.startsWith("SEPAY") && "bankAccount" in payment && typeof payment.bankAccount === "string" ? { bankAccount: payment.bankAccount } : {}),
	};
}

const formatPrice = (price: number) => `${price.toLocaleString("vi-VN")}đ`;

export default function RentalCartPage() {
	const items = useRentalCartStore((state) => state.items);
	const rentalMode = useRentalCartStore((state) => state.rentalMode);
	const setRentalMode = useRentalCartStore((state) => state.setRentalMode);
	const setDays = useRentalCartStore((state) => state.setDays);
	const removeItem = useRentalCartStore((state) => state.removeItem);
	const clearCart = useRentalCartStore((state) => state.clear);
	const { books, loading, error: catalogError, retry } = useCatalogBooks(items.map((item) => item.bookId));
	const cartSync = useCartServerSync("rental");
	const [submitting, setSubmitting] = useState(false);
	const [paymentMethod, setPaymentMethod] = useState<"SIMULATED" | "PAYOS" | "PAYOS_SANDBOX" | "SEPAY" | "SEPAY_TEST">("SIMULATED");
	const [payosSandboxEnabled, setPayosSandboxEnabled] = useState(false);
	const [sepayAvailability, setSepayAvailability] = useState({ liveReady: false, testReady: false });
	const [error, setError] = useState("");
	const [needsLogin, setNeedsLogin] = useState(false);
	const [completed, setCompleted] = useState(false);
	const [payosPayment, setPayosPayment] = useState<ReturnType<typeof getPayment>>(null);
	const [payosPaymentStatus, setPayosPaymentStatus] = useState<"PENDING" | "PAID" | "EXPIRED">("PENDING");
	const [payosStatusError, setPayosStatusError] = useState("");
	const requestRef = useRef<{ fingerprint: string; key: string } | null>(null);

	useEffect(() => {
		void fetch("/api/payments/payos/status", { cache: "no-store" })
			.then(async (response) => {
				if (!response.ok) throw new Error("Không thể kiểm tra khả dụng của PayOS sandbox.");
				const result: unknown = await response.json();
				if (!result || typeof result !== "object" || !("sandboxEnabled" in result) || typeof result.sandboxEnabled !== "boolean") {
					throw new Error("Trạng thái PayOS sandbox không hợp lệ.");
				}
				setPayosSandboxEnabled(result.sandboxEnabled);
			})
			.catch(() => setPayosSandboxEnabled(false));
	}, []);
	useEffect(() => {
		void fetch("/api/payments/sepay/status", { cache: "no-store" })
			.then(async (response) => {
				if (!response.ok) throw new Error("Không thể kiểm tra trạng thái SePay.");
				const result: unknown = await response.json();
				if (!result || typeof result !== "object" ||
					!("liveReady" in result) || typeof result.liveReady !== "boolean" ||
					!("testReady" in result) || typeof result.testReady !== "boolean") {
					throw new Error("Trạng thái SePay không hợp lệ.");
				}
				setSepayAvailability({ liveReady: result.liveReady, testReady: result.testReady });
			})
			.catch(() => setSepayAvailability({ liveReady: false, testReady: false }));
	}, []);

	const rows = useMemo(() => items.map((item) => ({
		item,
		book: books.find((book) => book.id === item.bookId),
	})), [books, items]);
	const activeRentalMode = rentalMode ?? "OFFLINE";
	const quotes = rows.map(({ item, book }) => book?.salePrice && book.salePrice > 0
		? getRentalQuote(book.salePrice, activeRentalMode, item.days ?? RENTAL_PERIOD_DAYS)
		: null);
	const totalDue = quotes.reduce((sum, quote) => sum + (quote?.amountDue ?? 0), 0);
	const rentalFeeTotal = quotes.reduce((sum, quote) => sum + (quote?.rentalFee ?? 0), 0);
	const refundTotal = quotes.reduce((sum, quote) =>
		sum + Math.round((quote?.refundableDeposit ?? 0) * OFFLINE_REFUND_PERCENT / 100), 0);
	const invalidItems = rows.some(({ book }) =>
		!book || !book.salePrice || book.salePrice <= 0 ||
		(activeRentalMode === "ONLINE" && !book.hasDigitalContent) ||
		(activeRentalMode === "OFFLINE" && book.available <= 0),
	);
	const fingerprint = JSON.stringify({
		rentalMode: activeRentalMode,
		paymentMethod,
		items: items.map(({ bookId, days }) => ({ bookId, days: days ?? RENTAL_PERIOD_DAYS })).sort((a, b) => a.bookId.localeCompare(b.bookId)),
	});

	const payosLoanRequestId = payosPayment?.loanRequestId;
	useEffect(() => {
		if (!payosLoanRequestId || payosPaymentStatus !== "PENDING") return;
		let active = true;
		const poll = async () => {
			try {
				const sandbox = payosPayment?.sandbox === true;
				const sepay = payosPayment?.provider === "SEPAY" || payosPayment?.provider === "SEPAY_TEST";
				const response = await fetch(`/api/loans/${payosLoanRequestId}/${sepay ? "sepay-checkout" : sandbox ? "sandbox-checkout" : "checkout"}`, { cache: "no-store" });
				const result: unknown = await response.json().catch(() => null);
				if (!response.ok) throw new Error(getResponseMessage(result, "Không thể kiểm tra trạng thái thanh toán."));
				if (!result || typeof result !== "object" || !("paymentStatus" in result) ||
					(result.paymentStatus !== "PENDING" && result.paymentStatus !== "PAID" && result.paymentStatus !== "EXPIRED")) {
					throw new Error("Trạng thái thanh toán PayOS không hợp lệ.");
				}
				if (active) {
					setPayosPaymentStatus(result.paymentStatus);
					setPayosStatusError("");
				}
			} catch (pollError) {
				if (active) setPayosStatusError(pollError instanceof Error ? pollError.message : "Không thể kiểm tra trạng thái thanh toán.");
			}
		};
		const interval = window.setInterval(() => void poll(), 5000);
		void poll();
		return () => {
			active = false;
			window.clearInterval(interval);
		};
	}, [payosLoanRequestId, payosPayment?.provider, payosPayment?.sandbox, payosPaymentStatus]);

	const checkout = async () => {
		if (!items.length || invalidItems) {
			setError("Vui lòng kiểm tra hình thức thuê và điều kiện của từng sách trước khi xác nhận.");
			return;
		}
		setSubmitting(true);
		setError("");
		setNeedsLogin(false);
		try {
			if (!requestRef.current || requestRef.current.fingerprint !== fingerprint) {
				requestRef.current = { fingerprint, key: crypto.randomUUID() };
			}
			const response = await fetch("/api/loans", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"Idempotency-Key": requestRef.current.key,
				},
				body: JSON.stringify({
					items: items.map(({ bookId, days }) => ({ bookId, days: days ?? RENTAL_PERIOD_DAYS })),
					rentalMode: activeRentalMode,
					paymentMethod: activeRentalMode === "ONLINE" ? paymentMethod : "SIMULATED",
				}),
			});
			const payload: unknown = await response.json().catch(() => null);
			if (!response.ok) {
				if (response.status === 401) setNeedsLogin(true);
				throw new Error(getResponseMessage(payload, "Không thể tạo phiếu thuê. Vui lòng thử lại."));
			}
			if (paymentMethod !== "SIMULATED" && activeRentalMode === "ONLINE") {
				const payment = getPayment(payload, paymentMethod);
				if (!payment) throw new Error("Cổng thanh toán chưa trả về mã QR hợp lệ. Hãy xem lịch sử giao dịch trước khi thử lại.");
				setPayosPayment(payment);
				setPayosPaymentStatus("PENDING");
			}
			clearCart();
			requestRef.current = null;
			setCompleted(true);
		} catch (requestError: unknown) {
			setError(requestError instanceof Error ? requestError.message : "Không thể tạo phiếu thuê. Vui lòng thử lại.");
		} finally {
			setSubmitting(false);
		}
	};

	return (
		<main className={styles.page}>
			<div className={styles.shell}>
				<header className={styles.topbar}>
					<Link className={styles.brand} href="/">
						<span className={styles.brandMark}>B</span>
						<span>BookNest</span>
					</Link>
					<nav className={styles.topLinks} aria-label="Điều hướng">
						<Link href="/">Khám phá sách</Link>
						<Link href="/purchase/cart">Giỏ mua</Link>
						<Link href="/account/history">Lịch sử giao dịch</Link>
					</nav>
				</header>

				<section className={styles.card}>
					<span className={styles.eyebrow}>THUÊ SÁCH</span>
					<h1 className={styles.title}>Giỏ thuê sách</h1>
					<p className={styles.intro}>Chọn riêng thời hạn cho từng sách: 3, 5 hoặc 7 ngày. Phí thuê được tính theo tỷ lệ trên gói 7 ngày.</p>
					{cartSync.status === "synced" && <div className={styles.notice}>Giỏ thuê đã được đồng bộ với tài khoản.</div>}
					{cartSync.error && <div className={styles.error} role="alert">{cartSync.error} <button type="button" onClick={() => void cartSync.retry()}>Thử đồng bộ lại</button></div>}

					{catalogError ? (
						<div className={styles.feedback} role="alert">
							{catalogError}
							<br />
							<button className={styles.secondaryButton} type="button" onClick={retry}>Tải lại thông tin sách</button>
						</div>
					) : loading ? (
						<div className={styles.feedback} role="status">Đang kiểm tra sách, ebook và tồn kho...</div>
					) : completed ? (
						<div className={`${styles.notice} ${styles.noticeSuccess}`} role="status">
							{payosPayment ? (
								<>
									<h2>{payosPayment.provider === "SEPAY_TEST" ? "Mã QR SePay Test mode" : payosPayment.sandbox ? "Mã QR PayOS sandbox — chỉ thử nghiệm" : "Quét mã QR để thanh toán thuê online"}</h2>
									<p>Tổng thanh toán: <strong>{formatPrice(payosPayment.amount)}</strong>. Thời hạn thuê bắt đầu sau khi webhook xác nhận.</p>
									<QRCode value={payosPayment.qrCode} size={240} />
									{payosPayment.provider.startsWith("SEPAY") && <p>
										Tài khoản nhận: {payosPayment.bankAccount} · BIN: {payosPayment.bankBin}
										{payosPayment.paymentCode && <> · Nội dung: <strong>{payosPayment.paymentCode}</strong></>}
									</p>}
									<p role="status">
										{payosPaymentStatus === "PAID"
											? "Thanh toán thành công. Quyền đọc đã được kích hoạt."
											: payosPaymentStatus === "EXPIRED"
												? "Mã thanh toán đã hết hạn. Hãy tạo lại phiếu thuê để tiếp tục."
												: payosPayment.provider.startsWith("SEPAY") ? "Đang chờ webhook SePay xác nhận giao dịch..." : "Đang chờ PayOS xác nhận giao dịch..."}
									</p>
									{payosPayment.sandbox && <p><strong>PAYOS SANDBOX — QR mô phỏng, không phải mã chuyển khoản và không có tiền thật được chuyển.</strong></p>}
									{payosPayment.provider === "SEPAY_TEST" && <p><strong>SEPAY TEST MODE — hãy mô phỏng giao dịch trong tài khoản thử nghiệm SePay; QR không chuyển tiền thật.</strong></p>}
									{payosStatusError && <p className={styles.error} role="alert">{payosStatusError}</p>}
									{payosPaymentStatus === "PAID" && <Link href="/account/library">Mở thư viện sách</Link>}
									{payosPayment.checkoutUrl && <a href={payosPayment.checkoutUrl} target="_blank" rel="noreferrer">Mở trang thanh toán PayOS</a>}
									{payosPayment.sandbox && payosPaymentStatus === "PENDING" && (
										<button
											className={styles.secondaryButton}
											type="button"
											onClick={() => void fetch(`/api/loans/${payosPayment.loanRequestId}/sandbox-payment`, { method: "POST" }).then(async (response) => {
												const result: unknown = await response.json().catch(() => null);
												if (!response.ok) throw new Error(getResponseMessage(result, "Không thể mô phỏng thanh toán."));
												setPayosPaymentStatus("PAID");
											}).catch((paymentError: unknown) => setPayosStatusError(paymentError instanceof Error ? paymentError.message : "Không thể mô phỏng thanh toán."))}
										>
											Mô phỏng thanh toán thành công (không chuyển tiền)
										</button>
									)}
								</>
							) : activeRentalMode === "OFFLINE"
								? "Đã tạo phiếu thuê bản in ở trạng thái chờ bàn giao. Thời hạn đã chọn và khoản thu chỉ bắt đầu khi nhân viên xác nhận giao sách."
								: "Đã tạo lượt thuê online đang hoạt động với thời hạn đã chọn; thanh toán được mô phỏng."}{" "}
							{!payosPayment && <>Xem thông tin tại <Link href="/account/history">lịch sử giao dịch</Link>.</>}
						</div>
					) : !items.length ? (
						<div className={styles.empty}>
							Giỏ thuê đang trống.
							<div className={styles.actions}><Link className={styles.secondaryButton} href="/">Khám phá sách</Link></div>
						</div>
					) : (
						<>
							<div className={styles.checkoutFields}>
								<label className={styles.fieldLabel}>
									Hình thức thuê
									<select
										value={activeRentalMode}
										onChange={(event) => {
											setRentalMode(event.target.value === "ONLINE" ? "ONLINE" : "OFFLINE");
											if (event.target.value !== "ONLINE") setPaymentMethod("SIMULATED");
											setError("");
										}}
									>
										<option value="ONLINE">Thuê online — chỉ sách có ebook hợp lệ</option>
										<option value="OFFLINE">Thuê bản in — cần còn bản sách vật lý</option>
									</select>
								</label>
							</div>

							<div className={styles.itemList}>
								{rows.map(({ item, book }, index) => {
									const quote = quotes[index];
									const availableForMode = book && (activeRentalMode === "ONLINE" ? book.hasDigitalContent : book.available > 0);
									return (
										<article className={styles.item} key={item.bookId}>
											<div
												className={`${styles.cover} ${!book?.coverUrl ? styles.coverFallback : ""}`}
												role="img"
												aria-label={book ? `Bìa sách ${book.title}` : "Không tìm thấy bìa sách"}
												style={book?.coverUrl ? { backgroundImage: `url("${book.coverUrl.replaceAll('"', "%22")}")`, backgroundPosition: "center", backgroundSize: "cover" } : undefined}
											>
												{!book?.coverUrl && "BOOKNEST"}
											</div>
											<div className={styles.itemInfo}>
												<h2>{book?.title ?? "Sách không còn trong danh mục"}</h2>
												<p>{book?.author ?? "Không thể tải thông tin sách."}</p>
												<p className={styles.itemPrice}>
													{quote ? `Phí thuê ${formatPrice(quote.rentalFee)}` : "Chưa có giá thuê hợp lệ"}
												</p>
												{quote && activeRentalMode === "OFFLINE" && (
													<p>Cọc {formatPrice(quote.amountDue - quote.rentalFee)} · Tổng thu mô phỏng {formatPrice(quote.amountDue)} · Hoàn cọc {formatPrice(Math.round(quote.refundableDeposit * OFFLINE_REFUND_PERCENT / 100))} nếu trả đúng hạn</p>
												)}
												<label className={styles.fieldLabel}>
													Thời hạn thuê
													<select
														aria-label={`Thời hạn thuê ${book?.title ?? "sách"}`}
														value={item.days ?? RENTAL_PERIOD_DAYS}
														onChange={(event) => setDays(item.bookId, Number(event.target.value))}
													>
														{RENTAL_DAY_OPTIONS.map((days) => <option key={days} value={days}>{days} ngày</option>)}
													</select>
												</label>
												{book && !availableForMode && (
													<p className={styles.error}>
														{activeRentalMode === "ONLINE" ? "Sách chưa có ebook hợp lệ." : "Sách bản in đã hết."}
													</p>
												)}
											</div>
											<div className={styles.itemControls}>
												<button className={styles.removeButton} type="button" onClick={() => removeItem(item.bookId)}>Xóa</button>
											</div>
										</article>
									);
								})}
							</div>

							<div className={styles.summary}>
								<span>{activeRentalMode === "ONLINE" ? `Tổng phí thuê online${paymentMethod === "PAYOS" ? " · PayOS" : " · mô phỏng"}` : `Tổng mô phỏng (phí thuê ${formatPrice(rentalFeeTotal)} + cọc ${formatPrice(totalDue - rentalFeeTotal)}; hoàn cọc ${formatPrice(refundTotal)} đúng hạn)`}</span>
								<strong>{formatPrice(totalDue)}</strong>
							</div>

							<div className={styles.checkoutFields}>
								{activeRentalMode === "ONLINE" && (
									<label className={styles.fieldLabel}>
										Phương thức thanh toán
										<select
											value={paymentMethod}
											onChange={(event) => setPaymentMethod(
												event.target.value === "PAYOS" || event.target.value === "PAYOS_SANDBOX" ||
													event.target.value === "SEPAY" || event.target.value === "SEPAY_TEST"
													? event.target.value
													: "SIMULATED",
											)}
										>
											<option value="SIMULATED">Thanh toán mô phỏng (không thu tiền thật)</option>
											<option value="PAYOS">PayOS · quét mã QR</option>
											{payosSandboxEnabled && <option value="PAYOS_SANDBOX">PayOS sandbox · QR mô phỏng, không chuyển tiền</option>}
											{sepayAvailability.liveReady && <option value="SEPAY">SePay · chuyển khoản QR thật</option>}
											{sepayAvailability.testReady && <option value="SEPAY_TEST">SePay Test mode · không chuyển tiền thật</option>}
										</select>
									</label>
								)}
								<div className={styles.notice}>
									{activeRentalMode === "ONLINE"
										? paymentMethod === "PAYOS" || paymentMethod === "SEPAY"
											? `Phí thuê online được tính theo thời hạn đã chọn, theo tỷ lệ từ gói 7 ngày. Quyền đọc và thời hạn chỉ bắt đầu sau khi webhook ${paymentMethod === "SEPAY" ? "SePay" : "PayOS"} xác nhận đã nhận đủ tiền.`
											: paymentMethod === "PAYOS_SANDBOX"
												? "Sandbox tạo QR mô phỏng và cho phép bạn giả lập xác nhận thanh toán. Không chuyển tiền thật, không gọi PayOS."
												: paymentMethod === "SEPAY_TEST"
													? "SePay Test mode xác nhận bằng giao dịch mô phỏng trên tài khoản thử nghiệm; không chuyển tiền thật."
											: "Phí thuê online được tính theo tỷ lệ từ gói 7 ngày; không phụ thuộc tồn kho bản in nhưng cần ebook hợp lệ. Lượt thuê bắt đầu ngay và thanh toán được mô phỏng."
										: "Phí thuê bản in được tính theo thời hạn đã chọn, cọc bằng 40% giá bán; nhân viên thu phí thuê và cọc khi bàn giao. Hủy được khi còn chờ bàn giao, sau khi bắt đầu thuê không thể hủy. Trả đúng hạn được hoàn mô phỏng cọc; trả trễ không được hoàn."}
								</div>
							</div>

							{error && <div className={styles.error} role="alert">{error}</div>}
							{needsLogin && <div className={styles.notice}>Giỏ hàng đã được lưu trên thiết bị này. <Link href="/login">Đăng nhập</Link> rồi quay lại để xác nhận thuê.</div>}

							<div className={styles.actions}>
								<button className={styles.primaryButton} type="button" disabled={submitting || invalidItems || ["syncing", "error", "conflict"].includes(cartSync.status)} onClick={() => void checkout()}>
									{submitting ? "Đang tạo phiếu..." : paymentMethod === "PAYOS" && activeRentalMode === "ONLINE" ? "Tạo QR thanh toán PayOS" : paymentMethod === "SEPAY" && activeRentalMode === "ONLINE" ? "Tạo QR thanh toán SePay" : (paymentMethod === "PAYOS_SANDBOX" || paymentMethod === "SEPAY_TEST") && activeRentalMode === "ONLINE" ? "Tạo QR thử nghiệm" : "Xác nhận thuê (mô phỏng)"}
								</button>
								<button className={styles.textButton} type="button" onClick={clearCart}>Xóa toàn bộ giỏ</button>
								<Link className={styles.secondaryButton} href="/">Tiếp tục khám phá</Link>
							</div>
						</>
					)}
				</section>
			</div>
		</main>
	);
}
