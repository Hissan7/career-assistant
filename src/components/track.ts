"use client";

import type { EVENT_TYPES } from "@/lib/study";

// Fire-and-forget, metadata-only study events with a pseudonymous per-browser session ID.
// Failures are ignored so the app works normally if logging is off or unavailable.

const KEY = "careerassist-study-session";

export function studySessionId(): string {
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(KEY, id);
  }
  return id;
}

export function resetStudySession() {
  localStorage.removeItem(KEY);
}

export function track(type: (typeof EVENT_TYPES)[number], extra: { stage?: number; status?: string; durationMs?: number } = {}) {
  try {
    void fetch("/api/study/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: studySessionId(), type, ...extra }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // ignore
  }
}
