import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import { advanceOrderDelivery } from "@/lib/services/delivery-service";

type Context = { params: Promise<{ id: string }> };
const schema = z.object({
	status: z.enum(["SHIPPED", "DELIVERED"]),
	carrier: z.string().trim().max(80).optional(),
	serviceName: z.string().trim().max(80).optional(),
	trackingNumber: z.string().trim().max(120).optional(),
	trackingUrl: z.string().trim().url().refine((value) => {
		try {
			return new URL(value).protocol === "https:";
		} catch {
			return false;
		}
	}).optional(),
}).refine(
	(value) => value.status !== "SHIPPED" || Boolean(value.carrier?.trim() && value.trackingNumber?.trim()),
	{ message: "Khi chuyển sang đang giao, cần nhập đơn vị vận chuyển và mã vận đơn" },
);

export async function PATCH(request: Request, context: Context) {
	const staff = await requireStaff();
	if (!staff) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ message: "Trạng thái giao hàng không hợp lệ" }, { status: 400 });
	}
	const input = schema.safeParse(body);
	if (!input.success) return NextResponse.json({ message: "Trạng thái giao hàng không hợp lệ" }, { status: 400 });
	const { id } = await context.params;
	try {
		const order = await advanceOrderDelivery({
			orderId: id,
			action: input.data.status === "SHIPPED" ? "SHIP" : "DELIVER",
			actorId: staff.userId,
			...(input.data.status === "SHIPPED" ? {
				shipment: {
					carrier: input.data.carrier,
					serviceName: input.data.serviceName,
					trackingNumber: input.data.trackingNumber,
					trackingUrl: input.data.trackingUrl,
				},
			} : {}),
		});
		return NextResponse.json(order);
	} catch (error) {
		if (error instanceof Error && error.message === "ORDER_NOT_FOUND") {
			return NextResponse.json({ message: "Không tìm thấy đơn hàng" }, { status: 404 });
		}
		if (error instanceof Error && error.message === "DELIVERY_TRANSITION_NOT_AVAILABLE") {
			return NextResponse.json({ message: "Đơn hàng chưa đủ điều kiện chuyển trạng thái giao hàng" }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể cập nhật trạng thái giao hàng");
	}
}
