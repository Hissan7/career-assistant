"use client";

import { useState, useSyncExternalStore } from "react";

const KEY = "careerassist-openai-consent";
// Agreeing in Step 1 ("cv") also covers the assistant, which sends the same CV text; not the other way round.
// The assistant's level was renamed from "chat" when it started receiving the CV, so earlier agreements don't carry over.
const LEVELS = ["assistant", "cv"] as const;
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
