"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { QRCode } from "antd";
import styles from "../../commerce-cart.module.css";
import { getCoinDiscount, getMaxRedeemableCoins } from "@/lib/booknest-coins";
import { getShippingFee } from "@/lib/delivery-pricing";
import { useCatalogBooks } from "@/lib/use-catalog-books";
import { useCartServerSync } from "@/lib/use-cart-server-sync";
import { usePurchaseCartStore } from "@/store/purchase-cart-store";

function getResponseMessage(payload: unknown, fallback: string) {
	if (payload && typeof payload === "object" && "message" in payload && typeof payload.message === "string") {
		return payload.message;
	}
	return fallback;
}

function getOrderResponse(payload: unknown) {
	if (!payload || typeof payload !== "object") return null;
	return {
		id: "id" in payload && typeof payload.id === "string" ? payload.id : "",
		coinDiscount: "coinDiscount" in payload && typeof payload.coinDiscount === "number" ? payload.coinDiscount : 0,
	};
}

function getSePayPayment(payload: unknown, orderId: string, provider: "SEPAY" | "SEPAY_TEST") {
	if (!payload || typeof payload !== "object" ||
		!("qrCode" in payload) || typeof payload.qrCode !== "string" ||
		!("amount" in payload) || typeof payload.amount !== "number" ||
		!("expiresAt" in payload) || typeof payload.expiresAt !== "string") return null;
	return {
		orderId,
		provider,
		qrCode: payload.qrCode,
		amount: payload.amount,
		expiresAt: payload.expiresAt,
		paymentCode: "paymentCode" in payload && typeof payload.paymentCode === "string" ? payload.paymentCode : "",
		bankBin: "bankBin" in payload && typeof payload.bankBin === "string" ? payload.bankBin : "",
		bankAccount: "bankAccount" in payload && typeof payload.bankAccount === "string" ? payload.bankAccount : "",
	};
}

const formatPrice = (price: number) => `${price.toLocaleString("vi-VN")}đ`;
const initialAddress = {
	recipientName: "",
	recipientPhone: "",
	addressDetail: "",
	addressWard: "",
	addressDistrict: "",
	addressProvince: "",
	deliveryNote: "",
};

type Address = {
	id: string;
	label: string;
	recipientName: string;
	recipientPhone: string;
	addressDetail: string;
	addressWard: string;
	addressDistrict: string | null;
	addressProvince: string;
	deliveryNote: string | null;
	isDefault: boolean;
};

