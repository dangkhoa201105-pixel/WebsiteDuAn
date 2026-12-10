import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

type Context = { params: Promise<{ id: string }> };

export async function GET(_: Request, context: Context) {
	const { id } = await context.params;
	const book = await prisma.book.findUnique({
		where: { id },
		select: {
			id: true,
			title: true,
			slug: true,
			author: true,
			description: true,
			coverUrl: true,
			featured: true,
			pricePerDay: true,
			available: true,
			salePrice: true,
			saleStock: true,
			hasDigitalContent: true,
			category: { select: { id: true, name: true, slug: true } },
		},
	});
	if (!book) return NextResponse.json({ message: "Không tìm thấy sách" }, { status: 404 });
	return NextResponse.json(book, { headers: { "Cache-Control": "no-store" } });
}
