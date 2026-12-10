import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import { getSePayConfiguration, SePayConfigurationError, sePayModeForPaymentMethod } from "@/lib/sepay";
import { createSePayOrderCheckout, isKnownSePayPaymentError } from "@/lib/sepay-payments";
import { prisma } from "@/lib/prisma";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const { id } = await context.params;
	try {
		const order = await prisma.order.findUnique({
			where: { id },
			select: { id: true, userId: true, paymentMethod: true, paymentStatus: true, paymentExpiresAt: true },
		});
		if (!order) return NextResponse.json({ message: "Không tìm thấy đơn hàng" }, { status: 404 });
		if (order.userId !== session.userId) return NextResponse.json({ message: "Bạn không có quyền xem đơn hàng này" }, { status: 403 });
		if (!sePayModeForPaymentMethod(order.paymentMethod)) {
			return NextResponse.json({ message: "Đơn hàng này không sử dụng SePay" }, { status: 409 });
		}
		const expired = order.paymentStatus === "PENDING" && order.paymentExpiresAt !== null && order.paymentExpiresAt <= new Date();
		return NextResponse.json({
			orderId: order.id,
			paymentStatus: expired ? "EXPIRED" : order.paymentStatus,
			paymentExpiresAt: order.paymentExpiresAt,
		}, { headers: { "Cache-Control": "no-store" } });
	} catch (error) {
		return internalApiError(request, error, "Không thể kiểm tra trạng thái thanh toán SePay");
	}
}

export async function POST(request: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const { id } = await context.params;
	const order = await prisma.order.findUnique({ where: { id } });
	if (!order) return NextResponse.json({ message: "Không tìm thấy đơn hàng" }, { status: 404 });
	if (order.userId !== session.userId) return NextResponse.json({ message: "Bạn không có quyền thanh toán đơn hàng này" }, { status: 403 });
	const mode = sePayModeForPaymentMethod(order.paymentMethod);
	if (!mode) return NextResponse.json({ message: "Đơn hàng này không sử dụng SePay" }, { status: 409 });
	try {
		getSePayConfiguration(mode);
		const payment = await createSePayOrderCheckout(order.id);
		return NextResponse.json({ orderId: order.id, ...payment });
	} catch (error) {
		if (error instanceof SePayConfigurationError) {
			return NextResponse.json({ message: "Thanh toán SePay đang tắt hoặc chưa được cấu hình đầy đủ" }, { status: 503 });
		}
		if (isKnownSePayPaymentError(error)) {
			const expired = error instanceof Error && error.message === "SEPAY_CHECKOUT_EXPIRED";
			return NextResponse.json({
				message: expired ? "Mã thanh toán đã hết hạn; đơn hàng đang được đối soát" : "Đơn hàng không còn đủ điều kiện thanh toán SePay",
			}, { status: 409 });
		}
		return internalApiError(request, error, "Không thể tạo mã QR SePay");
	}
}
