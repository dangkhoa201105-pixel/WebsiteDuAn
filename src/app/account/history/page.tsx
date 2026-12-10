/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useCallback, useEffect, useState } from "react";
import { FileTextOutlined } from "@ant-design/icons";
import { Button, Card, Modal, QRCode, Space, Table, Tabs, Tag, Timeline, message } from "antd";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { OFFLINE_REFUND_PERCENT } from "@/lib/rental-pricing";
import styles from "./history.module.css";

type Loan = {
	id: string;
	startDate: string;
	dueDate: string;
	days: number;
	status: "PENDING" | "ACTIVE" | "RETURNED" | "CANCELLED" | "EXPIRED";
	rentalMode: "ONLINE" | "OFFLINE";
	total: number;
	amountPaid: number;
	refundableDeposit: number;
	refundedAmount: number;
	refundStatus: "NONE" | "PENDING" | "CONFIRMED" | "SIMULATED" | "FAILED";
	paidAt: string | null;
	refundedAt: string | null;
	refundRecordedAt: string | null;
	depositForfeitedAt: string | null;
	extendedCount: number;
	book: { id: string; title: string };
	loanRequest: { id: string; paymentMethod: "CASH" | "SIMULATED" | "PAYOS" | "PAYOS_SANDBOX" | "SEPAY" | "SEPAY_TEST"; paymentStatus: "PENDING" | "PAID" | "EXPIRED" } | null;
	fine: { amount: number; paidAt: string | null } | null;
};
type Order = {
	id: string;
	createdAt: string;
	status: "CONFIRMED" | "CANCELLED" | "EXPIRED";
	deliveryStatus: "NOT_TRACKED" | "AWAITING_QUOTE" | "AWAITING_PAYMENT" | "PREPARING" | "SHIPPED" | "DELIVERED" | "CANCELLED" | "EXPIRED";
	paymentMethod: "CASH" | "SIMULATED" | "PAYOS" | "PAYOS_SANDBOX" | "SEPAY" | "SEPAY_TEST";
	paymentStatus: "PENDING" | "PAID";
	paymentExpiresAt: string | null;
	subtotal: number;
	shippingFee: number | null;
	total: number;
	recipientName: string | null;
	recipientPhone: string | null;
	addressDetail: string | null;
	addressWard: string | null;
	addressDistrict: string | null;
	addressProvince: string | null;
	deliveryNote: string | null;
	shippingMethod: "STANDARD" | "EXPRESS" | null;
	discountAmount: number;
	coinsSpent: number;
	coinDiscount: number;
	voucherCode: string | null;
	shipment: { carrier: string | null; serviceName: string | null; trackingNumber: string | null; trackingUrl: string | null; shippedAt: string | null; deliveredAt: string | null } | null;
	statusHistory: Array<{ orderStatus: Order["status"]; deliveryStatus: Order["deliveryStatus"]; paymentStatus: Order["paymentStatus"]; note: string | null; createdAt: string }>;
	paymentOrderCode: number | null;
	sepayPaymentCode: string | null;
	items: Array<{ title: string; quantity: number; subtotal: number }>;
};
type Fine = { id: string; amount: number; reason: string; paidAt: string | null; rental: { book: { title: string } } };
type HistoryTab = "orders" | "loans" | "fines";
const currency = (value: number) => new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(value);
const date = (value: string) => new Date(value).toLocaleDateString("vi-VN");
const depositAmount = (loan: Loan) => Math.round(loan.refundableDeposit * OFFLINE_REFUND_PERCENT / 100);
const deliveryLabel: Record<Order["deliveryStatus"], string> = {
	NOT_TRACKED: "Đơn cũ · không theo dõi giao",
	AWAITING_QUOTE: "Chờ báo phí giao",
	AWAITING_PAYMENT: "Chờ thanh toán",
	PREPARING: "Đang chuẩn bị",
	SHIPPED: "Đang giao",
	DELIVERED: "Đã giao",
	CANCELLED: "Đã hủy",
	EXPIRED: "Hết hạn",
};
const historyStatusLabel = (item: Order["statusHistory"][number]) =>
	`${item.deliveryStatus === "NOT_TRACKED" ? item.orderStatus : deliveryLabel[item.deliveryStatus]} · ${item.paymentStatus === "PAID" ? "đã thanh toán" : "chờ thanh toán"}`;
