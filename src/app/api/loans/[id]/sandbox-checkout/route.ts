import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import {
	assertPayosSandboxEnabled,
	createPayosSandboxRentalCheckout,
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
		const request = await prisma.loanRequest.findUnique({
			where: { id },
			include: { rentals: { select: { total: true } } },
		});
		if (!request || request.paymentMethod !== "PAYOS_SANDBOX") {
			return NextResponse.json({ message: "Không tìm thấy phiếu thuê sandbox" }, { status: 404 });
		}
		if (request.userId !== session.userId) {
			return NextResponse.json({ message: "Bạn không có quyền truy cập phiếu thuê này" }, { status: 403 });
		}
		return NextResponse.json({
			paymentStatus: request.paymentStatus,
			amount: request.rentals.reduce((sum, rental) => sum + rental.total, 0),
			expiresAt: request.paymentExpiresAt,
			sandbox: true,
		}, { headers: { "Cache-Control": "no-store" } });
	} catch (error) {
		if (error instanceof PayosSandboxDisabledError) return NextResponse.json({ message: "PayOS sandbox đang tắt" }, { status: 503 });
		return internalApiError(_, error, "Không thể kiểm tra phiếu thuê sandbox");
	}
}

export async function POST(request: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const { id } = await context.params;
	const owned = await prisma.loanRequest.findUnique({ where: { id }, select: { userId: true } });
	if (!owned) return NextResponse.json({ message: "Không tìm thấy phiếu thuê sandbox" }, { status: 404 });
	if (owned.userId !== session.userId) {
		return NextResponse.json({ message: "Bạn không có quyền thanh toán phiếu thuê này" }, { status: 403 });
	}
	try {
		return NextResponse.json(await createPayosSandboxRentalCheckout(id), {
			headers: { "Cache-Control": "no-store" },
		});
	} catch (error) {
		if (error instanceof PayosSandboxDisabledError) return NextResponse.json({ message: "PayOS sandbox đang tắt" }, { status: 503 });
		if (error instanceof Error && error.message === "PAYOS_SANDBOX_RENTAL_NOT_FOUND") {
			return NextResponse.json({ message: "Không tìm thấy phiếu thuê sandbox" }, { status: 404 });
		}
		if (error instanceof Error && error.message === "PAYOS_SANDBOX_CHECKOUT_EXPIRED") {
			return NextResponse.json({ message: "Mã QR sandbox đã hết hạn" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "PAYOS_SANDBOX_RENTAL_NOT_PAYABLE") {
			return NextResponse.json({ message: "Phiếu thuê chưa sẵn sàng thanh toán sandbox" }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể tạo QR thuê sách sandbox");
	}
}
