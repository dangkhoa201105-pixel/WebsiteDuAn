import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import { getPayosConfiguration, PayosConfigurationError } from "@/lib/payos";
import { createPayosRentalCheckout, isKnownPayosRentalError } from "@/lib/payos-rentals";
import {
	assertPayosSandboxEnabled,
	createPayosSandboxRentalCheckout,
	PayosSandboxDisabledError,
} from "@/lib/payos-sandbox";
import { createSePayRentalCheckout } from "@/lib/sepay-payments";
import { getSePayConfiguration, SePayConfigurationError, sePayModeForPaymentMethod } from "@/lib/sepay";
import { prisma } from "@/lib/prisma";
import { createRentalBatch } from "@/lib/services/rental-service";
import { isRentalDayOption } from "@/lib/rental-pricing";

const singleLoanSchema = z.object({
	bookId: z.string().min(1),
	days: z.number().int().refine(isRentalDayOption),
});
const batchLoanSchema = z.object({
	items: z.array(singleLoanSchema).min(1).max(20),
});
const createLoanSchema = z.union([
	singleLoanSchema.extend({
		rentalMode: z.enum(["ONLINE", "OFFLINE"]).default("OFFLINE"),
		paymentMethod: z.enum(["SIMULATED", "PAYOS", "PAYOS_SANDBOX", "SEPAY", "SEPAY_TEST"]).default("SIMULATED"),
	}),
	batchLoanSchema.extend({
		rentalMode: z.enum(["ONLINE", "OFFLINE"]).default("OFFLINE"),
		paymentMethod: z.enum(["SIMULATED", "PAYOS", "PAYOS_SANDBOX", "SEPAY", "SEPAY_TEST"]).default("SIMULATED"),
	}),
]).refine((value) => value.rentalMode === "ONLINE" || value.paymentMethod === "SIMULATED");

export async function GET(request: Request) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const url = new URL(request.url);
	const requestedPage = Number(url.searchParams.get("page") ?? 1);
	const requestedLimit = Number(url.searchParams.get("limit") ?? 20);
	const page = Number.isFinite(requestedPage) ? Math.max(Math.floor(requestedPage), 1) : 1;
	const limit = Number.isFinite(requestedLimit) ? Math.min(Math.max(Math.floor(requestedLimit), 1), 50) : 20;
	const staff = session.role === "ADMIN" || session.role === "LIBRARIAN";
	const userId = staff ? url.searchParams.get("userId") : session.userId;
	const loanRequestId = url.searchParams.get("loanRequestId");
	const status = z.enum(["PENDING", "ACTIVE", "RETURNED", "CANCELLED", "EXPIRED"]).safeParse(url.searchParams.get("status"));
	const where: Prisma.RentalWhereInput = {
		...(userId ? { userId } : {}),
		...(status.success ? { status: status.data } : {}),
		...(loanRequestId ? { loanRequestId } : {}),
	};

	const [data, total] = await Promise.all([
		prisma.rental.findMany({
			where,
			include: {
				book: { select: { id: true, title: true, author: true, coverUrl: true } },
				user: { select: { id: true, name: true, email: true } },
				fine: true,
				loanRequest: {
					select: {
						id: true,
						paymentMethod: true,
						paymentStatus: true,
						paymentExpiresAt: true,
					},
				},
			},
			orderBy: { createdAt: "desc" },
			skip: (page - 1) * limit,
			take: limit,
		}),
		prisma.rental.count({ where }),
	]);
	return NextResponse.json({ data, meta: { page, limit, total } });
}

