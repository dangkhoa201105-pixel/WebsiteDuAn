import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { getSession } from "@/lib/auth";
import { mergePurchaseCartItems, mergeRentalCartItems } from "@/lib/cart-merge";
import { aggregatePurchaseItems } from "@/lib/commerce-requests";
import { internalApiError } from "@/lib/http";
import { cartAdded } from "@/lib/daily-missions";
import { recordCartMission } from "@/lib/services/daily-mission-service";
import { prisma } from "@/lib/prisma";
import { isRentalDayOption, RENTAL_PERIOD_DAYS } from "@/lib/rental-pricing";

type Context = { params: Promise<{ kind: string }> };
const purchaseSchema = z.object({
	items: z.array(z.object({ bookId: z.string().min(1), quantity: z.coerce.number().int().min(1).max(10) })).max(30),
});
const rentalSchema = z.object({
	items: z.array(z.object({
		bookId: z.string().min(1),
		days: z.number().int().refine(isRentalDayOption).default(RENTAL_PERIOD_DAYS),
	})).max(20),
	rentalMode: z.enum(["ONLINE", "OFFLINE"]),
});

async function validateBooks(tx: Prisma.TransactionClient, bookIds: string[]) {
	const uniqueIds = [...new Set(bookIds)];
	const count = await tx.book.count({ where: { id: { in: uniqueIds } } });
	if (count !== uniqueIds.length) throw new Error("BOOK_NOT_FOUND");
}

export async function GET(request: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const { kind } = await context.params;
	try {
		if (kind === "purchase") {
			const cart = await prisma.purchaseCart.findUnique({
				where: { userId: session.userId },
				include: { items: { orderBy: { updatedAt: "desc" } } },
			});
			return NextResponse.json({ data: { items: cart?.items.map(({ bookId, quantity }) => ({ bookId, quantity })) ?? [] } });
		}
		if (kind === "rental") {
			const cart = await prisma.rentalCart.findUnique({
				where: { userId: session.userId },
				include: { items: { orderBy: { updatedAt: "desc" } } },
			});
			return NextResponse.json({ data: {
				items: cart?.items.map(({ bookId, days }) => ({ bookId, days })) ?? [],
				rentalMode: cart?.rentalMode ?? "OFFLINE",
			} });
		}
		return NextResponse.json({ message: "Loại giỏ hàng không hợp lệ" }, { status: 404 });
	} catch (error) {
		return internalApiError(request, error, "Không thể tải giỏ hàng");
	}
}

async function saveCart(request: Request, context: Context, merge: boolean) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const { kind } = await context.params;
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ message: "Dữ liệu giỏ hàng không hợp lệ" }, { status: 400 });
	}

	try {
		if (kind === "purchase") {
			const parsed = purchaseSchema.safeParse(body);
			if (!parsed.success) return NextResponse.json({ message: "Danh sách giỏ mua không hợp lệ" }, { status: 400 });
			const incoming = [...aggregatePurchaseItems(parsed.data.items)].map(([bookId, quantity]) => ({ bookId, quantity }));
			const data = await prisma.$transaction(async (tx) => {
				await validateBooks(tx, incoming.map((item) => item.bookId));
				const cart = await tx.purchaseCart.upsert({ where: { userId: session.userId }, create: { userId: session.userId }, update: {} });
				const current = await tx.purchaseCartItem.findMany({ where: { cartId: cart.id }, select: { bookId: true, quantity: true } });
				const items = merge ? mergePurchaseCartItems(current, incoming) : incoming;
				if (items.length > 30) throw new Error("CART_ITEM_LIMIT");
				await validateBooks(tx, items.map((item) => item.bookId));
				await tx.purchaseCartItem.deleteMany({ where: { cartId: cart.id } });
				if (items.length) {
					await tx.purchaseCartItem.createMany({ data: items.map((item) => ({ ...item, cartId: cart.id })) });
				}
                const added = cartAdded(current, items);
                if (added.length && await tx.book.count({ where: {
                  OR: added.map(item => ({ id: item.bookId, salePrice: { gt: 0 }, saleStock: { gte: item.quantity ?? 1 } })),
                }})) await recordCartMission(tx, session.userId);
                return items;
			}, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
			return NextResponse.json({ data: { items: data } });
		}

		if (kind === "rental") {
			const parsed = rentalSchema.safeParse(body);
			if (!parsed.success) return NextResponse.json({ message: "Danh sách giỏ thuê không hợp lệ" }, { status: 400 });
			const incoming = mergeRentalCartItems([], parsed.data.items);
			const data = await prisma.$transaction(async (tx) => {
				await validateBooks(tx, incoming.map((item) => item.bookId));
				const cart = await tx.rentalCart.upsert({
					where: { userId: session.userId },
					create: { userId: session.userId, rentalMode: parsed.data.rentalMode },
					update: {},
				});
				const current = await tx.rentalCartItem.findMany({ where: { cartId: cart.id }, select: { bookId: true, days: true } });
				const items = merge ? mergeRentalCartItems(current, incoming) : incoming;
				const rentalMode = parsed.data.rentalMode;
				await tx.rentalCartItem.deleteMany({ where: { cartId: cart.id } });
				if (items.length) {
					await tx.rentalCartItem.createMany({ data: items.map((item) => ({ ...item, cartId: cart.id })) });
				}
				await tx.rentalCart.update({ where: { id: cart.id }, data: { rentalMode } });
                const added = cartAdded(current, items);
                if (added.length && await tx.book.count({ where: {
                  id: { in: added.map(item => item.bookId) }, salePrice: { gt: 0 },
                  ...(rentalMode === "ONLINE" ? { hasDigitalContent: true } : { available: { gt: 0 } }),
                }})) await recordCartMission(tx, session.userId);
                return { items, rentalMode };
			}, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
			return NextResponse.json({ data });
		}
		return NextResponse.json({ message: "Loại giỏ hàng không hợp lệ" }, { status: 404 });
	} catch (error) {
		if (error instanceof Error && error.message === "ITEM_QUANTITY_TOO_LARGE") {
			return NextResponse.json({ message: "Mỗi đầu sách trong giỏ mua tối đa 10 cuốn" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "BOOK_NOT_FOUND") {
			return NextResponse.json({ message: "Một hoặc nhiều sách trong giỏ không còn tồn tại" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "CART_ITEM_LIMIT") {
			return NextResponse.json({ message: "Giỏ mua chỉ hỗ trợ tối đa 30 đầu sách" }, { status: 409 });
		}
		if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
			return NextResponse.json({ message: "Giỏ hàng vừa được cập nhật ở thiết bị khác. Hãy thử đồng bộ lại." }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể lưu giỏ hàng");
	}
}

export async function POST(request: Request, context: Context) {
	return saveCart(request, context, true);
}

export async function PUT(request: Request, context: Context) {
	return saveCart(request, context, false);
}
