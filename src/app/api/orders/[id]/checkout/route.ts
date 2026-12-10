import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import { getPayosConfiguration, PayosConfigurationError } from "@/lib/payos";
import { createPayosCheckout, isKnownPayosOrderError } from "@/lib/payos-orders";
import { prisma } from "@/lib/prisma";
import { initializePayosOrderPayment } from "@/lib/services/delivery-service";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const { id } = await context.params;
	const order = await prisma.order.findUnique({ where: { id }, include: { items: true } });
	if (!order) return NextResponse.json({ message: "Không tìm thấy đơn hàng" }, { status: 404 });
	if (order.userId !== session.userId) return NextResponse.json({ message: "Bạn không có quyền thanh toán đơn hàng này" }, { status: 403 });
	if (
		order.paymentMethod !== "PAYOS" ||
		order.status !== "CONFIRMED" ||
		order.paymentStatus !== "PENDING" ||
		(order.deliveryStatus !== "AWAITING_PAYMENT" && order.deliveryStatus !== "NOT_TRACKED")
	) {
		return NextResponse.json({ message: "Đơn hàng chưa có phí giao hàng hoặc không còn chờ PayOS" }, { status: 409 });
	}
	try {
		getPayosConfiguration();
	} catch (error) {
		if (error instanceof PayosConfigurationError) {
			return NextResponse.json({ message: "Thanh toán PayOS đang tắt hoặc chưa được cấu hình đầy đủ" }, { status: 503 });
		}
		return internalApiError(request, error, "Không thể khởi tạo thanh toán PayOS");
	}
	try {
		const payableOrder = order.deliveryStatus === "AWAITING_PAYMENT"
			? await initializePayosOrderPayment(order.id)
			: order;
		const checkout = await createPayosCheckout(payableOrder);
		return NextResponse.json({ orderId: order.id, ...checkout });
	} catch (error) {
		if (error instanceof Error && error.message === "PAYOS_AMOUNT_LIMIT_EXCEEDED") {
			return NextResponse.json({ message: "Tổng tiền đơn hàng vượt giới hạn thanh toán PayOS đã cấu hình" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "PAYOS_CHECKOUT_EXPIRED") {
			return NextResponse.json({ message: "Mã thanh toán đã hết hạn; đơn hàng đang được đối soát" }, { status: 409 });
		}
		if (
			isKnownPayosOrderError(error) ||
			(error instanceof Error && error.message === "ORDER_NOT_FOUND")
		) {
			return NextResponse.json({ message: "Đơn hàng không còn đủ điều kiện thanh toán" }, { status: 409 });
		}
		internalApiError(request, error, "Không thể tạo link PayOS");
		return NextResponse.json({ message: "Chưa tạo được link PayOS; hãy thử lại sau" }, { status: 502 });
	}
}