export async function POST(request: Request) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ message: "Dữ liệu mượn sách không hợp lệ" }, { status: 400 });
	}
	const input = createLoanSchema.safeParse(body);
	if (!input.success) {
		return NextResponse.json({ message: "Thời hạn thuê phải là 3, 5 hoặc 7 ngày; vui lòng kiểm tra sách và loại thuê" }, { status: 400 });
	}
	const items = "items" in input.data ? input.data.items : [input.data];
	const rentalMode = input.data.rentalMode;
	const idempotencyKey = request.headers.get("idempotency-key")?.trim() ?? null;
	if (idempotencyKey && (idempotencyKey.length < 8 || idempotencyKey.length > 128)) {
		return NextResponse.json({ message: "Idempotency-Key phải có độ dài từ 8 đến 128 ký tự" }, { status: 400 });
	}
	if (input.data.paymentMethod === "PAYOS" && !idempotencyKey) {
		return NextResponse.json({ message: "Thanh toán PayOS cần Idempotency-Key để tránh tạo phiếu thuê trùng" }, { status: 400 });
	}
	if (input.data.paymentMethod === "PAYOS") {
		try {
			getPayosConfiguration();
		} catch (error) {
			if (error instanceof PayosConfigurationError) {
				return NextResponse.json({ message: "Thanh toán PayOS đang tắt hoặc chưa được cấu hình đầy đủ" }, { status: 503 });
			}
			return internalApiError(request, error, "Không thể kiểm tra cấu hình PayOS");
		}
	}
	const sePayMode = sePayModeForPaymentMethod(input.data.paymentMethod);
	if (sePayMode) {
		if (!idempotencyKey) {
			return NextResponse.json({ message: "Thanh toán SePay cần Idempotency-Key để tránh tạo phiếu thuê trùng" }, { status: 400 });
		}
		try {
			getSePayConfiguration(sePayMode);
		} catch (error) {
			if (error instanceof SePayConfigurationError) {
				return NextResponse.json({ message: "Thanh toán SePay đang tắt hoặc chưa được cấu hình đầy đủ" }, { status: 503 });
			}
			return internalApiError(request, error, "Không thể kiểm tra cấu hình SePay");
		}
	}
	if (input.data.paymentMethod === "PAYOS_SANDBOX") {
		try {
			assertPayosSandboxEnabled();
		} catch (error) {
			if (error instanceof PayosSandboxDisabledError) {
				return NextResponse.json({ message: "PayOS sandbox chỉ khả dụng khi được bật trong môi trường phát triển" }, { status: 503 });
			}
			return internalApiError(request, error, "Không thể kiểm tra PayOS sandbox");
		}
	}

	try {
		const result = await createRentalBatch({
			userId: session.userId,
			items,
			rentalMode,
			paymentMethod: input.data.paymentMethod,
			idempotencyKey,
		});
		if (input.data.paymentMethod === "PAYOS") {
			if (!result.loanRequest) throw new Error("PAYOS_RENTAL_REQUEST_MISSING");
			const payment = await createPayosRentalCheckout(result.loanRequest.id);
			return NextResponse.json({
				data: result.rentals,
				loanRequestId: result.loanRequest.id,
				payment,
			}, { status: result.created ? 201 : 200 });
		}
		if (input.data.paymentMethod === "PAYOS_SANDBOX") {
			if (!result.loanRequest) throw new Error("PAYOS_SANDBOX_RENTAL_REQUEST_MISSING");
			const payment = await createPayosSandboxRentalCheckout(result.loanRequest.id);
			return NextResponse.json({
				data: result.rentals,
				loanRequestId: result.loanRequest.id,
				payment,
			}, { status: result.created ? 201 : 200 });
		}
		if (sePayMode) {
			if (!result.loanRequest) throw new Error("SEPAY_RENTAL_REQUEST_MISSING");
			const payment = await createSePayRentalCheckout(result.loanRequest.id);
			return NextResponse.json({
				data: result.rentals,
				loanRequestId: result.loanRequest.id,
				payment,
			}, { status: result.created ? 201 : 200 });
		}
		return NextResponse.json({ data: result.rentals }, { status: result.created ? 201 : 200 });
	} catch (error) {
		if (error instanceof Error && error.message === "SEPAY_AMOUNT_LIMIT_EXCEEDED") {
			return NextResponse.json({ message: "Tổng phí thuê vượt giới hạn thanh toán SePay đã cấu hình" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "SEPAY_CHECKOUT_EXPIRED") {
			return NextResponse.json({ message: "Mã thanh toán đã hết hạn; phiếu thuê đã hết hạn" }, { status: 409 });
		}
		if (error instanceof Error && [
			"SEPAY_RENTAL_NOT_FOUND",
			"SEPAY_RENTAL_NOT_PAYABLE",
		].includes(error.message)) {
			return NextResponse.json({ message: "Phiếu thuê không còn đủ điều kiện thanh toán SePay" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "PAYOS_AMOUNT_LIMIT_EXCEEDED") {
			return NextResponse.json({ message: "Tổng phí thuê vượt giới hạn thanh toán PayOS đã cấu hình" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "PAYOS_CHECKOUT_EXPIRED") {
			return NextResponse.json({ message: "Mã thanh toán đã hết hạn; phiếu thuê đang được đối soát" }, { status: 409 });
		}
		if (isKnownPayosRentalError(error)) {
			return NextResponse.json({ message: "Phiếu thuê không còn đủ điều kiện thanh toán PayOS" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "IDEMPOTENCY_CONFLICT") {
			return NextResponse.json({ message: "Idempotency-Key đã được dùng cho yêu cầu khác" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "DUPLICATE_RENTAL_BOOK") {
			return NextResponse.json({ message: "Mỗi sách chỉ được xuất hiện một lần trong yêu cầu mượn" }, { status: 400 });
		}
		if (error instanceof Error && error.message === "BOOK_NOT_FOUND") {
			return NextResponse.json({ message: "Không tìm thấy sách" }, { status: 404 });
		}
		if (error instanceof Error && error.message === "BOOK_UNAVAILABLE") {
			return NextResponse.json({ message: "Sách hiện không còn bản để cho mượn" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "BOOK_PRICE_UNAVAILABLE") {
			return NextResponse.json({ message: "Sách chưa được cấu hình giá bán để tính giá thuê và khoản cọc" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "DIGITAL_CONTENT_UNAVAILABLE") {
			return NextResponse.json({ message: "Sách chưa có ebook hợp lệ để thuê online" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "BOOK_HAS_WAITING_RESERVATIONS") {
			return NextResponse.json({ message: "Có độc giả đang chờ sách này. Vui lòng đặt trước để giữ đúng thứ tự hàng đợi." }, { status: 409 });
		}
		if (input.data.paymentMethod === "PAYOS") {
			internalApiError(request, error, "Không thể tạo QR PayOS cho phiếu thuê");
			return NextResponse.json({ message: "Chưa tạo được mã thanh toán PayOS; hãy thử lại với cùng yêu cầu" }, { status: 502 });
		}
		return internalApiError(request, error, "Không thể tạo phiếu mượn lúc này");
	}
}
