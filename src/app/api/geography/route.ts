import { NextResponse } from "next/server";
import { z } from "zod";
import { getVietnamGeography } from "@/lib/vietnam-geography";

const querySchema = z.discriminatedUnion("level", [
	z.object({ level: z.literal("provinces") }),
	z.object({ level: z.literal("wards"), parentCode: z.coerce.number().int().positive().max(999_999) }),
]);

export async function GET(request: Request) {
	const url = new URL(request.url);
	const parsed = querySchema.safeParse({
		level: url.searchParams.get("level"),
		...(url.searchParams.has("parentCode") ? { parentCode: url.searchParams.get("parentCode") } : {}),
	});
	if (!parsed.success) return NextResponse.json({ message: "Cấp địa giới hoặc mã khu vực không hợp lệ" }, { status: 400 });
	try {
		const data = parsed.data.level === "provinces"
			? await getVietnamGeography("provinces")
			: await getVietnamGeography("wards", parsed.data.parentCode);
		return NextResponse.json({ data }, {
			headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" },
		});
	} catch (error) {
		console.error(JSON.stringify({
			event: "geography_provider_request_failed",
			errorName: error instanceof Error ? error.name : "UnknownError",
			timestamp: new Date().toISOString(),
		}));
		return NextResponse.json({ message: "Không tải được dữ liệu địa giới. Vui lòng thử lại." }, { status: 502 });
	}
}
