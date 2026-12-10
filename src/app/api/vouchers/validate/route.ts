import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import { validateVoucherForOrder } from "@/lib/services/delivery-service";

const schema = z.object({
	code: z.string().trim().min(3).max(32),
	subtotal: z.coerce.number().int().positive().max(2_000_000_000),
});

export async function POST(request: Request) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ message: "Mã giảm giá không hợp lệ" }, { status: 400 });
	}
	const input = schema.safeParse(body);
	if (!input.success) return NextResponse.json({ message: "Mã giảm giá hoặc tạm tính không hợp lệ" }, { status: 400 });
	try {
		return NextResponse.json(await validateVoucherForOrder({
			userId: session.userId,
			code: input.data.code,
			subtotal: input.data.subtotal,
		}));
	} catch (error) {
		if (error instanceof Error && error.message === "VOUCHER_ALREADY_USED") {
			return NextResponse.json({ message: "Tài khoản đã sử dụng mã giảm giá này" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "VOUCHER_UNAVAILABLE") {
			return NextResponse.json({ message: "Mã giảm giá không còn hiệu lực hoặc chưa đạt giá trị đơn tối thiểu" }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể kiểm tra mã giảm giá");
	}
}
