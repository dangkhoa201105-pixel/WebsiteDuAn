import { z } from "zod";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import { getLuckySpinStatus, playLuckySpin } from "@/lib/services/lucky-spin-service";

export async function GET(request: Request) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	try {
		return NextResponse.json(await getLuckySpinStatus(session.userId), {
			headers: { "Cache-Control": "no-store" },
		});
	} catch (error) {
		return internalApiError(request, error, "Không thể tải Lucky Spin");
	}
}

export async function POST(request: Request) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	try {
		const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) return NextResponse.json({ message: "Yêu cầu không hợp lệ" }, { status: 403 });
    const parsed = z.object({ requestId: z.string().uuid() }).safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ message: "Yêu cầu quay không hợp lệ" }, { status: 400 });
    const spin = await playLuckySpin(session.userId, parsed.data.requestId);
		const status = await getLuckySpinStatus(session.userId);
		return NextResponse.json({ ...status, result: spin.result, alreadySpun: spin.alreadySpun }, {
            status: spin.result ? 200 : 409,
			headers: { "Cache-Control": "no-store" },
		});
	} catch (error) {
		return internalApiError(request, error, "Không thể quay Lucky Spin");
	}
}
