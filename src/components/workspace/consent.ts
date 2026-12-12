"use client";

import { useState, useSyncExternalStore } from "react";

const KEY = "careerassist-openai-consent";
// Agreeing to send the CV ("cv") also covers the chat, which sends less; not the other way round.
const LEVELS = ["chat", "cv"] as const;
type Level = (typeof LEVELS)[number];
const rank = (v: string | null) => LEVELS.indexOf(v as Level);
const onStorage = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};

/** Whether the user agreed to send this level of content to OpenAI (remembered in this browser). */
export function useAiConsent(level: Level): [agreed: boolean, agree: () => void] {
  const [given, setGiven] = useState<Level | null>(null);
  const stored = useSyncExternalStore(onStorage, () => localStorage.getItem(KEY), () => null);
  const agreed = Math.max(rank(given), rank(stored)) >= rank(level);
  return [
    agreed,
    () => {
      if (agreed) return;
      localStorage.setItem(KEY, level);
      setGiven(level);
    },
  ];
}