type PayosPayment = {
	type: "ORDER" | "RENTAL";
	provider: "PAYOS" | "PAYOS_SANDBOX" | "SEPAY" | "SEPAY_TEST";
	referenceId: string;
	qrCode: string;
	checkoutUrl: string;
	amount: number;
	expiresAt: string | null;
	sandbox: boolean;
	paymentCode?: string;
	bankBin?: string;
	bankAccount?: string;
};

export default function AccountHistoryPage() {
	const router = useRouter();
	const [loans, setLoans] = useState<Loan[]>([]);
	const [orders, setOrders] = useState<Order[]>([]);
	const [fines, setFines] = useState<Fine[]>([]);
	const [loading, setLoading] = useState(true);
	const [checkingOrderId, setCheckingOrderId] = useState<string | null>(null);
	const [payosPayment, setPayosPayment] = useState<PayosPayment | null>(null);
	const [activeTab, setActiveTab] = useState<HistoryTab>("orders");
	const [statusFilter, setStatusFilter] = useState("ALL");
	const [searchFilter, setSearchFilter] = useState("");
	const [fromDate, setFromDate] = useState("");
	const [toDate, setToDate] = useState("");
	const [messageApi, contextHolder] = message.useMessage();

	const load = useCallback(async () => {
		try {
			const responses = await Promise.all([
				fetch("/api/loans?limit=50"),
				fetch("/api/orders/my?limit=50"),
				fetch("/api/fines/my?limit=50"),
			]);
			if (responses.some((response) => response.status === 401)) {
				router.push("/login?next=%2Faccount%2Fhistory");
				return;
			}
			const bodies = await Promise.all(responses.map((response) => response.json()));
			const failed = responses.findIndex((response) => !response.ok);
			if (failed >= 0) throw new Error(bodies[failed].message ?? "Không thể tải lịch sử giao dịch");
			setLoans(bodies[0].data);
			setOrders(bodies[1].data);
			setFines(bodies[2].data);
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể tải lịch sử giao dịch");
		} finally {
			setLoading(false);
		}
	}, [messageApi, router]);
	useEffect(() => { void load(); }, [load]);
	const payosPaymentId = payosPayment?.referenceId;
	useEffect(() => {
		if (!payosPaymentId) return;
		const interval = window.setInterval(() => void load(), 5000);
		return () => window.clearInterval(interval);
	}, [load, payosPaymentId]);

	const act = async (url: string, body?: object, method?: "POST" | "PATCH") => {
		try {
			const response = await fetch(url, {
				method: method ?? (body ? "POST" : "PATCH"),
				...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
			});
			const result = await response.json();
			if (!response.ok) {
				messageApi.error(result.message ?? "Không thể cập nhật giao dịch");
				return;
			}
			messageApi.success("Đã cập nhật giao dịch");
			await load();
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể cập nhật giao dịch");
		}
	};

	const startPayosCheckout = async (orderId: string) => {
		setCheckingOrderId(orderId);
		try {
			const order = orders.find((item) => item.id === orderId);
			const sandbox = order?.paymentMethod === "PAYOS_SANDBOX";
			const sePay = order?.paymentMethod === "SEPAY" || order?.paymentMethod === "SEPAY_TEST";
			const response = await fetch(`/api/orders/${orderId}/${sePay ? "sepay-checkout" : sandbox ? "sandbox-checkout" : "checkout"}`, { method: "POST" });
			const result: unknown = await response.json();
			const responseMessage = result && typeof result === "object" && "message" in result && typeof result.message === "string"
				? result.message
				: "Không thể tạo link thanh toán";
			if (!response.ok) throw new Error(responseMessage);
			if (!result || typeof result !== "object" ||
				!("qrCode" in result) || typeof result.qrCode !== "string" ||
				!("amount" in result) || typeof result.amount !== "number" ||
				!("expiresAt" in result) || (typeof result.expiresAt !== "string" && !(result.expiresAt instanceof Date) && result.expiresAt !== null)) {
				throw new Error("Cổng thanh toán chưa trả về thông tin mã QR hợp lệ");
			}
			const provider = order?.paymentMethod === "SEPAY" || order?.paymentMethod === "SEPAY_TEST"
				? order.paymentMethod
				: sandbox ? "PAYOS_SANDBOX" : "PAYOS";
			setPayosPayment({
				type: "ORDER",
				provider,
				referenceId: orderId,
				qrCode: result.qrCode,
				checkoutUrl: "checkoutUrl" in result && typeof result.checkoutUrl === "string" ? result.checkoutUrl : "",
				amount: result.amount,
				expiresAt: result.expiresAt instanceof Date ? result.expiresAt.toISOString() : result.expiresAt,
				sandbox,
				...(sePay && "paymentCode" in result && typeof result.paymentCode === "string" ? { paymentCode: result.paymentCode } : {}),
				...(sePay && "bankBin" in result && typeof result.bankBin === "string" ? { bankBin: result.bankBin } : {}),
				...(sePay && "bankAccount" in result && typeof result.bankAccount === "string" ? { bankAccount: result.bankAccount } : {}),
			});
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể tạo link thanh toán");
		} finally {
			setCheckingOrderId(null);
		}
	};

	const startPayosRentalCheckout = async (loanRequestId: string) => {
		setCheckingOrderId(loanRequestId);
		try {
			const loan = loans.find((item) => item.loanRequest?.id === loanRequestId);
			const sandbox = loan?.loanRequest?.paymentMethod === "PAYOS_SANDBOX";
			const sePay = loan?.loanRequest?.paymentMethod === "SEPAY" || loan?.loanRequest?.paymentMethod === "SEPAY_TEST";
			const response = await fetch(`/api/loans/${loanRequestId}/${sePay ? "sepay-checkout" : sandbox ? "sandbox-checkout" : "checkout"}`, { method: "POST" });
			const result: unknown = await response.json();
			const responseMessage = result && typeof result === "object" && "message" in result && typeof result.message === "string"
				? result.message
				: "Không thể tạo mã QR thuê sách";
			if (!response.ok) throw new Error(responseMessage);
			if (!result || typeof result !== "object" ||
				!("qrCode" in result) || typeof result.qrCode !== "string" ||
				!("amount" in result) || typeof result.amount !== "number" ||
				!("expiresAt" in result) || (typeof result.expiresAt !== "string" && !(result.expiresAt instanceof Date) && result.expiresAt !== null)) {
				throw new Error("Cổng thanh toán chưa trả về thông tin mã QR hợp lệ");
			}
			const provider = loan?.loanRequest?.paymentMethod === "SEPAY" || loan?.loanRequest?.paymentMethod === "SEPAY_TEST"
				? loan.loanRequest.paymentMethod
				: sandbox ? "PAYOS_SANDBOX" : "PAYOS";
			setPayosPayment({
				type: "RENTAL",
				provider,
				referenceId: loanRequestId,
				qrCode: result.qrCode,
				checkoutUrl: "checkoutUrl" in result && typeof result.checkoutUrl === "string" ? result.checkoutUrl : "",
				amount: result.amount,
				expiresAt: result.expiresAt instanceof Date ? result.expiresAt.toISOString() : result.expiresAt,
				sandbox,
				...(sePay && "paymentCode" in result && typeof result.paymentCode === "string" ? { paymentCode: result.paymentCode } : {}),
				...(sePay && "bankBin" in result && typeof result.bankBin === "string" ? { bankBin: result.bankBin } : {}),
				...(sePay && "bankAccount" in result && typeof result.bankAccount === "string" ? { bankAccount: result.bankAccount } : {}),
			});
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể tạo mã QR thuê sách");
		} finally {
			setCheckingOrderId(null);
		}
	};

	const renderOrderActions = (order: Order) => {
		if (order.status !== "CONFIRMED" || order.paymentStatus !== "PENDING") return "—";
		const canCancel =
			order.deliveryStatus === "AWAITING_QUOTE" ||
			(order.deliveryStatus === "AWAITING_PAYMENT" &&
				(order.paymentMethod === "PAYOS" ? order.paymentOrderCode === null :
					order.paymentMethod === "SEPAY" || order.paymentMethod === "SEPAY_TEST" ? order.sepayPaymentCode === null :
						order.paymentMethod !== "PAYOS_SANDBOX")) ||
			(order.deliveryStatus === "NOT_TRACKED" && order.paymentMethod === "CASH");
		const cancelButton = canCancel
			? <Button size="small" danger onClick={() => void act(`/api/orders/${order.id}`)}>Hủy đơn</Button>
			: null;

		if (order.paymentMethod === "PAYOS" && (order.deliveryStatus === "AWAITING_PAYMENT" || order.deliveryStatus === "NOT_TRACKED")) {
			return <Space>
				<Button size="small" type="primary" loading={checkingOrderId === order.id} onClick={() => void startPayosCheckout(order.id)}>Thanh toán PayOS</Button>
				{cancelButton}
			</Space>;
		}
		if (order.paymentMethod === "PAYOS_SANDBOX" && order.deliveryStatus === "AWAITING_PAYMENT") {
			return <Button size="small" type="primary" loading={checkingOrderId === order.id} onClick={() => void startPayosCheckout(order.id)}>Mở QR sandbox</Button>;
		}
		if ((order.paymentMethod === "SEPAY" || order.paymentMethod === "SEPAY_TEST") && order.deliveryStatus === "AWAITING_PAYMENT") {
			return <Space>
				<Button size="small" type="primary" loading={checkingOrderId === order.id} onClick={() => void startPayosCheckout(order.id)}>
					{order.paymentMethod === "SEPAY_TEST" ? "Mở QR SePay test" : "Thanh toán SePay"}
				</Button>
				{cancelButton}
			</Space>;
		}
		if (order.paymentMethod === "SIMULATED" && order.deliveryStatus === "AWAITING_PAYMENT") {
			return <Space>
				<Button size="small" type="primary" onClick={() => void act(`/api/orders/${order.id}/pay-simulated`, {}, "POST")}>Thanh toán mô phỏng</Button>
				{cancelButton}
			</Space>;
		}
		return cancelButton ?? "—";
	};

	const query = searchFilter.trim().toLocaleLowerCase("vi-VN");
	const dateMatches = (value: string | null) => {
		if (!fromDate && !toDate) return true;
		if (!value) return false;
		const day = value.slice(0, 10);
		return (!fromDate || day >= fromDate) && (!toDate || day <= toDate);
	};
	const visibleOrders = orders.filter((order) => {
		const text = `${order.id} ${order.recipientName ?? ""} ${order.items.map((item) => item.title).join(" ")}`.toLocaleLowerCase("vi-VN");
		return (statusFilter === "ALL" || order.deliveryStatus === statusFilter) && (!query || text.includes(query)) && dateMatches(order.createdAt);
	});
	const visibleLoans = loans.filter((loan) => {
		const text = `${loan.book.title} ${loan.rentalMode}`.toLocaleLowerCase("vi-VN");
		return (statusFilter === "ALL" || loan.status === statusFilter) && (!query || text.includes(query)) && dateMatches(loan.startDate);
	});
	const visibleFines = fines.filter((fine) => {
		const text = `${fine.rental.book.title} ${fine.reason}`.toLocaleLowerCase("vi-VN");
		const fineStatus = fine.paidAt ? "PAID" : "UNPAID";
		return (statusFilter === "ALL" || fineStatus === statusFilter) && (!query || text.includes(query)) && dateMatches(fine.paidAt);
	});
	const statusOptions = activeTab === "orders"
		? [["ALL", "Tất cả trạng thái"], ["AWAITING_QUOTE", "Chờ báo phí"], ["AWAITING_PAYMENT", "Chờ thanh toán"], ["PREPARING", "Đang chuẩn bị"], ["SHIPPED", "Đang giao"], ["DELIVERED", "Đã giao"], ["CANCELLED", "Đã hủy"], ["EXPIRED", "Hết hạn"]]
		: activeTab === "loans"
			? [["ALL", "Tất cả trạng thái"], ["PENDING", "Chờ bàn giao"], ["ACTIVE", "Đang mượn"], ["RETURNED", "Đã trả"], ["CANCELLED", "Đã hủy"], ["EXPIRED", "Hết hạn"]]
			: [["ALL", "Tất cả trạng thái"], ["UNPAID", "Chưa thanh toán"], ["PAID", "Đã thanh toán"]];

	return <main className={styles.page}>
		{contextHolder}
		<Modal
			title={`Thanh toán ${payosPayment?.type === "RENTAL" ? "thuê sách" : "đơn hàng"} bằng ${payosPayment?.provider === "SEPAY" ? "SePay" : payosPayment?.provider === "SEPAY_TEST" ? "SePay test" : payosPayment?.sandbox ? "PayOS sandbox" : "PayOS"}`}
			open={Boolean(payosPayment)}
			onCancel={() => setPayosPayment(null)}
			footer={<Button onClick={() => setPayosPayment(null)}>Đóng</Button>}
			centered
			width="min(520px, calc(100vw - 32px))"
		>
			{payosPayment && <>
				{payosPayment.sandbox && <p><strong>PAYOS SANDBOX — QR này chỉ dùng để thử nghiệm, không phải mã chuyển khoản ngân hàng và không chuyển tiền thật.</strong></p>}
				{payosPayment.provider === "SEPAY_TEST" && <p><strong>SEPAY TEST MODE — giao dịch chỉ giả lập trong tài khoản thử nghiệm SePay, không chuyển tiền thật.</strong></p>}
				<p>{payosPayment.sandbox
					? <>Đây là QR dữ liệu thử nghiệm, không dùng ứng dụng ngân hàng. Số tiền mô phỏng: <strong>{currency(payosPayment.amount)}</strong>.</>
					: payosPayment.provider === "SEPAY_TEST"
						? <>Dùng SePay Test mode để mô phỏng tiền vào <strong>{currency(payosPayment.amount)}</strong>.</>
						: <>Quét mã bằng ứng dụng ngân hàng để thanh toán <strong>{currency(payosPayment.amount)}</strong>.</>}</p>
				<div style={{ display: "flex", justifyContent: "center" }}>
					<QRCode value={payosPayment.qrCode} size={240} />
				</div>
				{payosPayment.provider.startsWith("SEPAY") && <p>
					Ngân hàng BIN: {payosPayment.bankBin} · Tài khoản nhận: {payosPayment.bankAccount}
					{payosPayment.paymentCode && <><br />Nội dung chuyển khoản: <strong>{payosPayment.paymentCode}</strong></>}
				</p>}
				<p role="status">
					{(payosPayment.type === "ORDER"
						? orders.find((order) => order.id === payosPayment.referenceId)?.paymentStatus === "PAID"
						: loans.some((loan) => loan.loanRequest?.id === payosPayment.referenceId && loan.loanRequest.paymentStatus === "PAID"))
						? payosPayment.type === "RENTAL"
							? "Đã nhận thanh toán. Quyền đọc và thời hạn thuê đã được kích hoạt."
							: "Đã nhận thanh toán. Đơn hàng đang được chuẩn bị."
						: payosPayment.provider.startsWith("SEPAY") ? "Đang chờ webhook SePay xác nhận giao dịch..." : "Đang chờ PayOS xác nhận giao dịch..."}
				</p>
				{payosPayment.expiresAt && <p>Mã QR hết hạn: {new Date(payosPayment.expiresAt).toLocaleString("vi-VN")}</p>}
				{payosPayment.checkoutUrl && <a href={payosPayment.checkoutUrl} target="_blank" rel="noreferrer">Mở trang thanh toán PayOS</a>}
				{payosPayment.sandbox && (
					<Button
						type="primary"
						block
						onClick={() => {
							const endpoint = payosPayment.type === "ORDER"
								? `/api/orders/${payosPayment.referenceId}/sandbox-payment`
								: `/api/loans/${payosPayment.referenceId}/sandbox-payment`;
							void fetch(endpoint, { method: "POST" }).then(async (response) => {
								const result: unknown = await response.json().catch(() => null);
								const responseMessage = result && typeof result === "object" && "message" in result && typeof result.message === "string"
									? result.message
									: "Không thể mô phỏng thanh toán.";
								if (!response.ok) throw new Error(responseMessage);
								messageApi.success("Đã mô phỏng thanh toán sandbox; không có tiền thật được chuyển.");
								await load();
							}).catch((error: unknown) => messageApi.error(error instanceof Error ? error.message : "Không thể mô phỏng thanh toán."));
						}}
					>
						Mô phỏng thanh toán thành công (không chuyển tiền)
					</Button>
				)}
			</>}
		</Modal>
		<div className={styles.breadcrumb}><Link href="/account">Tài khoản</Link><span>›</span><span>Lịch sử giao dịch</span></div>
		<header className={styles.pageHeader}>
			<div className={styles.pageIcon}><FileTextOutlined /></div>
			<div><p className={styles.eyebrow}>HOẠT ĐỘNG TÀI KHOẢN</p><h1>Lịch sử giao dịch</h1><p>Theo dõi phiếu mượn, đơn mua và các khoản phí của bạn.</p></div>
		</header>
		<div className={styles.historyPanel}>
			<div className={styles.filters}>
				<label><span>Trạng thái</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>{statusOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
				<label><span>Từ ngày</span><input aria-label="Từ ngày" type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></label>
				<label><span>Đến ngày</span><input aria-label="Đến ngày" type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} /></label>
				<label className={styles.searchFilter}><span>Tìm giao dịch</span><input aria-label="Tìm mã đơn hoặc sách" type="search" placeholder="Mã đơn, tên sách..." value={searchFilter} onChange={(event) => setSearchFilter(event.target.value)} /></label>
			</div>
			<Tabs className={styles.tabs} activeKey={activeTab} onChange={(key) => {
				if (key === "orders" || key === "loans" || key === "fines") {
					setActiveTab(key);
					setStatusFilter("ALL");
				}
			}} items={[
				{ key: "loans", label: `Phiếu mượn (${loans.length})`, children: <Table rowKey="id" loading={loading} dataSource={visibleLoans} columns={[
					{ title: "Sách", dataIndex: ["book", "title"] },
					{ title: "Hình thức", render: (_: unknown, loan: Loan) => <Tag color={loan.rentalMode === "ONLINE" ? "green" : "blue"}>{loan.rentalMode === "ONLINE" ? "Online" : "Offline"}</Tag> },
					{ title: "Thời hạn", dataIndex: "days", render: (days: number) => `${days} ngày` },
					{ title: "Ngày mượn", dataIndex: "startDate", render: (_: string, loan: Loan) => loan.status === "PENDING" ? loan.rentalMode === "ONLINE" && loan.loanRequest && ["PAYOS", "PAYOS_SANDBOX", "SEPAY", "SEPAY_TEST"].includes(loan.loanRequest.paymentMethod) ? "Chờ thanh toán" : "Chưa bàn giao" : date(loan.startDate) },
					{ title: "Hạn trả", dataIndex: "dueDate", render: (_: string, loan: Loan) => loan.status === "PENDING" ? loan.rentalMode === "ONLINE" && loan.loanRequest && ["PAYOS", "PAYOS_SANDBOX", "SEPAY", "SEPAY_TEST"].includes(loan.loanRequest.paymentMethod) ? "Bắt đầu tính sau khi thanh toán" : "Bắt đầu tính sau khi bàn giao" : date(loan.dueDate) },
					{ title: "Trạng thái", dataIndex: "status", render: (value: Loan["status"]) => <Tag color={value === "ACTIVE" ? "blue" : value === "PENDING" ? "orange" : value === "EXPIRED" ? "red" : "default"}>{value === "PENDING" ? "Chờ bàn giao" : value === "EXPIRED" ? "Hết hạn" : value}</Tag> },
					{ title: "Tiền thuê / cọc", render: (_: unknown, loan: Loan) => <span>
						Phí thuê: {currency(loan.total)}<br />
						Cọc: {currency(depositAmount(loan))}<br />
						{loan.loanRequest?.paymentMethod === "PAYOS" || loan.loanRequest?.paymentMethod === "SEPAY" || loan.loanRequest?.paymentMethod === "SEPAY_TEST" ? "Đã thanh toán trực tuyến" : "Đã thu mô phỏng"}: {currency(loan.amountPaid)}<br />
						{loan.refundableDeposit > 0 && `Hoàn cọc: ${currency(loan.refundedAmount)}${loan.depositForfeitedAt ? " · Mất cọc" : loan.refundStatus === "SIMULATED" ? ` · Đã ghi nhận mô phỏng${loan.refundRecordedAt ? ` ngày ${date(loan.refundRecordedAt)}` : ""}` : loan.refundStatus === "CONFIRMED" ? " · Đã xác nhận" : loan.refundStatus === "PENDING" ? " · Chờ xác nhận" : loan.refundStatus === "FAILED" ? " · Hoàn thất bại" : loan.status === "PENDING" ? " · Chưa thu" : " · Chờ trả sách"}`}
					</span> },
					{ title: "Thao tác", render: (_: unknown, loan: Loan) => loan.rentalMode === "ONLINE" && loan.status === "PENDING" && loan.loanRequest && ["PAYOS", "PAYOS_SANDBOX", "SEPAY", "SEPAY_TEST"].includes(loan.loanRequest.paymentMethod) && loan.loanRequest.paymentStatus === "PENDING"
						? <Button size="small" type="primary" loading={checkingOrderId === loan.loanRequest.id} onClick={() => loan.loanRequest && void startPayosRentalCheckout(loan.loanRequest.id)}>{loan.loanRequest.paymentMethod.startsWith("SEPAY") ? "Thanh toán SePay" : "Thanh toán PayOS"}</Button>
						: loan.rentalMode === "OFFLINE" && loan.status === "PENDING"
						? <Button size="small" danger onClick={() => void act(`/api/loans/${loan.id}/cancel`, {}, "POST")}>Hủy trước bàn giao</Button>
						: loan.rentalMode === "ONLINE" && loan.status === "ACTIVE"
						? <Button size="small" type="primary" href={`/books/${loan.book.id}/read`}>Đọc online</Button>
						: loan.rentalMode === "OFFLINE" && loan.status === "ACTIVE"
							? "Mang sách đến quầy để nhân viên ghi nhận trả"
							: "—" },
				]} /> },
				{ key: "orders", label: `Đơn mua (${orders.length})`, children: <Table rowKey="id" loading={loading} dataSource={visibleOrders} scroll={{ x: 1500 }} columns={[
					{ title: "Mã đơn", dataIndex: "id" },
					{ title: "Ngày đặt", dataIndex: "createdAt", render: date },
					{ title: "Sách", dataIndex: "items", render: (items: Order["items"]) => items.map((item) => `${item.title} × ${item.quantity}`).join(", ") },
					{ title: "Địa chỉ", render: (_: unknown, order: Order) => order.recipientName
						? <>{order.recipientName} · {order.recipientPhone}<br />{[order.addressDetail, order.addressWard, order.addressDistrict, order.addressProvince].filter(Boolean).join(", ")}{order.deliveryNote && <><br />Ghi chú: {order.deliveryNote}</>}</>
						: "Đơn cũ · không có địa chỉ giao" },
					{ title: "Giảm giá", render: (_: unknown, order: Order) => order.discountAmount > 0 ? `${currency(order.discountAmount)}${order.voucherCode ? ` · ${order.voucherCode}` : ""}` : "—" },
					{ title: "BookNest Xu", render: (_: unknown, order: Order) => order.coinsSpent > 0 ? `${order.coinsSpent.toLocaleString("vi-VN")} xu · giảm ${currency(order.coinDiscount)}` : "—" },
					{ title: "Phí giao", render: (_: unknown, order: Order) => order.shippingFee === null
						? order.deliveryStatus === "AWAITING_QUOTE" ? `Chờ nhân viên báo · ${order.shippingMethod === "EXPRESS" ? "Nhanh" : "Tiêu chuẩn"}` : "—"
						: <>{currency(order.shippingFee)} · {order.shippingMethod === "EXPRESS" ? "Nhanh" : order.shippingMethod === "STANDARD" ? "Tiêu chuẩn" : "—"}</> },
					{ title: "Thanh toán / giao hàng", render: (_: unknown, order: Order) => <>
						<Tag color={order.paymentStatus === "PAID" ? "green" : "orange"}>{order.paymentStatus === "PAID" ? "Đã thanh toán" : "Chờ thanh toán"} · {order.paymentMethod === "SIMULATED" ? "Mô phỏng" : order.paymentMethod === "PAYOS" ? "PayOS" : order.paymentMethod === "PAYOS_SANDBOX" ? "PayOS sandbox" : order.paymentMethod === "SEPAY" ? "SePay" : order.paymentMethod === "SEPAY_TEST" ? "SePay test" : "Tiền mặt"}</Tag>
						<br />{deliveryLabel[order.deliveryStatus]}
					</> },
					{ title: "Tổng", dataIndex: "total", render: currency },
					{ title: "Vận đơn", render: (_: unknown, order: Order) => order.shipment
						? <>{order.shipment.carrier ?? "Đơn vị giao hàng"}<br />{order.shipment.trackingNumber}{order.shipment.trackingUrl && <><br /><a href={order.shipment.trackingUrl} target="_blank" rel="noreferrer">Theo dõi</a></>}</>
						: "Chưa bàn giao" },
					{ title: "Lịch sử trạng thái", render: (_: unknown, order: Order) => <Timeline
						items={order.statusHistory.map((item) => ({
							color: item.paymentStatus === "PAID" || item.deliveryStatus === "DELIVERED" ? "green" : "blue",
							children: <>{historyStatusLabel(item)}<br /><small>{new Date(item.createdAt).toLocaleString("vi-VN")}{item.note ? ` · ${item.note}` : ""}</small></>,
						}))}
					/> },
					{ title: "Thao tác", render: (_: unknown, order: Order) => renderOrderActions(order) },
				]} /> },
				{ key: "fines", label: `Tiền phạt (${fines.length})`, children: <Table rowKey="id" loading={loading} dataSource={visibleFines} columns={[
					{ title: "Sách", dataIndex: ["rental", "book", "title"] },
					{ title: "Lý do", dataIndex: "reason" },
					{ title: "Số tiền", dataIndex: "amount", render: currency },
					{ title: "Trạng thái", dataIndex: "paidAt", render: (value: string | null) => <Tag color={value ? "green" : "red"}>{value ? "Đã thanh toán" : "Chưa thanh toán"}</Tag> },
				]} /> },
			].sort((left, right) => ["orders", "loans", "fines"].indexOf(left.key) - ["orders", "loans", "fines"].indexOf(right.key))} />
			<Card className={styles.notesCard}>
				<p>Thuê bản in chỉ được hủy khi còn chờ bàn giao; thời hạn 7 ngày bắt đầu khi nhân viên xác nhận giao sách. Phí thuê 60% và cọc 40%; cọc được hoàn mô phỏng nếu trả đúng hạn, trả trễ không được hoàn. Thuê online bắt đầu ngay khi xác nhận và không thể hủy sau khi bắt đầu.</p>
				<p>Phí trễ hạn, hư hỏng hoặc mất sách chỉ áp dụng theo quy định hiện hành và được nhân viên xác nhận. Không ghi nhận hoàn tiền thật nếu chưa có xác nhận từ cổng thanh toán.</p>
				<p>Đơn mua mới chờ nhân viên báo phí giao hàng; các đơn cũ không có địa chỉ được giữ nguyên và không tự gán trạng thái giao hàng.</p>
			</Card>
		</div>
	</main>;
}
