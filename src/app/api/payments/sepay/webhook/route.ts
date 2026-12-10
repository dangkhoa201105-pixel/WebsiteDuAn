import { NextResponse } from "next/server";
import { internalApiError } from "@/lib/http";
import { applySePayTransaction, isSePayUniqueTransactionError } from "@/lib/sepay-payments";
import { SePayConfigurationError, verifySePayWebhook } from "@/lib/sepay";

export async function POST(request: Request) {
	let verified: Awaited<ReturnType<typeof verifySePayWebhook>>;
	try {
		verified = await verifySePayWebhook(request, "live");
	} catch (error) {
		if (error instanceof SePayConfigurationError) {
			return NextResponse.json({ success: false }, { status: 503 });
		}
		if (error instanceof Error && error.message === "INVALID_SEPAY_WEBHOOK") {
			return NextResponse.json({ success: false }, { status: 400 });
		}
		return NextResponse.json({ success: false }, { status: 401 });
	}

	try {
		await applySePayTransaction({ mode: "live", ...verified });
	} catch (error) {
		if (isSePayUniqueTransactionError(error)) {
			return NextResponse.json({ success: true });
		}
		return internalApiError(request, error, "Không thể cập nhật giao dịch SePay");
	}
	return NextResponse.json({ success: true });
}
