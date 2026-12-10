import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
	if (!await requireStaff()) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
	const url = new URL(request.url);
	const requestedPage = Number(url.searchParams.get("page") ?? 1);
	const requestedLimit = Number(url.searchParams.get("limit") ?? 50);
	const page = Number.isFinite(requestedPage) ? Math.max(Math.floor(requestedPage), 1) : 1;
	const limit = Number.isFinite(requestedLimit) ? Math.min(Math.max(Math.floor(requestedLimit), 1), 50) : 50;
	const [data, total] = await Promise.all([
		prisma.order.findMany({
			include: {
				items: true,
				shipment: true,
				statusHistory: {
					orderBy: { createdAt: "asc" },
					select: { orderStatus: true, deliveryStatus: true, paymentStatus: true, note: true, createdAt: true },
				},
				user: { select: { id: true, name: true, email: true } },
			},
			orderBy: { createdAt: "desc" },
			skip: (page - 1) * limit,
			take: limit,
		}),
		prisma.order.count(),
	]);
	return NextResponse.json({ data, meta: { page, limit, total } });
}
