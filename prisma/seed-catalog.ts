import { PrismaClient } from "@prisma/client";
import { books, categories } from "../src/lib/books";

const prisma = new PrismaClient();

function toSlug(value: string) {
	return value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/đ/g, "d")
		.replace(/Đ/g, "D")
		.toLowerCase()
		.trim()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

async function seedCatalog() {
	const realCategories = categories.filter((name) => name !== "Tất cả");
	const categoryIdByName = new Map<string, string>();
	const categoryRows = await Promise.all(realCategories.map(async (name) => {
		const slug = toSlug(name);
		const category = await prisma.category.upsert({
			where: { name },
			create: { id: `category-${slug}`, name, slug },
			update: {},
			select: { id: true },
		});
		return [name, category.id] as const;
	}));
	for (const [name, id] of categoryRows) categoryIdByName.set(name, id);

	const rows = books.map((book) => {
		const categoryId = categoryIdByName.get(book.category);
		if (!categoryId) throw new Error(`Missing category for book: ${book.id}`);
		if (!Number.isSafeInteger(book.total) || book.total < 0 ||
			!Number.isSafeInteger(book.available) || book.available < 0 || book.available > book.total) {
			throw new Error(`Invalid inventory quantities for book: ${book.id}`);
		}
		if (!Number.isSafeInteger(book.pricePerDay) || book.pricePerDay <= 0) {
			throw new Error(`Invalid rental price for book: ${book.id}`);
		}

		return {
			id: book.id,
			title: book.title,
			slug: book.id,
			author: book.author,
			description: book.description,
			coverUrl: book.cover,
			featured: book.featured ?? false,
			pricePerDay: book.pricePerDay,
			stock: book.total,
			available: book.available,
			categoryId,
			salePrice: book.salePrice ?? 0,
			saleStock: book.saleStock ?? 0,
			hasDigitalContent: book.hasDigitalContent ?? false,
		};
	});

	const insertedBooks = await prisma.book.createManyAndReturn({
		data: rows,
		skipDuplicates: true,
		select: { id: true },
	});
	const insertedIds = new Set(insertedBooks.map(({ id }) => id));
	const newBooks = books.filter((book) => insertedIds.has(book.id) && book.total > 0);
	const markerIds = books.filter((book) => book.total > 0).map((book) => `catalog-import-${book.id}`);

	if (markerIds.length) {
		await prisma.inventoryMovement.createMany({
			data: newBooks.map((book) => ({
				id: `catalog-import-${book.id}`,
				bookId: book.id,
				type: "INTAKE" as const,
				quantity: book.total,
				notes: "Catalog import in progress",
			})),
			skipDuplicates: true,
		});
	}

	const pendingMarkers = await prisma.inventoryMovement.findMany({
		where: { id: { in: markerIds }, notes: "Catalog import in progress" },
		select: { bookId: true },
	});
	const pendingIds = new Set(pendingMarkers.map(({ bookId }) => bookId));
	const pendingBooks = books.filter((book) => pendingIds.has(book.id));
	const copies = pendingBooks.flatMap((book) => Array.from({ length: book.total }, (_, index) => ({
		bookId: book.id,
		barcode: `BN-CAT-${book.id}-${String(index + 1).padStart(3, "0")}`,
		status: index < book.available ? "AVAILABLE" as const : "MAINTENANCE" as const,
		condition: index < book.available ? "GOOD" : "MAINTENANCE",
		...(index < book.available ? {} : { notes: "Bản catalog mẫu chưa được đưa vào lưu thông" }),
	})));

	const copiesCreated = copies.length
		? await prisma.bookCopy.createMany({ data: copies, skipDuplicates: true })
		: { count: 0 };
	if (markerIds.length) {
		await prisma.inventoryMovement.updateMany({
			where: {
				id: { in: pendingMarkers.map((marker) => `catalog-import-${marker.bookId}`) },
				notes: "Catalog import in progress",
			},
			data: { notes: "Catalog import completed" },
		});
	}

	const [bookCount, categoryCount] = await Promise.all([
		prisma.book.count(),
		prisma.category.count(),
	]);
	console.log(`Danh mục đã đồng bộ: ${realCategories.length}`);
	console.log(`Sách mới được thêm: ${insertedBooks.length}/${books.length}`);
	console.log(`Bản sách kho mới được tạo: ${copiesCreated.count}`);
	console.log(`Tổng sách trong database: ${bookCount}`);
	console.log(`Tổng danh mục trong database: ${categoryCount}`);
}

seedCatalog()
	.catch((error: unknown) => {
		console.error("Không thể nhập catalog:", error instanceof Error ? error.message : "Unknown error");
		process.exitCode = 1;
	})
	.finally(async () => {
		await prisma.$disconnect();
	});
