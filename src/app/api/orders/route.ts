import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { createPayosCheckout, isKnownPayosOrderError } from "@/lib/payos-orders";
import { assertPayosSandboxEnabled, PayosSandboxDisabledError } from "@/lib/payos-sandbox";
import { getSePayConfiguration, SePayConfigurationError, sePayModeForPaymentMethod } from "@/lib/sepay";
import { prisma } from "@/lib/prisma";
import { internalApiError } from "@/lib/http";
import { createPurchaseOrder } from "@/lib/services/purchase-service";

const schema = z.object({
	items: z.array(z.object({ bookId: z.string().min(1), quantity: z.coerce.number().int().min(1).max(10) })).min(1).max(30),
	paymentMethod: z.enum(["CASH", "SIMULATED", "PAYOS", "PAYOS_SANDBOX", "SEPAY", "SEPAY_TEST"]),
	coinsToUse: z.coerce.number().int().min(0).max(200_000_000).default(0),
	shippingMethod: z.enum(["STANDARD", "EXPRESS"]).default("STANDARD"),
	voucherCode: z.string().trim().min(3).max(32).optional().nullable(),
	addressId: z.string().min(1).optional(),
	address: z.object({
		recipientName: z.string().trim().min(2).max(120),
		recipientPhone: z.string().trim().min(9).max(20).regex(/^[+0-9][0-9\s().-]{7,18}$/),
		addressDetail: z.string().trim().min(5).max(300),
		addressWard: z.string().trim().min(2).max(100),
		addressDistrict: z.string().trim().max(100).optional().nullable(),
		addressProvince: z.string().trim().min(2).max(100),
		deliveryNote: z.string().trim().max(500).optional().nullable(),
	}).optional(),
}).refine((value) => Boolean(value.addressId || value.address), "Cần chọn hoặc nhập địa chỉ nhận hàng");

async function respondWithOrder(request: Request, order: Prisma.OrderGetPayload<{ include: { items: true } }>, status = 200) {
	if (
		order.paymentMethod !== "PAYOS" ||
		order.status !== "CONFIRMED" ||
		order.deliveryStatus !== "AWAITING_PAYMENT" ||
		order.paymentStatus !== "PENDING"
	) {
		return NextResponse.json(order, { status });
	}
	try {
		const checkout = await createPayosCheckout(order);
		return NextResponse.json({ ...order, ...checkout }, { status });
	} catch (error) {
		if (!isKnownPayosOrderError(error)) internalApiError(request, error, "Không thể tạo link PayOS");
		return NextResponse.json({
			message: isKnownPayosOrderError(error) ? "Đơn PayOS không còn đủ điều kiện thanh toán" : "Chưa tạo được link PayOS; bạn có thể thử lại từ lịch sử đơn hàng",
			orderId: order.id,
		}, { status: isKnownPayosOrderError(error) ? 409 : 502 });
	}
}

