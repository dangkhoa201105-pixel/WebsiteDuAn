"use client";

/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from "react";
import { Button, Input, InputNumber, Space, Table, Tag, message } from "antd";
import Link from "next/link";
import { useRouter } from "next/navigation";

type DeliveryStatus =
	| "NOT_TRACKED"
	| "AWAITING_QUOTE"
	| "AWAITING_PAYMENT"
	| "PREPARING"
	| "SHIPPED"
	| "DELIVERED"
	| "CANCELLED"
	| "EXPIRED";

type Order = {
	id: string;
	createdAt: string;
	status: "CONFIRMED" | "CANCELLED" | "EXPIRED";
	deliveryStatus: DeliveryStatus;
	shippingMethod: "STANDARD" | "EXPRESS" | null;
	paymentMethod: "CASH" | "SIMULATED" | "PAYOS" | "PAYOS_SANDBOX" | "SEPAY" | "SEPAY_TEST";
	paymentStatus: "PENDING" | "PAID";
	paymentOrderCode: number | null;
	sepayPaymentCode: string | null;
	paymentQrCode: string | null;
	subtotal: number;
	discountAmount: number;
	coinsSpent: number;
	coinDiscount: number;
	shippingFee: number | null;
	total: number;
	recipientName: string | null;
	recipientPhone: string | null;
	addressDetail: string | null;
	addressWard: string | null;
	addressDistrict: string | null;
	addressProvince: string | null;
	deliveryNote: string | null;
	shipment: { carrier: string | null; serviceName: string | null; trackingNumber: string | null; trackingUrl: string | null } | null;
	items: Array<{ title: string; quantity: number; subtotal: number }>;
	user: { name: string; email: string };
};

const currency = (amount: number) => new Intl.NumberFormat("vi-VN", {
	style: "currency",
	currency: "VND",
	maximumFractionDigits: 0,
}).format(amount);

const deliveryLabels: Record<DeliveryStatus, string> = {
	NOT_TRACKED: "Đơn cũ · không theo dõi giao",
	AWAITING_QUOTE: "Chờ báo phí giao",
	AWAITING_PAYMENT: "Chờ khách thanh toán",
	PREPARING: "Đang chuẩn bị",
	SHIPPED: "Đang giao",
	DELIVERED: "Đã giao",
	CANCELLED: "Đã hủy",
	EXPIRED: "Hết hạn",
};

