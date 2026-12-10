import { z } from "zod";

export type GeographyOption = { code: number; name: string };
type GeographyLevel = "provinces" | "wards";

const optionSchema = z.object({
	code: z.number().int().positive(),
	name: z.string().trim().min(1).max(120),
});
const provincesSchema = z.array(optionSchema);
const wardsSchema = z.array(optionSchema);
const apiBase = "https://provinces.open-api.vn/api/v2";
const cacheTtlMs = 24 * 60 * 60 * 1000;
const cache = new Map<string, { expiresAt: number; options: GeographyOption[] }>();
const inFlight = new Map<string, Promise<GeographyOption[]>>();

async function fetchOptions(level: GeographyLevel, parentCode?: number): Promise<GeographyOption[]> {
	const key = `${level}:${parentCode ?? ""}`;
	const cached = cache.get(key);
	if (cached && cached.expiresAt > Date.now()) return cached.options;
	const pending = inFlight.get(key);
	if (pending) return pending;

	const url = level === "provinces"
		? `${apiBase}/`
		: `${apiBase}/w/?province=${parentCode}`;
	const request = fetch(url, {
		headers: { Accept: "application/json" },
		signal: AbortSignal.timeout(8000),
	}).then(async (response) => {
		if (!response.ok) throw new Error(`GEOGRAPHY_PROVIDER_${response.status}`);
		const payload: unknown = await response.json();
		let options: GeographyOption[];
		if (level === "provinces") {
			options = provincesSchema.parse(payload);
		} else {
			options = wardsSchema.parse(payload);
		}
		cache.set(key, { expiresAt: Date.now() + cacheTtlMs, options });
		return options;
	}).finally(() => inFlight.delete(key));
	inFlight.set(key, request);
	return request;
}

export async function getVietnamGeography(level: "provinces"): Promise<GeographyOption[]>;
export async function getVietnamGeography(level: "wards", parentCode: number): Promise<GeographyOption[]>;
export async function getVietnamGeography(level: GeographyLevel, parentCode?: number) {
	if (level !== "provinces" && (!Number.isInteger(parentCode) || !parentCode || parentCode < 1)) {
		throw new Error("GEOGRAPHY_PARENT_CODE_INVALID");
	}
	return fetchOptions(level, parentCode);
}
