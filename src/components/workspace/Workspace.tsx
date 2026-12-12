"use client";

import { Check, MessageSquare, PanelRightClose } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { track } from "@/components/track";
import { Alert, api, Button } from "@/components/ui";
import { ChatPanel } from "@/components/workspace/ChatPanel";
import { StepCompany } from "@/components/workspace/StepCompany";
import { StepInputs } from "@/components/workspace/StepInputs";
import { StepPack } from "@/components/workspace/StepPack";
import { StepReview } from "@/components/workspace/StepReview";
import { StepSkills } from "@/components/workspace/StepSkills";
import { STAGE_NAMES, type State } from "@/components/workspace/types";

function stepStatus(state: State, n: number): { done: boolean; text: string } {
  const s = state.suggestions;
  switch (n) {
    case 1:
      return state.revision ? { done: true, text: `Confirmed (version ${state.revision.number})` } : { done: false, text: "Start here" };
    case 2:
      if (!state.revision?.analysis) return { done: false, text: "After step 1" };
      return { done: s.every((x) => x.status !== "pending"), text: `${s.filter((x) => x.status === "pending").length} to review` };
    case 3:
      return state.research ? { done: true, text: "Overview ready" } : { done: false, text: "Not viewed" };
    case 4:
      return state.skills ? { done: state.skills.selectedIds.length > 0, text: `${state.skills.selectedIds.length} selected` } : { done: false, text: "Not started" };
    default:
      return state.pack.coverLetter ? { done: true, text: "Letter drafted" } : { done: false, text: "Not started" };
  }
}

export function Workspace({ initial, mock, chatLive }: { initial: State; mock: boolean; chatLive: boolean }) {
  const [state, setState] = useState(initial);
  const [stage, setStage] = useState(initial.application.currentStage);
  const [chatOpen, setChatOpen] = useState(true);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shownStage = useRef(stage);

  useEffect(() => {
    track("stage_viewed", { stage });
    // Move focus to the new step's heading only on navigation, not on first load.
    if (shownStage.current !== stage) {
      shownStage.current = stage;
      headingRef.current?.focus();
    }
  }, [stage]);

  const goTo = (n: number) => {
    setStage(n);
    window.scrollTo({ top: 0 });
    // Remember the stage; decisions are already saved independently.
    void api(`/api/applications/${state.application.id}`, "PATCH", { currentStage: n }).catch(() => undefined);
  };

  const props = { state, setState, goTo, chatLive, aiLive: !mock };
  const title = state.application.role ? `${state.application.role} — ${state.application.company}` : "New application";

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link href="/applications" className="text-sm text-indigo-700 underline">
          ← All applications
        </Link>
        <p className="text-sm font-medium text-slate-700">{title}</p>
        {state.application.isSample && <span className="text-xs text-violet-800">Fictional sample data</span>}
      </div>
      {!mock && (
        <div className="mb-4">
          <Alert tone="warning" title="Live AI">
            Suggestions, company information, skill plans, the cover letter and interview feedback on this page are written by OpenAI&apos;s model. AI can be wrong or
            invent details. The app checks suggestions against your CV and only keeps company sources the web search actually found, but please check everything before
            you use it.
          </Alert>
        </div>
      )}
      {mock && (
        <div className="mb-4">
          <Alert tone="info" title="Mock mode">
            Suggestions, company information and feedback on this page come from fixed rules and synthetic examples, used to test the interface. They are not real AI output,
            and company details are not verified.{" "}
            {chatLive
              ? "The assistant chat is the exception: it is answered by OpenAI, and it asks before sending anything."
              : "Nothing is sent to an external service."}
          </Alert>
        </div>
      )}

      <div className={`grid gap-6 ${chatOpen ? "lg:grid-cols-[210px_minmax(0,1fr)_340px]" : "lg:grid-cols-[210px_minmax(0,1fr)]"}`}>
        <nav aria-label="Application steps" className="min-w-0 lg:sticky lg:top-4 lg:self-start">
          <ol className="relative flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
            {STAGE_NAMES.map((name, i) => {
              const n = i + 1;
              const st = stepStatus(state, n);
              const current = n === stage;
              return (
                <li key={name} className="min-w-[150px] lg:min-w-0">
                  <button
                    type="button"
                    onClick={() => goTo(n)}
                    aria-current={current ? "step" : undefined}
                    className={`flex w-full items-start gap-2 rounded-md border px-3 py-2 text-left text-sm ${current ? "border-indigo-600 bg-indigo-50" : "border-slate-200 bg-white hover:bg-slate-50"}`}
                  >
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${st.done ? "bg-emerald-700 text-white" : current ? "bg-indigo-700 text-white" : "bg-slate-200 text-slate-700"}`}
                      aria-hidden
                    >
                      {st.done ? <Check className="h-3 w-3" /> : n}
                    </span>
                    <span>
                      <span className="block font-medium text-slate-900">{name}</span>
                      <span className="block text-xs text-slate-600">
                        <span className="sr-only">Step {n}: </span>
                        {st.text}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          {!chatOpen && (
            <Button variant="secondary" size="sm" className="mt-3 w-full" onClick={() => setChatOpen(true)} aria-expanded={false} aria-controls="assistant-panel">
              <MessageSquare className="h-4 w-4" aria-hidden /> Open assistant
            </Button>
          )}
        </nav>

        <main id="main" className="min-w-0 space-y-5">
          <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight focus:outline-none">
            <span className="block text-sm font-medium text-indigo-700">Step {stage} of 5</span>
            {STAGE_NAMES[stage - 1]}
          </h1>
          {stage === 1 && <StepInputs {...props} />}
          {stage === 2 && <StepReview {...props} />}
          {stage === 3 && <StepCompany {...props} />}
          {stage === 4 && <StepSkills {...props} />}
          {stage === 5 && <StepPack {...props} />}
          <div className="flex justify-between border-t border-slate-200 pt-4">
            <Button variant="secondary" disabled={stage === 1} onClick={() => goTo(stage - 1)}>
              ← Previous step
            </Button>
            <Button variant="secondary" disabled={stage === 5} onClick={() => goTo(stage + 1)}>
              Next step →
            </Button>
          </div>
        </main>

        {chatOpen && (
          <aside id="assistant-panel" aria-label="Assistant" className="min-w-0 lg:sticky lg:top-4 lg:self-start">
            <div className="mb-2 flex justify-end">
              <Button variant="ghost" size="sm" onClick={() => setChatOpen(false)} aria-expanded aria-controls="assistant-panel">
                <PanelRightClose className="h-4 w-4" aria-hidden /> Hide assistant
              </Button>
            </div>
            <ChatPanel state={state} setState={setState} stage={stage} live={chatLive} />
          </aside>
        )}
      </div>
    </div>
  );
}
