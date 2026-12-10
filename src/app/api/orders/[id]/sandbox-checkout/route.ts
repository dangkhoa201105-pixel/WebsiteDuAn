import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import {
	assertPayosSandboxEnabled,
	createPayosSandboxOrderCheckout,
	PayosSandboxDisabledError,
} from "@/lib/payos-sandbox";
import { prisma } from "@/lib/prisma";

type Context = { params: Promise<{ id: string }> };

export async function GET(_: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const { id } = await context.params;
	try {
		assertPayosSandboxEnabled();
		const order = await prisma.order.findUnique({
			where: { id },
			select: {
				userId: true,
				paymentMethod: true,
				paymentStatus: true,
				deliveryStatus: true,
				total: true,
				paymentExpiresAt: true,
			},
		});
		if (!order) return NextResponse.json({ message: "Không tìm thấy đơn hàng" }, { status: 404 });
		if (order.userId !== session.userId) return NextResponse.json({ message: "Bạn không có quyền truy cập đơn hàng này" }, { status: 403 });
		if (order.paymentMethod !== "PAYOS_SANDBOX") return NextResponse.json({ message: "Đơn hàng không dùng PayOS sandbox" }, { status: 409 });
		return NextResponse.json({
			paymentStatus: order.paymentStatus,
			deliveryStatus: order.deliveryStatus,
			amount: order.total,
			expiresAt: order.paymentExpiresAt,
			sandbox: true,
		}, { headers: { "Cache-Control": "no-store" } });
	} catch (error) {
		if (error instanceof PayosSandboxDisabledError) return NextResponse.json({ message: "PayOS sandbox đang tắt" }, { status: 503 });
		return internalApiError(_, error, "Không thể kiểm tra thanh toán sandbox");
	}
}

export async function POST(request: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const { id } = await context.params;
	try {
		const order = await prisma.order.findUnique({
			where: { id },
			select: { userId: true, paymentMethod: true },
		});
		if (!order) return NextResponse.json({ message: "Không tìm thấy đơn hàng" }, { status: 404 });
		if (order.userId !== session.userId) return NextResponse.json({ message: "Bạn không có quyền thanh toán đơn hàng này" }, { status: 403 });
		if (order.paymentMethod !== "PAYOS_SANDBOX") return NextResponse.json({ message: "Đơn hàng không dùng PayOS sandbox" }, { status: 409 });
		const payment = await createPayosSandboxOrderCheckout(id);
		return NextResponse.json(payment, { headers: { "Cache-Control": "no-store" } });
	} catch (error) {
		if (error instanceof PayosSandboxDisabledError) return NextResponse.json({ message: "PayOS sandbox đang tắt" }, { status: 503 });
		if (error instanceof Error && error.message === "PAYOS_SANDBOX_ORDER_NOT_FOUND") {
			return NextResponse.json({ message: "Không tìm thấy đơn hàng PayOS sandbox" }, { status: 404 });
		}
		if (error instanceof Error && error.message === "PAYOS_SANDBOX_CHECKOUT_EXPIRED") {
			return NextResponse.json({ message: "Mã QR sandbox đã hết hạn" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "PAYOS_SANDBOX_ORDER_NOT_PAYABLE") {
			return NextResponse.json({ message: "Đơn hàng chưa sẵn sàng thanh toán sandbox" }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể tạo QR PayOS sandbox");
	}
}
