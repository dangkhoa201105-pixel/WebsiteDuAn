import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import {
	confirmPayosSandboxRentalPayment,
	PayosSandboxDisabledError,
} from "@/lib/payos-sandbox";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const { id } = await context.params;
	try {
		return NextResponse.json(await confirmPayosSandboxRentalPayment({ loanRequestId: id, userId: session.userId }));
	} catch (error) {
		if (error instanceof PayosSandboxDisabledError) {
			return NextResponse.json({ message: "PayOS sandbox chỉ khả dụng trong môi trường phát triển được bật rõ ràng" }, { status: 503 });
		}
		if (error instanceof Error && error.message === "PAYOS_SANDBOX_RENTAL_NOT_FOUND") {
			return NextResponse.json({ message: "Không tìm thấy phiếu thuê sandbox" }, { status: 404 });
		}
		if (error instanceof Error && error.message === "PAYOS_SANDBOX_FORBIDDEN") {
			return NextResponse.json({ message: "Bạn không có quyền xác nhận phiếu thuê này" }, { status: 403 });
		}
		if (error instanceof Error && [
			"PAYOS_SANDBOX_RENTAL_NOT_PAYABLE",
			"PAYOS_SANDBOX_CHECKOUT_EXPIRED",
		].includes(error.message)) {
			return NextResponse.json({ message: "Phiếu thuê sandbox không còn chờ thanh toán hợp lệ" }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể mô phỏng thanh toán thuê sách");
	}
}
