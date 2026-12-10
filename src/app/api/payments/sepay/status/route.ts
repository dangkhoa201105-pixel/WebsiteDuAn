import { NextResponse } from "next/server";
import { internalApiError } from "@/lib/http";
import { getSePayReadiness } from "@/lib/sepay";

export async function GET(request: Request) {
	try {
		return NextResponse.json(getSePayReadiness(), {
			headers: { "Cache-Control": "no-store" },
		});
	} catch (error) {
		return internalApiError(request, error, "Không thể kiểm tra trạng thái SePay");
	}
}