export default function StaffOrdersPage() {
	const router = useRouter();
	const [orders, setOrders] = useState<Order[]>([]);
	const [shippingFees, setShippingFees] = useState<Record<string, number | null>>({});
	const [shipmentDetails, setShipmentDetails] = useState<Record<string, { carrier: string; trackingNumber: string; trackingUrl: string }>>({});
	const [loading, setLoading] = useState(true);
	const [updatingId, setUpdatingId] = useState<string | null>(null);
	const [messageApi, contextHolder] = message.useMessage();

	const load = useCallback(async () => {
		try {
			const response = await fetch("/api/admin/orders?limit=50", { cache: "no-store" });
			const result = await response.json();
			if (response.status === 401 || response.status === 403) {
				router.push("/login?next=%2Fstaff%2Forders");
				return;
			}
			if (!response.ok) throw new Error(result.message ?? "Không thể tải đơn mua");
			setOrders(result.data);
			setShippingFees((current) => Object.fromEntries(
				result.data
					.filter((order: Order) => order.deliveryStatus === "AWAITING_QUOTE")
					.map((order: Order) => [order.id, current[order.id] ?? null]),
			));
			setShipmentDetails((current) => Object.fromEntries(
				result.data
					.filter((order: Order) => order.deliveryStatus === "PREPARING")
					.map((order: Order) => [order.id, {
						carrier: current[order.id]?.carrier ?? "",
						trackingNumber: current[order.id]?.trackingNumber ?? "",
						trackingUrl: current[order.id]?.trackingUrl ?? "",
					}]),
			));
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể tải đơn mua");
		} finally {
			setLoading(false);
		}
	}, [messageApi, router]);

	useEffect(() => { void load(); }, [load]);

	const update = async (order: Order, endpoint: "quote" | "delivery", body: object, method: "POST" | "PATCH") => {
		setUpdatingId(order.id);
		try {
			const response = await fetch(`/api/admin/orders/${order.id}/${endpoint}`, {
				method,
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
			});
			const result = await response.json();
			if (!response.ok) throw new Error(result.message ?? "Không thể cập nhật đơn hàng");
			messageApi.success(endpoint === "quote" ? "Đã lưu phí giao hàng" : "Đã cập nhật trạng thái giao hàng");
			await load();
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể cập nhật đơn hàng");
		} finally {
			setUpdatingId(null);
		}
	};

	const cancelOrder = async (order: Order) => {
		setUpdatingId(order.id);
		try {
			const response = await fetch(`/api/orders/${order.id}`, { method: "PATCH" });
			const result = await response.json();
			if (!response.ok) throw new Error(result.message ?? "Không thể hủy đơn hàng");
			messageApi.success("Đã hủy đơn và hoàn lại tồn kho bán");
			await load();
		} catch (error) {
			messageApi.error(error instanceof Error ? error.message : "Không thể hủy đơn hàng");
		} finally {
			setUpdatingId(null);
		}
	};

	return <main style={{ maxWidth: 1400, margin: "40px auto", padding: 24 }}>
		{contextHolder}
		<Link href="/staff">← Khu vực nhân viên</Link>
		<h1>Đơn mua và giao hàng</h1>
		<p>Nhập phí giao hàng trước khi khách thanh toán. Trạng thái vận chuyển được cập nhật thủ công; đơn cũ không có địa chỉ vẫn được giữ nguyên.</p>
		<Table
			rowKey="id"
			loading={loading}
			dataSource={orders}
			scroll={{ x: 1500 }}
			pagination={{ pageSize: 20 }}
			columns={[
				{ title: "Mã / ngày đặt", render: (_: unknown, order: Order) => <>{order.id}<br /><small>{new Date(order.createdAt).toLocaleString("vi-VN")}</small></> },
				{ title: "Khách hàng", render: (_: unknown, order: Order) => <>{order.user.name}<br /><small>{order.user.email}</small></> },
				{ title: "Sách", render: (_: unknown, order: Order) => order.items.map((item) => `${item.title} × ${item.quantity}`).join(", ") },
				{ title: "Người nhận / địa chỉ", render: (_: unknown, order: Order) => order.recipientName
					? <>{order.recipientName}<br />{order.recipientPhone}<br />{[order.addressDetail, order.addressWard, order.addressDistrict, order.addressProvince].filter(Boolean).join(", ")}{order.deliveryNote && <><br />Ghi chú: {order.deliveryNote}</>}</>
					: "Đơn cũ · không có địa chỉ giao hàng" },
				{ title: "Hình thức giao", render: (_: unknown, order: Order) => order.shippingMethod === "EXPRESS" ? "Nhanh" : order.shippingMethod === "STANDARD" ? "Tiêu chuẩn" : "—" },
				{ title: "Tiền sách", render: (_: unknown, order: Order) => currency(order.subtotal) },
				{ title: "Giảm giá", render: (_: unknown, order: Order) => <>
					{order.discountAmount > 0 && <div>Voucher: {currency(order.discountAmount)}</div>}
					{order.coinsSpent > 0 && <div>{order.coinsSpent.toLocaleString("vi-VN")} xu: −{currency(order.coinDiscount)}</div>}
					{order.discountAmount === 0 && order.coinsSpent === 0 && "—"}
				</> },
				{ title: "Phí giao", render: (_: unknown, order: Order) => order.shippingFee === null
					? "Chưa báo"
					: currency(order.shippingFee) },
				{ title: "Tổng / thanh toán", render: (_: unknown, order: Order) => <>{currency(order.total)}<br /><Tag color={order.paymentStatus === "PAID" ? "green" : "orange"}>{order.paymentStatus === "PAID" ? "Đã thanh toán" : "Chưa thanh toán"} · {order.paymentMethod}</Tag></> },
				{ title: "Giao hàng", render: (_: unknown, order: Order) => <Tag color={order.deliveryStatus === "DELIVERED" ? "green" : order.deliveryStatus === "AWAITING_QUOTE" ? "orange" : "blue"}>{deliveryLabels[order.deliveryStatus]}</Tag> },
				{ title: "Vận đơn", render: (_: unknown, order: Order) => order.shipment
					? <>{order.shipment.carrier ?? "—"}<br />{order.shipment.trackingNumber ?? "—"}{order.shipment.trackingUrl && <><br /><a href={order.shipment.trackingUrl} target="_blank" rel="noreferrer">Mở theo dõi</a></>}</>
					: "Chưa gửi hàng" },
				{ title: "Thao tác", render: (_: unknown, order: Order) => {
					if (order.deliveryStatus === "AWAITING_QUOTE") {
						return <Space direction="vertical">
							<Space.Compact>
								<InputNumber
									min={0}
									max={2_000_000_000}
									precision={0}
									value={shippingFees[order.id] ?? null}
									placeholder="Phí VND"
									onChange={(value) => setShippingFees((current) => ({ ...current, [order.id]: value }))}
								/>
								<Button
									type="primary"
									loading={updatingId === order.id}
									disabled={shippingFees[order.id] === null || shippingFees[order.id] === undefined}
									onClick={() => {
										const shippingFee = shippingFees[order.id];
										if (shippingFee !== null && shippingFee !== undefined) {
											void update(order, "quote", { shippingFee }, "POST");
										}
									}}
								>Báo phí</Button>
							</Space.Compact>
							<Button size="small" danger loading={updatingId === order.id} onClick={() => void cancelOrder(order)}>Hủy đơn</Button>
						</Space>;
					}
					if (order.deliveryStatus === "AWAITING_PAYMENT") {
						const sepay = order.paymentMethod === "SEPAY" || order.paymentMethod === "SEPAY_TEST";
						const paymentCreated = sepay
							? order.sepayPaymentCode !== null
							: order.paymentOrderCode !== null || order.paymentQrCode !== null;
						return !paymentCreated
							? <Button size="small" danger loading={updatingId === order.id} onClick={() => void cancelOrder(order)}>Hủy đơn</Button>
							: `Đang chờ thanh toán ${sepay ? "SePay" : order.paymentMethod === "PAYOS" ? "PayOS" : order.paymentMethod}`;
					}
					if (order.deliveryStatus === "PREPARING") {
						const details = shipmentDetails[order.id] ?? { carrier: "", trackingNumber: "", trackingUrl: "" };
						const change = (key: keyof typeof details, value: string) => setShipmentDetails((current) => ({
							...current,
							[order.id]: { ...details, [key]: value },
						}));
						return <Space direction="vertical">
							<Input value={details.carrier} placeholder="Đơn vị vận chuyển" maxLength={80} onChange={(event) => change("carrier", event.target.value)} />
							<Input value={details.trackingNumber} placeholder="Mã vận đơn" maxLength={120} onChange={(event) => change("trackingNumber", event.target.value)} />
							<Input value={details.trackingUrl} placeholder="Link theo dõi HTTPS (nếu có)" maxLength={500} onChange={(event) => change("trackingUrl", event.target.value)} />
							<Button
								loading={updatingId === order.id}
								disabled={!details.carrier.trim() || !details.trackingNumber.trim()}
								onClick={() => void update(order, "delivery", {
									status: "SHIPPED",
									carrier: details.carrier.trim(),
									trackingNumber: details.trackingNumber.trim(),
									...(details.trackingUrl.trim() ? { trackingUrl: details.trackingUrl.trim() } : {}),
								}, "PATCH")}
							>Đã gửi hàng</Button>
						</Space>;
					}
					if (order.deliveryStatus === "SHIPPED") {
						return <Button
							type="primary"
							loading={updatingId === order.id}
							onClick={() => void update(order, "delivery", { status: "DELIVERED" }, "PATCH")}
						>{order.paymentMethod === "CASH" && order.paymentStatus === "PENDING" ? "Đã giao & thu tiền" : "Xác nhận đã giao"}</Button>;
					}
					return "—";
				} },
			]}
		/>
	</main>;
}
