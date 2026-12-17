import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { chatSchema } from "@/lib/ai/contracts";
import { reserveQuota } from "@/lib/ai/quota";
import { chat } from "@/lib/ai/chat";
import { isSameOrigin } from "@/lib/ai/request";

export const runtime = "nodejs";
export const maxDuration = 40;
const reply = (message: string, status: number) => NextResponse.json({ message }, { status, headers: { "Cache-Control": "no-store" } });

async function readLimited(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("NO_BODY");
  const decoder = new TextDecoder();
  let size = 0, body = "";
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > 32_768) { await reader.cancel(); throw new Error("BODY_TOO_LARGE"); }
      body += decoder.decode(next.value, { stream: true });
    }
    return JSON.parse(body + decoder.decode()) as unknown;
  } finally { reader.releaseLock(); }
}

export async function POST(request: NextRequest) {
  if (process.env.BOOKNEST_AI_ENABLED !== "true" || !process.env.GEMINI_API_KEY) return reply("Trợ lý AI chưa được bật.", 503);
  if (!isSameOrigin(request.headers)) return reply("Nguồn yêu cầu không hợp lệ.", 403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return reply("Chỉ hỗ trợ JSON.", 415);
  try {
    const session = await getSession();
    if (!session) return reply("Bạn cần đăng nhập để sử dụng BookNest AI.", 401);
    let body: unknown;
    try { body = await readLimited(request); } catch { return reply("Tin nhắn không hợp lệ hoặc quá dài.", 400); }
    const parsed = chatSchema.safeParse(body);
    if (!parsed.success) return reply("Tin nhắn không hợp lệ (tối đa 700 ký tự).", 400);
    if (!await reserveQuota(session.userId)) return reply("Đã hết lượt AI hôm nay. Lượt được đặt lại lúc 00:00 UTC (07:00 giờ Việt Nam).", 429);
    const result = await chat(parsed.data);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    // No raw upstream errors, prompt, credentials or user messages in response/log.
    console.error("booknest_ai_request_failed", request.headers.get("x-request-id") ?? "");
    return reply("BookNest AI tạm thời không phản hồi. Vui lòng thử lại sau.", 503);
  }
}