export async function GET(request: Request) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const url = new URL(request.url);
	const requestedPage = Number(url.searchParams.get("page") ?? 1);
	const requestedLimit = Number(url.searchParams.get("limit") ?? 20);
	const page = Number.isFinite(requestedPage) ? Math.max(Math.floor(requestedPage), 1) : 1;
	const limit = Number.isFinite(requestedLimit) ? Math.min(Math.max(Math.floor(requestedLimit), 1), 50) : 20;
	const staff = session.role === "ADMIN" || session.role === "LIBRARIAN";
	const requestedUserId = url.searchParams.get("userId");
	const where = staff
		? requestedUserId ? { userId: requestedUserId } : {}
		: { userId: session.userId };

	const [data, total] = await Promise.all([
		prisma.order.findMany({
			where,
			include: {
				items: true,
				shipment: true,
				statusHistory: {
					orderBy: { createdAt: "asc" },
					select: { orderStatus: true, deliveryStatus: true, paymentStatus: true, note: true, createdAt: true },
				},
				...(staff ? { user: { select: { id: true, name: true, email: true } } } : {}),
			},
			orderBy: { createdAt: "desc" },
			skip: (page - 1) * limit,
			take: limit,
		}),
		prisma.order.count({ where }),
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
		return NextResponse.json({ message: "Dữ liệu đặt hàng không hợp lệ" }, { status: 400 });
	}
	const input = schema.safeParse(body);
	if (!input.success) return NextResponse.json({ message: "Thông tin sách, thanh toán hoặc địa chỉ nhận hàng không hợp lệ" }, { status: 400 });
	const idempotencyKey = request.headers.get("idempotency-key")?.trim() ?? null;
	if (idempotencyKey && (idempotencyKey.length < 8 || idempotencyKey.length > 128)) {
		return NextResponse.json({ message: "Idempotency-Key phải có độ dài từ 8 đến 128 ký tự" }, { status: 400 });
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
	const sePayMode = sePayModeForPaymentMethod(input.data.paymentMethod);
	if (sePayMode) {
		try {
			getSePayConfiguration(sePayMode);
		} catch (error) {
			if (error instanceof SePayConfigurationError) {
				return NextResponse.json({ message: "Thanh toán SePay đang tắt hoặc chưa được cấu hình đầy đủ" }, { status: 503 });
			}
			return internalApiError(request, error, "Không thể kiểm tra cấu hình SePay");
		}
	}
	try {
		const result = await createPurchaseOrder({
			userId: session.userId,
			items: input.data.items,
			paymentMethod: input.data.paymentMethod,
			shippingMethod: input.data.shippingMethod,
			voucherCode: input.data.voucherCode,
			coinsToUse: input.data.coinsToUse,
			address: input.data.address,
			addressId: input.data.addressId,
			idempotencyKey,
		});
		return respondWithOrder(request, result.order, result.created ? 201 : 200);
	} catch (error) {
		if (error instanceof Error && error.message === "IDEMPOTENCY_CONFLICT") {
			return NextResponse.json({ message: "Idempotency-Key đã được dùng cho yêu cầu khác" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "ADDRESS_NOT_FOUND") {
			return NextResponse.json({ message: "Địa chỉ đã chọn không tồn tại hoặc không thuộc tài khoản của bạn" }, { status: 404 });
		}
		if (error instanceof Error && error.message === "VOUCHER_ALREADY_USED") {
			return NextResponse.json({ message: "Tài khoản đã sử dụng mã giảm giá này" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "VOUCHER_UNAVAILABLE") {
			return NextResponse.json({ message: "Mã giảm giá không còn hiệu lực hoặc không áp dụng cho đơn hàng này" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "COINS_UNAVAILABLE") {
			return NextResponse.json({ message: "Số xu sử dụng vượt giới hạn đơn hàng hoặc số dư hiện tại" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "COINS_BALANCE_CHANGED") {
			return NextResponse.json({ message: "Số dư xu vừa thay đổi. Hãy tải lại trang giỏ hàng và thử lại" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "ITEM_QUANTITY_TOO_LARGE") {
			return NextResponse.json({ message: "Mỗi đầu sách chỉ được đặt tối đa 10 cuốn" }, { status: 400 });
		}
		if (error instanceof Error && error.message === "BOOK_NOT_FOUND") {
			return NextResponse.json({ message: "Một hoặc nhiều sách không tồn tại" }, { status: 404 });
		}
		if (error instanceof Error && error.message === "BOOK_NOT_FOR_SALE") {
			return NextResponse.json({ message: "Một hoặc nhiều sách hiện không được bán" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "SALE_STOCK_UNAVAILABLE") {
			return NextResponse.json({ message: "Số lượng sách bán không đủ" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "INVALID_BOOK_PRICE") {
			return NextResponse.json({ message: "Giá bán sách chưa hợp lệ" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "ORDER_TOTAL_TOO_LARGE") {
			return NextResponse.json({ message: "Tổng giá trị đơn hàng vượt giới hạn" }, { status: 400 });
		}
		return internalApiError(request, error, "Không thể tạo đơn hàng lúc này");
	}
}
