"use client";

import { Bot, Send } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { track } from "@/components/track";
import { Alert, api, Badge, Button, inputCls, useAction } from "@/components/ui";
import type { State, StepProps } from "@/components/workspace/types";

const PROMPTS = ["Why was this suggested?", "What's my progress?", "What are my skill gaps?", "Why should I trust this tool?"];
const CONSENT_KEY = "careerassist-openai-chat-consent";
const onStorage = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};

export function ChatPanel({ state, setState, stage, live }: { state: State; setState: StepProps["setState"]; stage: number; live: boolean }) {
  const [message, setMessage] = useState("");
  const { pending, error, run } = useAction();
  const listRef = useRef<HTMLOListElement>(null);
  // Live chat sends data to OpenAI, so nothing is sent until the user agrees (remembered in this browser).
  const [agreed, setAgreed] = useState(false);
  const stored = useSyncExternalStore(onStorage, () => localStorage.getItem(CONSENT_KEY) === "yes", () => false);
  const blocked = live && !agreed && !stored;

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [state.chat.length]);

  const send = async (text: string) => {
    if (!text.trim()) return;
    const ok = await run(async () => {
      const res = await api<{ state: State }>(`/api/applications/${state.application.id}/chat`, "POST", { message: text, stage });
      setState(res.state);
      return true;
    });
    if (ok) {
      setMessage("");
      track("chat_message_sent", { stage });
    }
  };

  return (
    <div className="flex max-h-[calc(100vh-6rem)] flex-col rounded-lg border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 p-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <Bot className="h-4 w-4 text-indigo-700" aria-hidden /> Assistant
        </h2>
        {live ? (
          <Badge tone="amber" className="mt-1">
            Live AI (OpenAI) — answers can be wrong
          </Badge>
        ) : (
          <Badge tone="violet" className="mt-1">
            Mock assistant — fixed rules, not a language model
          </Badge>
        )}
        <p className="mt-1.5 text-xs text-slate-600">It can explain and guide you, but it can&apos;t change your application or make decisions for you.</p>
        {blocked && (
          <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-950">
            <p>
              This assistant is answered by OpenAI. When you send a message, it and a summary of this application (company, role, job requirements, suggestion reasons and
              hiring-stage names) are sent to OpenAI. Your CV text is not sent. Don&apos;t type anything you wouldn&apos;t want shared.
            </p>
            <Button
              size="sm"
              className="mt-2"
              onClick={() => {
                localStorage.setItem(CONSENT_KEY, "yes");
                setAgreed(true);
              }}
            >
              I agree, turn on the assistant
            </Button>
          </div>
        )}
      </div>
      <ol ref={listRef} className="min-h-[160px] flex-1 space-y-2 overflow-y-auto p-3" aria-live="polite" aria-label="Conversation">
        {state.chat.length === 0 && <li className="text-sm text-slate-500">Ask about your suggestions, the hiring process, skill gaps or interviews.</li>}
        {state.chat.map((m) => (
          <li key={m.id} className={`rounded-md p-2.5 text-sm ${m.role === "user" ? "ml-6 bg-indigo-50" : "mr-6 bg-slate-50"}`}>
            <span className="block text-xs font-semibold text-slate-600">{m.role === "user" ? "You" : m.mode === "live" ? "Assistant (OpenAI)" : "Assistant (mock)"}</span>
            <span className="whitespace-pre-wrap">{m.content}</span>
            {m.meta?.limitations && <span className="mt-1 block text-xs text-slate-500">{m.meta.limitations}</span>}
          </li>
        ))}
      </ol>
      <div className="space-y-2 border-t border-slate-200 p-3">
        <div className="flex flex-wrap gap-1.5">
          {PROMPTS.map((p) => (
            <button key={p} type="button" disabled={pending || blocked} onClick={() => send(p)} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-200 disabled:opacity-50">
              {p}
            </button>
          ))}
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send(message);
          }}
        >
          <label htmlFor="chat-input" className="sr-only">
            Message the assistant
          </label>
          <input id="chat-input" className={inputCls} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} placeholder="Ask a question…" autoComplete="off" disabled={blocked} />
          <Button type="submit" pending={pending} disabled={!message.trim() || blocked} aria-label="Send message">
            <Send className="h-4 w-4" aria-hidden />
          </Button>
        </form>
      </div>
    </div>
  );
}
