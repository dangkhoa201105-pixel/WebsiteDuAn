import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import { claimMission, getMissionStatus, recordHeartbeat, recordShareMission } from "@/lib/services/daily-mission-service";

const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("heartbeat"), start: z.boolean() }),
  z.object({ action: z.literal("share"), platform: z.enum(["facebook", "instagram", "zalo", "copy"]) }),
  z.object({ action: z.literal("claim"), mission: z.enum(["LOGIN", "BROWSE", "CART", "PAYMENT", "SHARE"]) }),
]);
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  try {
    const session = await getSession();
    if (!session) return json({ message: "Bạn chưa đăng nhập" }, 401);
    return json(await getMissionStatus(session.userId));
  } catch (error) { return internalApiError(request, error, "Không thể tải nhiệm vụ"); }
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) return json({ message: "Yêu cầu không hợp lệ" }, 403);
    const session = await getSession();
    if (!session) return json({ message: "Bạn chưa đăng nhập" }, 401);
    const parsed = action.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ message: "Nhiệm vụ không hợp lệ" }, 400);
    const userId = session.userId;
    const data = parsed.data;
    if (data.action === "heartbeat") {
      await recordHeartbeat(userId, data.start);
      return json({ ok: true });
    }
    if (data.action === "share") await recordShareMission(userId);
    else {
      const result = await claimMission(userId, data.mission);
      if (result === "incomplete") return json({ message: "Bạn chưa hoàn thành nhiệm vụ" }, 409);
    }
    return json(await getMissionStatus(userId));
  } catch (error) { return internalApiError(request, error, "Không thể cập nhật nhiệm vụ"); }
}
