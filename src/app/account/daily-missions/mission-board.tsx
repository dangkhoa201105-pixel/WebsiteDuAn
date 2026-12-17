"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BROWSE_SECONDS, MISSION_TURNS, type MissionId } from "@/lib/daily-missions";
import styles from "./mission-board.module.css";

type Status = {
  day: string; resetsAt: string; bonusTurns: number; activeSeconds: number; claimedTurns: number;
  missions: { id: MissionId; title: string; description: string; icon: string; reward: number; completed: boolean; claimed: boolean }[];
};
type Platform = "facebook" | "instagram" | "zalo" | "copy";
const duration = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export default function MissionBoard({ onClaim, disabled = false }: { onClaim?: () => void; disabled?: boolean }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    const version = ++generation.current;
    try {
      const response = await fetch("/api/account/daily-missions", { cache: "no-store" });
      if (!response.ok) throw new Error("Không thể tải nhiệm vụ. Vui lòng thử lại.");
      const data = await response.json() as Status;
      if (version === generation.current) { setStatus(data); setError(""); }
    } catch (e) {
      if (version === generation.current) setError(e instanceof Error ? e.message : "Không thể tải nhiệm vụ.");
    }
  }, []);
  useEffect(() => {
    const initial = window.setTimeout(() => void refresh(), 0);
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 15_000);
    const focus = () => void refresh();
    window.addEventListener("focus", focus);
    return () => { window.clearTimeout(initial); window.clearInterval(timer); window.removeEventListener("focus", focus); };
  }, [refresh]);

  const mutate = async (payload: { action: "claim"; mission: MissionId } | { action: "share"; platform: Platform }) => {
    if (inFlight.current || disabled) return;
    inFlight.current = true;
    generation.current++;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/account/daily-missions", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Không thể cập nhật nhiệm vụ.");
      setStatus(data as Status);
      if (payload.action === "claim") { setNotice("Đã cập nhật lượt quay thưởng."); onClaim?.(); }
      else { setNotice("Đã ghi nhận thao tác chia sẻ. Bạn có thể nhận thưởng."); setShowShare(false); }
    } catch (e) { setError(e instanceof Error ? e.message : "Không thể cập nhật nhiệm vụ."); }
    finally { setBusy(false); inFlight.current = false; }
  };

  const share = async (platform: Platform) => {
    if (inFlight.current || disabled) return;
    const url = window.location.origin;
    const urls = {
      facebook: "https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(url),
      instagram: "https://www.instagram.com/",
      zalo: "https://chat.zalo.me/",
    };
    if (platform !== "copy") window.open(urls[platform], "_blank", "noopener,noreferrer");
    if (platform !== "facebook") {
      try { await navigator.clipboard.writeText(url); }
      catch { setNotice("Không thể sao chép tự động. Hãy sao chép địa chỉ BookNest trên trình duyệt."); if (platform === "copy") return; }
    }
    await mutate({ action: "share", platform });
  };

  return (
    <section className={styles.board} aria-label="Nhiệm vụ hằng ngày">
      <header className={styles.header}>
        <div><h2>🎁 Nhiệm vụ hằng ngày</h2><p>Hoàn thành nhiệm vụ, nhận thêm lượt quay may mắn.</p></div>
        <Link href="/account/lucky-spin" className={styles.turns}>{status ? `${status.bonusTurns} lượt thưởng` : "Lucky Spin"} <span>→</span></Link>
      </header>
      <div className={styles.summary}>
        <div><strong>{status?.claimedTurns ?? 0}/{MISSION_TURNS} lượt đã nhận hôm nay</strong><span>Làm mới lúc 00:00 giờ Việt Nam · Lượt thưởng đã nhận được bảo lưu</span></div>
        <progress max={MISSION_TURNS} value={status?.claimedTurns ?? 0} aria-label="Lượt thưởng đã nhận" />
      </div>
      {error && <div role="alert" className={styles.error}>{error} <button type="button" onClick={() => void refresh()}>Tải lại</button></div>}
      {!status && !error && <p>Đang tải nhiệm vụ…</p>}
      {status?.missions.map(m => (
        <article className={styles.mission} key={m.id}>
          <span className={styles.icon} aria-hidden="true">{m.icon}</span>
          <div className={styles.details}>
            <h3>{m.title}</h3><p>{m.description}</p>
            {m.id === "BROWSE" && <div className={styles.browse}><progress aria-label="Thời gian hoạt động" value={status.activeSeconds} max={BROWSE_SECONDS}/><span>{duration(status.activeSeconds)} / 5:00</span></div>}
            <strong className={styles.reward}>+{m.reward} lượt quay</strong>
          </div>
          <div className={styles.action}>
            {m.claimed ? <span className={styles.done}>✓ Đã nhận</span> :
              m.completed ? <button type="button" disabled={busy || disabled} onClick={() => void mutate({ action: "claim", mission: m.id })}>Nhận thưởng</button> :
              m.id === "SHARE" ? <button type="button" className={styles.outline} disabled={busy || disabled} onClick={() => setShowShare(v => !v)}>Chia sẻ</button> :
              m.id === "CART" || m.id === "PAYMENT" ? <Link className={styles.outline} href="/#catalog">Thực hiện</Link> :
              <span className={styles.pending}>Đang thực hiện</span>}
          </div>
        </article>
      ))}
      {showShare && <div className={styles.share}>
        <p>Chọn nền tảng. Instagram và Zalo sẽ mở trang bên ngoài; liên kết được sao chép để bạn dán vào tin nhắn.</p>
        <div>{(["facebook","instagram","zalo","copy"] as const).map(platform => <button type="button" className={styles.outline} key={platform} disabled={busy || disabled} onClick={() => void share(platform)}>{{facebook:"Facebook",instagram:"Instagram",zalo:"Zalo",copy:"Sao chép link"}[platform]}</button>)}</div>
        <small>BookNest ghi nhận thao tác mở hoặc sao chép liên kết, không xác minh bạn đã gửi tin nhắn hay đăng bài.</small>
      </div>}
      {notice && <p role="status" className={styles.notice}>{notice}</p>}
    </section>
  );
}
