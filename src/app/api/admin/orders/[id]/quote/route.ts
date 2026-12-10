import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import { quoteOrderShippingFee } from "@/lib/services/delivery-service";

type Context = { params: Promise<{ id: string }> };
const schema = z.object({ shippingFee: z.coerce.number().int().min(0).max(2_000_000_000) });

export async function POST(request: Request, context: Context) {
	const staff = await requireStaff();
	if (!staff) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ message: "Phí giao hàng không hợp lệ" }, { status: 400 });
	}
	const input = schema.safeParse(body);
	if (!input.success) return NextResponse.json({ message: "Phí giao hàng phải là số VND không âm" }, { status: 400 });
	const { id } = await context.params;
	try {
		const order = await quoteOrderShippingFee({ orderId: id, shippingFee: input.data.shippingFee, actorId: staff.userId });
		return NextResponse.json(order);
	} catch (error) {
		if (error instanceof Error && error.message === "ORDER_NOT_FOUND") {
			return NextResponse.json({ message: "Không tìm thấy đơn hàng" }, { status: 404 });
		}
		if (error instanceof Error && error.message === "ORDER_TOTAL_TOO_LARGE") {
			return NextResponse.json({ message: "Tổng đơn vượt giới hạn" }, { status: 400 });
		}
		if (error instanceof Error && error.message === "SHIPPING_QUOTE_NOT_AVAILABLE") {
			return NextResponse.json({ message: "Đơn hàng không còn ở trạng thái chờ báo phí" }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể cập nhật phí giao hàng");
	}
}
