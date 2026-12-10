import { NextResponse } from "next/server";
import { internalApiError } from "@/lib/http";
import { isPayosConfigurationReady } from "@/lib/payos";
import { isPayosSandboxEnabled } from "@/lib/payos-sandbox";

export async function GET(request: Request) {
	try {
		return NextResponse.json({
			ready: isPayosConfigurationReady(),
			sandboxEnabled: isPayosSandboxEnabled(),
			sandboxDescription: "Mô phỏng nội bộ; không gọi PayOS và không chuyển tiền thật",
		}, {
			headers: { "Cache-Control": "no-store" },
		});
	} catch (error) {
		return internalApiError(request, error, "Không thể kiểm tra trạng thái PayOS");
	}
}
