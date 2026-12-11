export type CatalogBook = {
	id: string;
	slug: string;
	title: string;
	author: string;
	description: string;
	coverUrl: string | null;
	featured: boolean;
	pricePerDay: number;
	available: number;
	salePrice: number | null;
	saleStock: number;
	hasDigitalContent: boolean;
	category: { name: string };
};

export type CatalogMode = "ALL" | "PURCHASE" | "RENT_OFFLINE" | "RENT_ONLINE";

export type CatalogResponse = {
	data: CatalogBook[];
	meta: { total: number; page: number; pageCount: number; limit: number };
};

type CatalogPagination = Partial<CatalogResponse["meta"]>;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCatalogBook(value: unknown): value is CatalogBook {
	if (!isRecord(value) || !isRecord(value.category)) return false;
	return typeof value.id === "string"
		&& typeof value.slug === "string"
		&& typeof value.title === "string"
		&& typeof value.author === "string"
		&& typeof value.description === "string"
		&& (typeof value.coverUrl === "string" || value.coverUrl === null)
		&& typeof value.featured === "boolean"
		&& typeof value.pricePerDay === "number"
		&& typeof value.available === "number"
		&& (typeof value.salePrice === "number" || value.salePrice === null)
		&& typeof value.saleStock === "number"
		&& typeof value.hasDigitalContent === "boolean"
		&& typeof value.category.name === "string";
}

function readPagination(value: Record<string, unknown>): CatalogPagination {
	const meta = isRecord(value.meta) ? value.meta : {};
	const pagination = isRecord(value.pagination) ? value.pagination : {};
	const page = positiveInteger(meta.page) ?? positiveInteger(pagination.page) ?? positiveInteger(value.page);
	const limit = positiveInteger(meta.limit) ?? positiveInteger(pagination.limit)
		?? positiveInteger(pagination.pageSize) ?? positiveInteger(value.limit);
	const total = nonNegativeInteger(meta.total) ?? nonNegativeInteger(pagination.total)
		?? nonNegativeInteger(value.total);
	const pageCount = positiveInteger(meta.pageCount) ?? positiveInteger(meta.totalPages)
		?? positiveInteger(pagination.pageCount) ?? positiveInteger(pagination.totalPages)
		?? positiveInteger(value.pageCount);
	return {
		...(page !== undefined ? { page } : {}),
		...(limit !== undefined ? { limit } : {}),
		...(total !== undefined ? { total } : {}),
		...(pageCount !== undefined ? { pageCount } : {}),
	};
}

function positiveInteger(value: unknown) {
	return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function nonNegativeInteger(value: unknown) {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

export function normalizeCatalogResponse(value: unknown): CatalogResponse {
	function unwrap(payload: unknown, inherited: CatalogPagination = {}): CatalogResponse {
		if (Array.isArray(payload)) {
			if (!payload.every(isCatalogBook)) throw new Error("Dữ liệu sách từ API không đúng định dạng.");
			const limit = inherited.limit ?? Math.max(payload.length, 1);
			const total = inherited.total ?? payload.length;
			return {
				data: payload,
				meta: {
					page: inherited.page ?? 1,
					limit,
					total,
					pageCount: Math.max(1, inherited.pageCount ?? Math.ceil(total / limit)),
				},
			};
		}

		if (isRecord(payload)) {
			const pagination = { ...inherited, ...readPagination(payload) };
			const data = "data" in payload ? payload.data : "items" in payload ? payload.items : payload.results;
			if (data !== undefined) return unwrap(data, pagination);
		}

		throw new Error("Định dạng phản hồi danh mục không hợp lệ.");
	}

	return unwrap(value);
}
