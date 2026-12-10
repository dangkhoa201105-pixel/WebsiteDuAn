import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	try {
		const [wallet, transactions] = await Promise.all([
			prisma.coinWallet.findUnique({
				where: { userId: session.userId },
				select: { balance: true },
			}),
			prisma.coinTransaction.findMany({
				where: { userId: session.userId },
				select: { id: true, type: true, amount: true, balanceAfter: true, description: true, createdAt: true },
				orderBy: { createdAt: "desc" },
				take: 100,
			}),
		]);
		return NextResponse.json({
			balance: wallet?.balance ?? 0,
			transactions,
		}, { headers: { "Cache-Control": "no-store" } });
	} catch (error) {
		return internalApiError(request, error, "Không thể tải ví xu BookNest");
	}
}
