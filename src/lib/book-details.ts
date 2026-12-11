import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const bookDetailsSelect = {
	id: true,
	slug: true,
	title: true,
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
} satisfies Prisma.BookSelect;

export type BookDetails = Prisma.BookGetPayload<{ select: typeof bookDetailsSelect }>;

export async function findBookByIdentifier(identifier: string) {
	const byId = await prisma.book.findUnique({
		where: { id: identifier },
		select: bookDetailsSelect,
	});
	if (byId) return byId;
	return prisma.book.findUnique({
		where: { slug: identifier },
		select: bookDetailsSelect,
	});
}

export async function findRelatedBooks(book: Pick<BookDetails, "id" | "category">) {
	return prisma.book.findMany({
		where: { categoryId: book.category.id, id: { not: book.id } },
		select: bookDetailsSelect,
		orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
		take: 4,
	});
}
