import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import { getPayosConfiguration, PayosConfigurationError } from "@/lib/payos";
import { createPayosRentalCheckout, isKnownPayosRentalError } from "@/lib/payos-rentals";
import { prisma } from "@/lib/prisma";

type Context = { params: Promise<{ id: string }> };

async function getOwnedRequest(id: string, userId: string) {
	const loanRequest = await prisma.loanRequest.findUnique({
		where: { id },
		include: { rentals: { select: { id: true, total: true, status: true } } },
	});
	if (!loanRequest) return { response: NextResponse.json({ message: "Không tìm thấy phiếu thuê" }, { status: 404 }) };
	if (loanRequest.userId !== userId) {
		return { response: NextResponse.json({ message: "Bạn không có quyền truy cập thanh toán này" }, { status: 403 }) };
	}
	return { loanRequest };
}

export async function GET(_: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const { id } = await context.params;
	const result = await getOwnedRequest(id, session.userId);
	if ("response" in result) return result.response;
	const { loanRequest } = result;
	return NextResponse.json({
		loanRequestId: loanRequest.id,
		paymentMethod: loanRequest.paymentMethod,
		paymentStatus: loanRequest.paymentStatus,
		paymentExpiresAt: loanRequest.paymentExpiresAt,
		paymentQrCode: loanRequest.paymentQrCode,
		checkoutUrl: loanRequest.checkoutUrl,
		amount: loanRequest.rentals.reduce((sum, rental) => sum + rental.total, 0),
		rentals: loanRequest.rentals.map(({ id: rentalId, status }) => ({ id: rentalId, status })),
	}, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const { id } = await context.params;
	const owned = await getOwnedRequest(id, session.userId);
	if ("response" in owned) return owned.response;
	if (owned.loanRequest.paymentMethod !== "PAYOS") {
		return NextResponse.json({ message: "Phiếu thuê này không dùng PayOS" }, { status: 409 });
	}
	try {
		getPayosConfiguration();
	} catch (error) {
		if (error instanceof PayosConfigurationError) {
			return NextResponse.json({ message: "Thanh toán PayOS đang tắt hoặc chưa được cấu hình đầy đủ" }, { status: 503 });
		}
		return internalApiError(request, error, "Không thể kiểm tra cấu hình PayOS");
	}
	try {
		const payment = await createPayosRentalCheckout(id);
		return NextResponse.json({
			loanRequestId: id,
			paymentStatus: owned.loanRequest.paymentStatus,
			...payment,
		});
	} catch (error) {
		if (error instanceof Error && error.message === "PAYOS_AMOUNT_LIMIT_EXCEEDED") {
			return NextResponse.json({ message: "Tổng phí thuê vượt giới hạn thanh toán PayOS đã cấu hình" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "PAYOS_CHECKOUT_EXPIRED") {
			return NextResponse.json({ message: "Mã thanh toán đã hết hạn; phiếu thuê đang được đối soát" }, { status: 409 });
		}
		if (isKnownPayosRentalError(error)) {
			return NextResponse.json({ message: "Phiếu thuê không còn đủ điều kiện thanh toán PayOS" }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể tạo mã QR PayOS");
	}
}
