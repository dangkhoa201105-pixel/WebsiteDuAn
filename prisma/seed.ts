import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { books, categories as bookCategories } from "../src/lib/books";

const prisma = new PrismaClient();
const slugify = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

async function main() {
	const databaseUrl = process.env.DATABASE_URL;
	if (!databaseUrl) throw new Error("DATABASE_URL is required to seed the database");
	const databaseHost = new URL(databaseUrl).hostname;
	const isLocalDatabase = ["localhost", "127.0.0.1", "::1"].includes(databaseHost);
	const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
	const adminPassword = process.env.SEED_ADMIN_PASSWORD;
	if (Boolean(adminEmail) !== Boolean(adminPassword)) {
		throw new Error("Set both SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD, or neither for local demo seeding");
	}
	if (!isLocalDatabase && (!adminEmail || !adminPassword)) {
		throw new Error("SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are required when seeding a non-local database");
	}
	if (adminEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) {
		throw new Error("SEED_ADMIN_EMAIL must be a valid email address");
	}
	if (adminPassword && adminPassword.length < 16) {
		throw new Error("SEED_ADMIN_PASSWORD must be at least 16 characters");
	}

	const effectiveAdminEmail = adminEmail ?? "admin@booknest.vn";
	const effectiveAdminPassword = adminPassword ?? "BookNest@123";
	const existingAdmin = await prisma.user.findUnique({ where: { email: effectiveAdminEmail } });
	if (existingAdmin && existingAdmin.role !== "ADMIN") {
		throw new Error("SEED_ADMIN_EMAIL already belongs to a non-admin user; choose a new email");
	}
	const user = existingAdmin ?? await prisma.user.create({
		data: {
			name: "BookNest Admin",
			email: effectiveAdminEmail,
			phone: "0900000000",
			passwordHash: await bcrypt.hash(effectiveAdminPassword, 12),
			role: "ADMIN",
		},
	});
	let customerEmail: string | undefined;
	if (isLocalDatabase) {
		const customerPasswordHash = await bcrypt.hash("User@12345", 12);
		const customer = await prisma.user.upsert({
			where: { email: "customer@booknest.vn" },
			update: { phone: "0911111111" },
			create: { name: "BookNest Customer", email: "customer@booknest.vn", phone: "0911111111", passwordHash: customerPasswordHash },
		});
		customerEmail = customer.email;
	}
	const categoryByName = new Map<string, string>();
	for (const name of bookCategories.filter((category) => category !== "Tất cả")) {
		const slug = slugify(name);
		const category = await prisma.category.upsert({
			where: { name },
			update: { slug },
			create: { name, slug },
		});
		categoryByName.set(name, category.id);
	}
	for (const book of books) {
		const categoryId = categoryByName.get(book.category);
		if (!categoryId) throw new Error(`Missing category for seeded book: ${book.id}`);
		const slug = `${slugify(book.title)}-${book.id}`;
		const seededBook = await prisma.book.upsert({
			where: { slug },
			update: {
				title: book.title,
				author: book.author,
				description: book.description,
				coverUrl: book.cover,
				featured: book.featured ?? false,
				pricePerDay: book.pricePerDay,
				categoryId,
			},
			create: {
				title: book.title,
				slug,
				author: book.author,
				description: book.description,
				coverUrl: book.cover,
				featured: book.featured ?? false,
				pricePerDay: book.pricePerDay,
				stock: book.total,
				available: book.available,
				salePrice: book.pricePerDay * 10,
				saleStock: Math.max(1, Math.floor(book.total / 3)),
				categoryId,
			},
		});
		if (await prisma.bookCopy.count({ where: { bookId: seededBook.id } }) === 0) {
			for (let index = 0; index < book.total; index++) {
				await prisma.bookCopy.create({
					data: {
						bookId: seededBook.id,
						barcode: `BN-${randomUUID()}`,
						status: index < book.available ? "AVAILABLE" : "MAINTENANCE",
						condition: index < book.available ? "GOOD" : "MAINTENANCE",
						notes: index < book.available ? undefined : "Bản mẫu chưa được đưa vào lưu thông",
					},
				});
			}
			await prisma.book.update({
				where: { id: seededBook.id },
				data: { stock: book.total, available: book.available },
			});
			if (book.total > 0) {
				await prisma.inventoryMovement.create({
					data: { bookId: seededBook.id, type: "INTAKE", quantity: book.total, notes: "Bản sách mẫu" },
				});
			}
		}
	}
	console.log(`Seeded admin ${user.email}${customerEmail ? `, customer ${customerEmail}` : ""}, ${bookCategories.length - 1} categories and ${books.length} books`);
}

main().finally(() => prisma.$disconnect());
