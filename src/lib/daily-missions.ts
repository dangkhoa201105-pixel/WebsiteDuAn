import { getVietnamSpinDate } from "./lucky-spin";

export const MISSIONS = [
  { id: "LOGIN", title: "Điểm danh hằng ngày", description: "Đăng nhập BookNest hôm nay", reward: 1, icon: "📅" },
  { id: "BROWSE", title: "Khám phá BookNest", description: "Hoạt động trên website đủ 5 phút", reward: 1, icon: "⏱" },
  { id: "CART", title: "Thêm sách vào giỏ", description: "Thêm ít nhất một sách vào giỏ mua hoặc thuê", reward: 1, icon: "🛒" },
  { id: "PAYMENT", title: "Mua sách hôm nay", description: "Thanh toán thực tế thành công một đơn mua sách", reward: 2, icon: "💳" },
  { id: "SHARE", title: "Chia sẻ BookNest", description: "Mở nền tảng chia sẻ hoặc sao chép liên kết", reward: 1, icon: "🔗" },
] as const;
export type MissionId = typeof MISSIONS[number]["id"];
export const MISSION_TURNS = MISSIONS.reduce((sum, m) => sum + m.reward, 0);
export const BROWSE_SECONDS = 300;
export const HEARTBEAT_MS = 15_000;
export function vietnamDayWindow(now = new Date()) {
  const day = getVietnamSpinDate(now);
  const start = new Date(day + "T00:00:00+07:00");
  const end = new Date(start.getTime() + 86_400_000);
  return { day, start, end };
}

// Only credit server-observed contiguous intervals; no client-supplied elapsed time.
export function heartbeatCredit(last: Date | null, now: Date, activeSeconds: number, start: boolean) {
  if (!last || start || activeSeconds >= BROWSE_SECONDS) return 0;
  const elapsed = now.getTime() - last.getTime();
  if (elapsed < 1000 || elapsed > 25_000) return 0;
  return Math.min(Math.floor(elapsed / 1000), 15, BROWSE_SECONDS - activeSeconds);
}

export function cartAdded(current: { bookId: string; quantity?: number }[], next: { bookId: string; quantity?: number }[]) {
  const old = new Map(current.map(item => [item.bookId, item.quantity ?? 1]));
  return next.filter(item => (item.quantity ?? 1) > (old.get(item.bookId) ?? 0));
}

export function missionComplete(id: MissionId, progress: { activeSeconds: number; cartCompleted: boolean; shareCompleted: boolean }, paid: boolean) {
  switch (id) {
    case "LOGIN": return true; // Authentication is checked by the route for every request.
    case "BROWSE": return progress.activeSeconds >= BROWSE_SECONDS;
    case "CART": return progress.cartCompleted;
    case "PAYMENT": return paid;
    case "SHARE": return progress.shareCompleted;
  }
}
