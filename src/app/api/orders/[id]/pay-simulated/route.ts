import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import { confirmSimulatedOrderPayment } from "@/lib/services/delivery-service";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const { id } = await context.params;
	try {
		const order = await confirmSimulatedOrderPayment({ orderId: id, userId: session.userId });
		return NextResponse.json(order);
	} catch (error) {
		if (error instanceof Error && error.message === "ORDER_NOT_FOUND") {
			return NextResponse.json({ message: "Không tìm thấy đơn hàng" }, { status: 404 });
		}
		if (error instanceof Error && error.message === "FORBIDDEN") {
			return NextResponse.json({ message: "Bạn không có quyền thanh toán đơn hàng này" }, { status: 403 });
		}
		if (error instanceof Error && error.message === "SIMULATED_PAYMENT_NOT_AVAILABLE") {
			return NextResponse.json({ message: "Đơn hàng chưa có báo phí giao hàng hoặc không còn chờ thanh toán mô phỏng" }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể cập nhật thanh toán mô phỏng");
	}
}
