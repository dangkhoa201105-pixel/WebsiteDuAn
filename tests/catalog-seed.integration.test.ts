import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { test } from "node:test";
import { books, categories } from "../src/lib/books";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test("catalog seeding inserts missing books and preserves existing catalog data on rerun", {
	skip: !testDatabaseUrl && "Set TEST_DATABASE_URL to a migrated, disposable PostgreSQL database.",
}, async () => {
	const prisma = new PrismaClient({ datasources: { db: { url: testDatabaseUrl! } } });
	const seedCli = resolve(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");
	const runSeed = () => {
		const result = spawnSync(process.execPath, [seedCli, "prisma/seed-catalog.ts"], {
			cwd: process.cwd(),
			encoding: "utf8",
			env: { ...process.env, DATABASE_URL: testDatabaseUrl! },
		});
		assert.ifError(result.error);
		assert.equal(result.status, 0, result.stderr);
		return result.stdout;
	};
	const realCategories = categories.filter((name) => name !== "Tất cả");

	try {
		const firstRun = runSeed();
		assert.match(firstRun, new RegExp(`Sách mới được thêm: ${books.length}/${books.length}`));
		const [importedBooks, importedCategories, availableCopies, totalCopies] = await Promise.all([
			prisma.book.count({ where: { id: { in: books.map((book) => book.id) } } }),
			prisma.category.count({ where: { name: { in: realCategories } } }),
			prisma.bookCopy.count({
				where: {
					bookId: { in: books.map((book) => book.id) },
					status: "AVAILABLE",
				},
			}),
			prisma.bookCopy.count({ where: { bookId: { in: books.map((book) => book.id) } } }),
		]);
		assert.equal(importedBooks, books.length);
		assert.equal(importedCategories, realCategories.length);
		assert.equal(availableCopies, books.reduce((sum, book) => sum + book.available, 0));
		assert.equal(totalCopies, books.reduce((sum, book) => sum + book.total, 0));

		const preservedBook = books[0];
		const preservedCategory = await prisma.category.findUniqueOrThrow({
			where: { name: preservedBook.category },
		});
		await prisma.$transaction([
			prisma.book.update({
				where: { id: preservedBook.id },
				data: { stock: 987, saleStock: 987 },
			}),
			prisma.category.update({
				where: { id: preservedCategory.id },
				data: { slug: `preserved-${preservedCategory.id}` },
			}),
		]);

		const secondRun = runSeed();
		assert.match(secondRun, /Sách mới được thêm: 0\/56/);
		const [bookAfter, categoryAfter, copyCountAfter] = await Promise.all([
			prisma.book.findUniqueOrThrow({ where: { id: preservedBook.id } }),
			prisma.category.findUniqueOrThrow({ where: { id: preservedCategory.id } }),
			prisma.bookCopy.count({ where: { bookId: { in: books.map((book) => book.id) } } }),
		]);
		assert.equal(bookAfter.stock, 987);
		assert.equal(bookAfter.saleStock, 987);
		assert.equal(categoryAfter.slug, `preserved-${preservedCategory.id}`);
		assert.equal(copyCountAfter, totalCopies);
	} finally {
		const imported = await prisma.book.findMany({
			where: { id: { in: books.map((book) => book.id) } },
			select: { id: true },
		});
		const importedIds = imported.map(({ id }) => id);
		await prisma.$transaction(async (tx) => {
			await tx.inventoryMovement.deleteMany({ where: { bookId: { in: importedIds } } });
			await tx.bookCopy.deleteMany({ where: { bookId: { in: importedIds } } });
			await tx.book.deleteMany({ where: { id: { in: importedIds } } });
			await tx.category.deleteMany({ where: { name: { in: realCategories } } });
		});
		await prisma.$disconnect();
	}
});
