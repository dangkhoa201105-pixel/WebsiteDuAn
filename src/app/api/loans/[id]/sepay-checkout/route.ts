import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import { getSePayConfiguration, SePayConfigurationError, sePayModeForPaymentMethod } from "@/lib/sepay";
import { createSePayRentalCheckout, isKnownSePayPaymentError } from "@/lib/sepay-payments";
import { prisma } from "@/lib/prisma";

type Context = { params: Promise<{ id: string }> };

async function getOwnedRequest(id: string, userId: string) {
	const request = await prisma.loanRequest.findUnique({
		where: { id },
		include: { rentals: { select: { id: true, total: true, status: true } } },
	});
	if (!request) return { response: NextResponse.json({ message: "Không tìm thấy phiếu thuê" }, { status: 404 }) };
	if (request.userId !== userId) {
		return { response: NextResponse.json({ message: "Bạn không có quyền truy cập thanh toán này" }, { status: 403 }) };
	}
	return { loanRequest: request };
}

export async function GET(_: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const { id } = await context.params;
	const owned = await getOwnedRequest(id, session.userId);
	if ("response" in owned) return owned.response;
	return NextResponse.json({
		loanRequestId: id,
		paymentMethod: owned.loanRequest.paymentMethod,
		paymentStatus: owned.loanRequest.paymentStatus,
		paymentExpiresAt: owned.loanRequest.paymentExpiresAt,
		amount: owned.loanRequest.rentals.reduce((sum, rental) => sum + rental.total, 0),
		rentals: owned.loanRequest.rentals.map(({ id: rentalId, status }) => ({ id: rentalId, status })),
	}, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const { id } = await context.params;
	const owned = await getOwnedRequest(id, session.userId);
	if ("response" in owned) return owned.response;
	const mode = sePayModeForPaymentMethod(owned.loanRequest.paymentMethod);
	if (!mode) return NextResponse.json({ message: "Phiếu thuê này không dùng SePay" }, { status: 409 });
	try {
		getSePayConfiguration(mode);
		const payment = await createSePayRentalCheckout(id);
		return NextResponse.json({
			loanRequestId: id,
			paymentStatus: owned.loanRequest.paymentStatus,
			...payment,
		});
	} catch (error) {
		if (error instanceof SePayConfigurationError) {
			return NextResponse.json({ message: "Thanh toán SePay đang tắt hoặc chưa được cấu hình đầy đủ" }, { status: 503 });
		}
		if (isKnownSePayPaymentError(error)) {
			return NextResponse.json({
				message: error instanceof Error && error.message === "SEPAY_CHECKOUT_EXPIRED"
					? "Mã thanh toán đã hết hạn; phiếu thuê đã hết hạn"
					: "Phiếu thuê không còn đủ điều kiện thanh toán SePay",
			}, { status: 409 });
		}
		return internalApiError(request, error, "Không thể tạo mã QR SePay");
	}
}