export default function PurchaseCartPage() {
	const items = usePurchaseCartStore((state) => state.items);
	const setQuantity = usePurchaseCartStore((state) => state.setQuantity);
	const removeItem = usePurchaseCartStore((state) => state.removeItem);
	const clearCart = usePurchaseCartStore((state) => state.clear);
	const { books, loading, error: catalogError, retry } = useCatalogBooks(items.map((item) => item.bookId));
	const cartSync = useCartServerSync("purchase");
	const [paymentMethod, setPaymentMethod] = useState<"CASH" | "SIMULATED" | "PAYOS" | "PAYOS_SANDBOX" | "SEPAY" | "SEPAY_TEST">("SIMULATED");
	const [payosSandboxEnabled, setPayosSandboxEnabled] = useState(false);
	const [sepayAvailability, setSepayAvailability] = useState({ liveReady: false, testReady: false });
	const [shippingMethod, setShippingMethod] = useState<"STANDARD" | "EXPRESS">("STANDARD");
	const [address, setAddress] = useState(initialAddress);
	const [addresses, setAddresses] = useState<Address[]>([]);
	const [selectedAddressId, setSelectedAddressId] = useState("");
	const [addressLoadError, setAddressLoadError] = useState("");
	const [voucherInput, setVoucherInput] = useState("");
	const [appliedVoucher, setAppliedVoucher] = useState<{ code: string; subtotal: number; discountAmount: number } | null>(null);
	const [checkingVoucher, setCheckingVoucher] = useState(false);
	const [voucherMessage, setVoucherMessage] = useState("");
	const [coinBalance, setCoinBalance] = useState(0);
	const [coinWalletError, setCoinWalletError] = useState("");
	const [coinsToUse, setCoinsToUse] = useState(0);
	const [submitting, setSubmitting] = useState(false);
	const [error, setError] = useState("");
	const [needsLogin, setNeedsLogin] = useState(false);
	const [completedOrderId, setCompletedOrderId] = useState("");
	const [completedCoinDiscount, setCompletedCoinDiscount] = useState(0);
	const [sepayPayment, setSepayPayment] = useState<ReturnType<typeof getSePayPayment>>(null);
	const [sepayPaymentStatus, setSepayPaymentStatus] = useState<"PENDING" | "PAID" | "EXPIRED">("PENDING");
	const [sepayStatusError, setSepayStatusError] = useState("");
	const requestRef = useRef<{ fingerprint: string; key: string } | null>(null);

	useEffect(() => {
		void fetch("/api/account/coins", { cache: "no-store" }).then(async (response) => {
			if (response.status === 401) return;
			const result: unknown = await response.json().catch(() => null);
			if (!response.ok || !result || typeof result !== "object" ||
				!("balance" in result) || typeof result.balance !== "number" ||
				!Number.isSafeInteger(result.balance) || result.balance < 0) {
				throw new Error(getResponseMessage(result, "Không thể tải số dư xu BookNest."));
			}
			setCoinBalance(result.balance);
			setCoinWalletError("");
		}).catch((loadError: unknown) => {
			setCoinWalletError(loadError instanceof Error ? loadError.message : "Không thể tải số dư xu BookNest.");
		});
	}, []);
	useEffect(() => {
		void fetch("/api/account/addresses", { cache: "no-store" }).then(async (response) => {
			if (response.status === 401) return;
			const result = await response.json();
			if (!response.ok) throw new Error(getResponseMessage(result, "Không thể tải sổ địa chỉ."));
			if (!Array.isArray(result.data)) throw new Error("Dữ liệu sổ địa chỉ không hợp lệ.");
			setAddresses(result.data);
			const defaultAddress = result.data.find((item: Address) => item.isDefault);
			if (defaultAddress) setSelectedAddressId(defaultAddress.id);
		}).catch((loadError: unknown) => {
			setAddressLoadError(loadError instanceof Error ? loadError.message : "Không thể tải sổ địa chỉ.");
		});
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

	const rows = useMemo(() => items.map((item) => ({
		item,
		book: books.find((book) => book.id === item.bookId),
	})), [books, items]);
	const total = rows.reduce((sum, row) => sum + (row.book?.salePrice ?? 0) * row.item.quantity, 0);
	const voucherIsCurrent = appliedVoucher?.subtotal === total;
	const discountAmount = voucherIsCurrent ? appliedVoucher.discountAmount : 0;
	const maxRedeemableCoins = getMaxRedeemableCoins({ balance: coinBalance, productSubtotal: total, voucherDiscount: discountAmount });
	const coinsToUseNow = Math.min(coinsToUse, maxRedeemableCoins);
	const coinDiscount = getCoinDiscount(coinsToUseNow);
	const shippingFee = getShippingFee(shippingMethod);
	const invalidItems = rows.some(({ item, book }) =>
		!book || !book.salePrice || book.salePrice <= 0 || item.quantity > 10 || item.quantity > book.saleStock,
	);
	const inlineAddressValid =
		address.recipientName.trim().length >= 2 &&
		/^[+0-9][0-9\s().-]{7,18}$/.test(address.recipientPhone.trim()) &&
		address.addressDetail.trim().length >= 5 &&
		address.addressWard.trim().length >= 2 &&
		address.addressProvince.trim().length >= 2;
	const selectedAddress = addresses.find((item) => item.id === selectedAddressId);
	const addressValid = Boolean(selectedAddress) || inlineAddressValid;
	const fingerprint = JSON.stringify({
		items: items.map(({ bookId, quantity }) => ({ bookId, quantity })).sort((a, b) => a.bookId.localeCompare(b.bookId)),
		paymentMethod,
		shippingMethod,
		savedAddress: selectedAddress ?? null,
		voucherCode: voucherIsCurrent ? appliedVoucher.code : "",
		coinsToUse: coinsToUseNow,
		address: Object.fromEntries(Object.entries(address).map(([key, value]) => [key, value.trim()])),
	});

	const sepayOrderId = sepayPayment?.orderId;
	useEffect(() => {
		if (!sepayOrderId || sepayPaymentStatus !== "PENDING") return;
		let active = true;
		const poll = async () => {
			try {
				const response = await fetch(`/api/orders/${sepayOrderId}/sepay-checkout`, { cache: "no-store" });
				const result: unknown = await response.json().catch(() => null);
				if (!response.ok) throw new Error(getResponseMessage(result, "Không thể kiểm tra trạng thái thanh toán SePay."));
				if (!result || typeof result !== "object" || !("paymentStatus" in result) ||
					(result.paymentStatus !== "PENDING" && result.paymentStatus !== "PAID" && result.paymentStatus !== "EXPIRED")) {
					throw new Error("Trạng thái thanh toán SePay không hợp lệ.");
				}
				if (active) {
					setSepayPaymentStatus(result.paymentStatus);
					setSepayStatusError("");
				}
			} catch (pollError) {
				if (active) setSepayStatusError(pollError instanceof Error ? pollError.message : "Không thể kiểm tra trạng thái thanh toán SePay.");
			}
		};
		const interval = window.setInterval(() => void poll(), 5000);
		void poll();
		return () => {
			active = false;
			window.clearInterval(interval);
		};
	}, [sepayOrderId, sepayPaymentStatus]);

	const applyVoucher = async () => {
		const code = voucherInput.trim();
		if (!code || total <= 0) {
			setVoucherMessage("Nhập mã giảm giá và kiểm tra lại giỏ mua trước.");
			return;
		}
		setCheckingVoucher(true);
		setVoucherMessage("");
		try {
			const response = await fetch("/api/vouchers/validate", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ code, subtotal: total }),
			});
			const result = await response.json();
			if (response.status === 401) setNeedsLogin(true);
			if (!response.ok) throw new Error(getResponseMessage(result, "Không thể áp dụng mã giảm giá."));
			if (typeof result.discountAmount !== "number" || typeof result.code !== "string") {
				throw new Error("Phản hồi mã giảm giá không hợp lệ.");
			}
			setAppliedVoucher({ code: result.code, subtotal: total, discountAmount: result.discountAmount });
			setVoucherInput(result.code);
			setVoucherMessage(`Đã áp dụng ${result.code}.`);
		} catch (voucherError) {
			setAppliedVoucher(null);
			setVoucherMessage(voucherError instanceof Error ? voucherError.message : "Không thể áp dụng mã giảm giá.");
		} finally {
			setCheckingVoucher(false);
		}
	};

	const checkout = async () => {
		if (!items.length || invalidItems || !addressValid) {
			setError("Vui lòng kiểm tra sách, số lượng và đầy đủ thông tin người nhận trước khi đặt mua.");
			return;
		}
		setSubmitting(true);
		setError("");
		setNeedsLogin(false);
		try {
			if (!requestRef.current || requestRef.current.fingerprint !== fingerprint) {
				requestRef.current = { fingerprint, key: crypto.randomUUID() };
			}
			const response = await fetch("/api/orders", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"Idempotency-Key": requestRef.current.key,
				},
				body: JSON.stringify({
					items: items.map(({ bookId, quantity }) => ({ bookId, quantity })),
					paymentMethod,
					coinsToUse: coinsToUseNow,
					shippingMethod,
					...(voucherIsCurrent ? { voucherCode: appliedVoucher.code } : {}),
					...(selectedAddressId ? { addressId: selectedAddressId } : {
						address: Object.fromEntries(Object.entries(address).map(([key, value]) => [key, value.trim()])),
					}),
				}),
			});
			const payload: unknown = await response.json().catch(() => null);
			if (!response.ok) {
				if (response.status === 401) setNeedsLogin(true);
				throw new Error(getResponseMessage(payload, "Không thể tạo đơn mua. Vui lòng thử lại."));
			}
			const order = getOrderResponse(payload);
			if (!order?.id) throw new Error("Phản hồi tạo đơn không hợp lệ. Hãy xem lịch sử đơn hàng trước khi thử lại.");
			setCompletedCoinDiscount(order.coinDiscount);
			if (paymentMethod === "SEPAY" || paymentMethod === "SEPAY_TEST") {
				const paymentResponse = await fetch(`/api/orders/${order.id}/sepay-checkout`, { method: "POST" });
				const paymentPayload: unknown = await paymentResponse.json().catch(() => null);
				if (!paymentResponse.ok) throw new Error(getResponseMessage(paymentPayload, "Không thể tạo mã QR SePay. Đơn hàng vẫn có thể xem trong lịch sử giao dịch."));
				const payment = getSePayPayment(paymentPayload, order.id, paymentMethod);
				if (!payment) throw new Error("SePay không trả về mã QR hợp lệ. Hãy xem lịch sử giao dịch trước khi thử lại.");
				setSepayPayment(payment);
				setSepayPaymentStatus("PENDING");
				setSepayStatusError("");
			}
			clearCart();
			requestRef.current = null;
			setCompletedOrderId(order.id);
		} catch (requestError: unknown) {
			setError(requestError instanceof Error ? requestError.message : "Không thể tạo đơn mua. Vui lòng thử lại.");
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
						<Link href="/rental/cart">Giỏ thuê</Link>
						<Link href="/account/history">Lịch sử giao dịch</Link>
					</nav>
				</header>

				<section className={styles.card}>
					<span className={styles.eyebrow}>MUA SÁCH</span>
					<h1 className={styles.title}>Giỏ mua sách</h1>
					<p className={styles.intro}>Kiểm tra số lượng và giá hiện tại trước khi tạo đơn mua.</p>
					{addressLoadError && <div className={styles.feedback} role="alert">{addressLoadError} <Link href="/account/addresses">Mở sổ địa chỉ</Link></div>}
					{cartSync.status === "synced" && <div className={styles.notice}>Giỏ mua đã được đồng bộ với tài khoản.</div>}
					{cartSync.error && <div className={styles.error} role="alert">{cartSync.error} <button type="button" onClick={() => void cartSync.retry()}>Thử đồng bộ lại</button></div>}

					{catalogError ? (
						<div className={styles.feedback} role="alert">
							{catalogError}
							<br />
							<button className={styles.secondaryButton} type="button" onClick={retry}>Tải lại thông tin sách</button>
						</div>
					) : loading ? (
						<div className={styles.feedback} role="status">Đang kiểm tra sách và tồn kho...</div>
					) : completedOrderId || !items.length ? (
						completedOrderId ? (
							<div className={`${styles.notice} ${styles.noticeSuccess}`} role="status">
								{sepayPayment ? (
									<>
										<h2>{sepayPaymentStatus === "PAID" ? "Thanh toán thành công" : sepayPaymentStatus === "EXPIRED" ? "Mã thanh toán đã hết hạn" : sepayPayment.provider === "SEPAY_TEST" ? "QR SePay Test mode" : "Quét QR SePay để thanh toán"}</h2>
										<p>Đơn {completedOrderId} · Số tiền: <strong>{formatPrice(sepayPayment.amount)}</strong></p>
										{sepayPaymentStatus === "PENDING" && <QRCode value={sepayPayment.qrCode} size={240} />}
										{sepayPayment.bankAccount && <p>
											Tài khoản nhận: {sepayPayment.bankAccount} · BIN: {sepayPayment.bankBin}
											{sepayPayment.paymentCode && <> · Nội dung: <strong>{sepayPayment.paymentCode}</strong></>}
										</p>}
										<p role="status">
											{sepayPaymentStatus === "PAID"
												? "SePay đã xác nhận thanh toán. Đơn hàng đang được chuẩn bị giao."
												: sepayPaymentStatus === "EXPIRED"
													? "QR đã hết hạn; vui lòng mở lịch sử giao dịch để kiểm tra hoặc yêu cầu tạo lại thanh toán."
													: "Đang chờ webhook SePay xác nhận. Chỉ trạng thái đã xác nhận mới được tính là thanh toán thành công."}
										</p>
										{sepayPayment.provider === "SEPAY_TEST" && <p><strong>TEST MODE — không chuyển tiền thật.</strong></p>}
										{sepayStatusError && <p className={styles.error} role="alert">{sepayStatusError}</p>}
									</>
								) : paymentMethod === "CASH"
									? <>Đơn mua {completedOrderId} đã được tạo. Thanh toán tiền mặt khi nhận hàng; phí giao đã được tính. </>
									: <>Đơn mua {completedOrderId} đã được tạo với phí giao hàng cố định. Theo dõi và thanh toán tại </>
								}
								{completedCoinDiscount > 0 && <p>Đã dùng xu giảm {formatPrice(completedCoinDiscount)}.</p>}
								<Link href="/account/history">lịch sử giao dịch</Link>.
							</div>
						) : (
							<div className={styles.empty}>
								Giỏ mua đang trống.
								<div className={styles.actions}><Link className={styles.secondaryButton} href="/">Khám phá sách</Link></div>
							</div>
						)
					) : (
						<>
							<div className={styles.itemList}>
								{rows.map(({ item, book }) => (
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
											<p className={styles.itemPrice}>{book?.salePrice ? formatPrice(book.salePrice) : "Không có giá mua"}</p>
											<p>{book ? `Tồn kho bán: ${book.saleStock}` : "Hãy tải lại danh mục hoặc xóa khỏi giỏ."}</p>
										</div>
										<div className={styles.itemControls}>
											<div className={styles.quantity} aria-label={`Số lượng ${book?.title ?? "sách"}`}>
												<button
													type="button"
													aria-label="Giảm số lượng"
													disabled={item.quantity <= 1}
													onClick={() => setQuantity(item.bookId, item.quantity - 1, book?.saleStock ?? 0)}
												>−</button>
												<span>{item.quantity}</span>
												<button
													type="button"
													aria-label="Tăng số lượng"
													disabled={item.quantity >= 10 || item.quantity >= (book?.saleStock ?? 0)}
													onClick={() => setQuantity(item.bookId, item.quantity + 1, book?.saleStock ?? 0)}
												>+</button>
											</div>
											<button className={styles.removeButton} type="button" onClick={() => removeItem(item.bookId)}>Xóa</button>
										</div>
									</article>
								))}
							</div>

							<div className={styles.summary}>
								<span>Tạm tính ({items.reduce((sum, item) => sum + item.quantity, 0)} cuốn)</span>
								<strong>{formatPrice(total)}</strong>
							</div>
							<div className={styles.summary}>
								<span>Phí giao hàng {shippingMethod === "EXPRESS" ? "nhanh" : "tiêu chuẩn"}</span>
								<strong>{formatPrice(shippingFee)}</strong>
							</div>
							<div className={styles.checkoutFields}>
								<label className={styles.fieldLabel}>
									Mã giảm giá do nhân viên cấu hình
									<input maxLength={32} value={voucherInput} onChange={(event) => {
										setVoucherInput(event.target.value);
										setAppliedVoucher(null);
										setVoucherMessage("");
									}} />
								</label>
								<button className={styles.secondaryButton} type="button" disabled={checkingVoucher || !voucherInput.trim()} onClick={() => void applyVoucher()}>
									{checkingVoucher ? "Đang kiểm tra..." : "Áp dụng mã"}
								</button>
								{voucherMessage && <div className={voucherIsCurrent ? styles.notice : styles.feedback} role="status">{voucherMessage}</div>}
								{appliedVoucher && !voucherIsCurrent && <div className={styles.feedback}>Giỏ hàng đã thay đổi. Hãy áp dụng lại mã để tính giảm giá theo tạm tính mới.</div>}
							</div>
							{discountAmount > 0 && <>
								<div className={styles.summary}><span>Giảm giá</span><strong>−{formatPrice(discountAmount)}</strong></div>
							</>}
							<div className={styles.checkoutFields}>
								<label className={styles.fieldLabel}>
									Dùng BookNest Xu (tối đa {maxRedeemableCoins.toLocaleString("vi-VN")} xu)
									<input
										type="number"
										min={0}
										max={maxRedeemableCoins}
										step={1}
										value={coinsToUseNow}
										onChange={(event) => {
											const value = Number(event.target.value);
											setCoinsToUse(Number.isSafeInteger(value) ? Math.min(Math.max(value, 0), maxRedeemableCoins) : 0);
										}}
										disabled={maxRedeemableCoins === 0}
									/>
								</label>
								{coinBalance > 0 && <p>{coinBalance.toLocaleString("vi-VN")} xu trong ví · 100 xu = 1.000đ.</p>}
								{coinWalletError && <p className={styles.feedback} role="status">{coinWalletError} Bạn vẫn có thể đặt hàng mà không dùng xu.</p>}
								{coinDiscount > 0 && <div className={styles.summary}><span>Giảm từ xu</span><strong>−{formatPrice(coinDiscount)}</strong></div>}
								{coinsToUseNow > 0 && <p>Voucher và xu kết hợp giảm tối đa 30% giá sách; phí giao hàng không áp dụng giảm xu.</p>}
								<Link href="/account/coins">Xem ví và lịch sử BookNest Xu</Link>
							</div>
							<div className={styles.summary}><span>Tổng cần thanh toán</span><strong>{formatPrice(total - discountAmount - coinDiscount + shippingFee)}</strong></div>

							<div className={styles.checkoutFields}>
								<label className={styles.fieldLabel}>
									Hình thức giao hàng
									<select value={shippingMethod} onChange={(event) => setShippingMethod(event.target.value === "EXPRESS" ? "EXPRESS" : "STANDARD")}>
										<option value="STANDARD">Tiêu chuẩn</option>
										<option value="EXPRESS">Nhanh</option>
									</select>
								</label>
								<label className={styles.fieldLabel}>
									Phương thức thanh toán
									<select
										value={paymentMethod}
										onChange={(event) => setPaymentMethod(
											event.target.value === "PAYOS" || event.target.value === "PAYOS_SANDBOX" ||
												event.target.value === "SEPAY" || event.target.value === "SEPAY_TEST" ||
												event.target.value === "CASH" ? event.target.value : "SIMULATED",
										)}
									>
										<option value="SIMULATED">Thanh toán mô phỏng (không thu tiền thật)</option>
										<option value="PAYOS">PayOS</option>
										{payosSandboxEnabled && <option value="PAYOS_SANDBOX">PayOS sandbox (chỉ mô phỏng, không chuyển tiền)</option>}
										{sepayAvailability.liveReady && <option value="SEPAY">SePay · chuyển khoản QR thật</option>}
										{sepayAvailability.testReady && <option value="SEPAY_TEST">SePay Test mode · không chuyển tiền thật</option>}
										<option value="CASH">Tiền mặt khi nhận hàng</option>
									</select>
								</label>
								{addresses.length > 0 && (
									<label className={styles.fieldLabel}>
										Địa chỉ nhận hàng
										<select value={selectedAddressId} onChange={(event) => setSelectedAddressId(event.target.value)}>
											<option value="">Nhập địa chỉ mới</option>
											{addresses.map((saved) => (
												<option key={saved.id} value={saved.id}>
													{saved.label} · {saved.recipientName} · {[saved.addressDetail, saved.addressWard, saved.addressDistrict, saved.addressProvince].filter(Boolean).join(", ")}
												</option>
											))}
										</select>
									</label>
								)}
								{selectedAddress ? (
									<div className={styles.notice}>
										{`${selectedAddress.recipientName} · ${selectedAddress.recipientPhone} · ${[selectedAddress.addressDetail, selectedAddress.addressWard, selectedAddress.addressDistrict, selectedAddress.addressProvince].filter(Boolean).join(", ")}`}
									</div>
								) : <div className={styles.addressFields}>
									<label className={styles.fieldLabel}>
										Tên người nhận
										<input
											autoComplete="name"
											maxLength={120}
											value={address.recipientName}
											onChange={(event) => setAddress((current) => ({ ...current, recipientName: event.target.value }))}
										/>
									</label>
									<label className={styles.fieldLabel}>
										Số điện thoại
										<input
											autoComplete="tel"
											inputMode="tel"
											maxLength={20}
											value={address.recipientPhone}
											onChange={(event) => setAddress((current) => ({ ...current, recipientPhone: event.target.value }))}
										/>
									</label>
									<label className={styles.fieldLabel}>
										Địa chỉ chi tiết
										<input
											autoComplete="street-address"
											maxLength={300}
											value={address.addressDetail}
											onChange={(event) => setAddress((current) => ({ ...current, addressDetail: event.target.value }))}
										/>
									</label>
									<label className={styles.fieldLabel}>
										Phường/xã
										<input
											autoComplete="address-level3"
											maxLength={100}
											value={address.addressWard}
											onChange={(event) => setAddress((current) => ({ ...current, addressWard: event.target.value }))}
										/>
									</label>
									<label className={styles.fieldLabel}>
										Quận/huyện (không bắt buộc)
										<input
											autoComplete="address-level2"
											maxLength={100}
											value={address.addressDistrict}
											onChange={(event) => setAddress((current) => ({ ...current, addressDistrict: event.target.value }))}
										/>
									</label>
									<label className={styles.fieldLabel}>
										Tỉnh/thành
										<input
											autoComplete="address-level1"
											maxLength={100}
											value={address.addressProvince}
											onChange={(event) => setAddress((current) => ({ ...current, addressProvince: event.target.value }))}
										/>
									</label>
									<label className={styles.fieldLabel}>
										Ghi chú giao hàng (không bắt buộc)
										<input
											maxLength={500}
											value={address.deliveryNote}
											onChange={(event) => setAddress((current) => ({ ...current, deliveryNote: event.target.value }))}
										/>
									</label>
								</div>}
								{selectedAddressId && <Link href="/account/addresses">Quản lý sổ địa chỉ</Link>}
								<div className={styles.notice}>
									Phí giao hàng tiêu chuẩn {formatPrice(getShippingFee("STANDARD"))}; giao nhanh {formatPrice(getShippingFee("EXPRESS"))}. Phí được cộng vào đơn ngay khi đặt. Tiền mặt thu khi giao; trạng thái vận chuyển do nhân viên cập nhật thủ công.
								</div>
							</div>

							{error && <div className={styles.error} role="alert">{error}</div>}
							{needsLogin && <div className={styles.notice}>Giỏ hàng đã được lưu trên thiết bị này. <Link href="/login">Đăng nhập</Link> rồi quay lại để đặt mua.</div>}

							<div className={styles.actions}>
								<button className={styles.primaryButton} type="button" disabled={submitting || invalidItems || !addressValid || ["syncing", "error", "conflict"].includes(cartSync.status)} onClick={() => void checkout()}>
									{submitting ? "Đang tạo đơn..." : paymentMethod === "SEPAY" ? "Tạo đơn & quét QR SePay" : paymentMethod === "SEPAY_TEST" ? "Tạo đơn & tạo QR SePay Test" : "Tạo đơn mua"}
								</button>
								<Link className={styles.secondaryButton} href="/">Tiếp tục khám phá</Link>
							</div>
						</>
					)}
				</section>
			</div>
		</main>
	);
}
