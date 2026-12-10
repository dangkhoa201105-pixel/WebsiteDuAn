import { z } from "zod";
import type { Prisma } from "@prisma/client";
import type { CatalogMode } from "./catalog-types";

export const catalogQuerySchema = z.object({
	q: z.string().trim().max(100).default(""),
	category: z.string().trim().max(80).default(""),
	mode: z.enum(["ALL", "PURCHASE", "RENT_OFFLINE", "RENT_ONLINE"]).default("ALL"),
	page: z.coerce.number().int().min(1).max(100_000).default(1),
	limit: z.coerce.number().int().min(1).max(50).default(12),
	minPrice: z.coerce.number().int().min(0).optional(),
	maxPrice: z.coerce.number().int().min(0).optional(),
	availableOnly: z.enum(["true", "false"]).default("false"),
	sort: z.enum(["featured", "newest", "price_asc", "price_desc", "title"]).default("featured"),
}).refine((query) => query.minPrice === undefined || query.maxPrice === undefined || query.minPrice <= query.maxPrice, {
	message: "minPrice must not exceed maxPrice",
});

export function getCatalogModeWhere(mode: CatalogMode): Prisma.BookWhereInput {
	switch (mode) {
		case "PURCHASE":
			return { salePrice: { gt: 0 }, saleStock: { gt: 0 } };
		case "RENT_OFFLINE":
			return { available: { gt: 0 } };
		case "RENT_ONLINE":
			return { salePrice: { gt: 0 }, hasDigitalContent: true };
		case "ALL":
			return {};
	}
}

export function parseCatalogQuery(params: URLSearchParams) {
	return catalogQuerySchema.safeParse({
		q: params.get("q") ?? "",
		category: params.get("category") ?? "",
		mode: params.get("mode") ?? "ALL",
		page: params.get("page") ?? 1,
		limit: params.get("limit") ?? 12,
		minPrice: params.has("minPrice") ? params.get("minPrice") : undefined,
		maxPrice: params.has("maxPrice") ? params.get("maxPrice") : undefined,
		availableOnly: params.get("availableOnly") ?? "false",
		sort: params.get("sort") ?? "featured",
	});
}
