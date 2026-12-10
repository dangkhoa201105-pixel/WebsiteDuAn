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
		const spin = await playLuckySpin(session.userId);
		const status = await getLuckySpinStatus(session.userId);
		return NextResponse.json({ ...status, alreadySpun: spin.alreadySpun }, {
			headers: { "Cache-Control": "no-store" },
		});
	} catch (error) {
		return internalApiError(request, error, "Không thể quay Lucky Spin");
	}
}
