import assert from "node:assert/strict";
import { test } from "node:test";
import { getCatalogModeWhere, parseCatalogQuery } from "../src/lib/catalog";
import { normalizeCatalogResponse, type CatalogBook } from "../src/lib/catalog-types";

test("catalog filters default safely and accept supported filters", () => {
	const result = parseCatalogQuery(new URLSearchParams("q=clean&category=Technology&page=2&limit=10&minPrice=1000&maxPrice=5000&availableOnly=true&sort=price_asc"));
	assert.equal(result.success, true);
	if (!result.success) return;
	assert.deepEqual(result.data, {
		q: "clean",
		category: "Technology",
		mode: "ALL",
		page: 2,
		limit: 10,
		minPrice: 1000,
		maxPrice: 5000,
		availableOnly: "true",
		sort: "price_asc",
	});
});

test("catalog filters reject invalid pagination, sort, and inverted price ranges", () => {
	assert.equal(parseCatalogQuery(new URLSearchParams("page=0")).success, false);
	assert.equal(parseCatalogQuery(new URLSearchParams("limit=51")).success, false);
	assert.equal(parseCatalogQuery(new URLSearchParams("sort=unknown")).success, false);
	assert.equal(parseCatalogQuery(new URLSearchParams("minPrice=5000&maxPrice=1000")).success, false);
});

test("catalog query accepts each availability mode and rejects unknown modes", () => {
	for (const mode of ["ALL", "PURCHASE", "RENT_OFFLINE", "RENT_ONLINE"]) {
		const result = parseCatalogQuery(new URLSearchParams(`mode=${mode}`));
		assert.equal(result.success, true);
		if (result.success) assert.equal(result.data.mode, mode);
	}
	assert.equal(parseCatalogQuery(new URLSearchParams("mode=FREE")).success, false);
});

test("catalog mode filters require only the inventory relevant to that mode", () => {
	assert.deepEqual(getCatalogModeWhere("PURCHASE"), {
		salePrice: { gt: 0 },
		saleStock: { gt: 0 },
	});
	assert.deepEqual(getCatalogModeWhere("RENT_OFFLINE"), { available: { gt: 0 } });
	assert.deepEqual(getCatalogModeWhere("RENT_ONLINE"), {
		salePrice: { gt: 0 },
		hasDigitalContent: true,
	});
	assert.deepEqual(getCatalogModeWhere("ALL"), {});
});

test("catalog response normalization supports arrays and paginated data envelopes", () => {
	const book: CatalogBook = {
		id: "book-1",
		slug: "book-one",
		title: "Book One",
		author: "Author",
		description: "Description",
		coverUrl: null,
		featured: false,
		pricePerDay: 1000,
		available: 2,
		salePrice: 0,
		saleStock: 0,
		hasDigitalContent: false,
		category: { name: "Fiction" },
	};

	assert.deepEqual(normalizeCatalogResponse([book]), {
		data: [book],
		meta: { page: 1, limit: 1, total: 1, pageCount: 1 },
	});
	assert.deepEqual(normalizeCatalogResponse({
		data: { data: [book], meta: { page: 2, limit: 10, total: 15, pageCount: 2 } },
	}), {
		data: [book],
		meta: { page: 2, limit: 10, total: 15, pageCount: 2 },
	});
	assert.throws(() => normalizeCatalogResponse({ data: { books: [book] } }), /Định dạng phản hồi danh mục/);
});

test("catalog books require a slug for detail-page links", () => {
	const book = {
		id: "book-1",
		title: "Book One",
		author: "Author",
		description: "Description",
		coverUrl: null,
		featured: false,
		pricePerDay: 1000,
		available: 2,
		salePrice: 10000,
		saleStock: 1,
		hasDigitalContent: false,
		category: { name: "Fiction" },
	};

	assert.throws(() => normalizeCatalogResponse([book]), /không đúng định dạng/);
});
