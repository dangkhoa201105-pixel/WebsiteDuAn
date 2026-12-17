"use client";

import { useEffect } from "react";
import { HEARTBEAT_MS } from "@/lib/daily-missions";

export default function DailyMissionActivity() {
  useEffect(() => {
    let lastInteraction = Date.now();
    let lastSent = 0;
    let continuous = false;
    let inFlight = false;
    const activity = () => { lastInteraction = Date.now(); };
    const visibility = () => {
      continuous = false;
      if (document.visibilityState === "visible") activity();
    };
    const tick = async () => {
      const now = Date.now();
      if (document.visibilityState !== "visible" || !document.hasFocus() || now - lastInteraction > 60_000) {
        continuous = false;
        return;
      }
      if (inFlight || now - lastSent < HEARTBEAT_MS) return;
      const start = !continuous;
      inFlight = true;
      lastSent = now;
      try {
        const response = await fetch("/api/account/daily-missions", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "heartbeat", start }),
        });
        continuous = response.ok && document.visibilityState === "visible" && document.hasFocus();
      } catch { continuous = false; }
      finally { inFlight = false; }
    };
    const events = ["pointerdown", "pointermove", "keydown", "scroll", "touchstart"] as const;
    for (const event of events) window.addEventListener(event, activity, { passive: true });
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("blur", visibility);
    window.addEventListener("focus", visibility);
    void tick();
    const timer = window.setInterval(() => void tick(), 1000);
    return () => {
      window.clearInterval(timer);
      for (const event of events) window.removeEventListener(event, activity);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("blur", visibility);
      window.removeEventListener("focus", visibility);
    };
  }, []);
  return null;
}
