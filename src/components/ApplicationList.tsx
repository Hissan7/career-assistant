"use client";

import { FilePlus2, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { resetStudySession, studySessionId } from "@/components/track";
import { Alert, api, Badge, Button, Card, useAction } from "@/components/ui";

interface Item {
  id: string;
  company: string;
  role: string;
  status: string;
  currentStage: number;
  isSample: boolean;
  updatedAt: string;
}

export function ApplicationList({ initial }: { initial: Item[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const create = useAction();
  const remove = useAction();

  const open = async (sample: boolean) => {
    const res = await create.run(() => api<{ id: string }>("/api/applications", "POST", { sample }));
    if (res) router.push(`/applications/${res.id}`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => open(true)} pending={create.pending}>
          <Sparkles className="h-4 w-4" aria-hidden /> Try sample application
        </Button>
        <Button variant="secondary" onClick={() => open(false)} disabled={create.pending}>
          <FilePlus2 className="h-4 w-4" aria-hidden /> New application
        </Button>
      </div>
      <p className="text-sm text-slate-600">
        The sample uses a fictional graduate (Jane Doe) and a fictional employer (Example Robotics Ltd), so you don&apos;t need to share your own CV.
      </p>
      {create.error && <Alert tone="error">{create.error}</Alert>}
      {remove.error && <Alert tone="error">{remove.error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

      {items.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">No saved applications yet. Start with the sample or create a new application.</p>
        </Card>
      ) : (
        <ul className="space-y-3" aria-label="Saved applications">
          {items.map((a) => (
            <li key={a.id}>
              <Card as="div" className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <Link href={`/applications/${a.id}`} className="font-medium text-indigo-800 underline-offset-2 hover:underline">
                    {a.role || "Untitled role"} — {a.company || "company not set"}
                  </Link>
                  <p className="text-xs text-slate-500">
                    Step {a.currentStage} of 5 · last updated {new Date(a.updatedAt).toLocaleString("en-GB", { timeZone: "Europe/London" })}
                  </p>
                </div>
                {a.isSample && <Badge tone="violet">Sample data</Badge>}
                <Badge>Status: {a.status}</Badge>
                {confirming === a.id ? (
                  <span className="flex items-center gap-2">
                    <span className="text-sm text-slate-700">Delete permanently?</span>
                    <Button
                      variant="danger"
                      size="sm"
                      pending={remove.pending}
                      onClick={async () => {
                        const ok = await remove.run(() => api(`/api/applications/${a.id}`, "DELETE").then(() => true));
                        if (ok) {
                          setItems((xs) => xs.filter((x) => x.id !== a.id));
                          setNotice("Application and all its data deleted.");
                        }
                        setConfirming(null);
                      }}
                    >
                      Yes, delete
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirming(null)}>
                      Cancel
                    </Button>
                  </span>
                ) : (
                  <Button variant="danger" size="sm" onClick={() => setConfirming(a.id)} aria-label={`Delete ${a.role || "untitled"} application`}>
                    <Trash2 className="h-4 w-4" aria-hidden /> Delete
                  </Button>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}

      <details className="rounded-md border border-slate-200 bg-white p-4 text-sm">
        <summary className="cursor-pointer font-medium">Privacy and study data</summary>
        <div className="mt-2 space-y-2 text-slate-700">
          <p>
            Your CV text, job advert and decisions are stored only in this app&apos;s database. Uploaded files are read in memory and not stored. Deleting an
            application removes all of its data.
          </p>
          <p>
            For user studies, the app records anonymous usage events (such as “suggestion accepted” or “stage viewed”) under a random session ID. It never records your CV,
            answers, name or email.
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              const res = await api<{ deleted: number }>("/api/study/events", "DELETE", { sessionId: studySessionId() }).catch(() => null);
              resetStudySession();
              setNotice(res ? `Cleared ${res.deleted} study event(s) for this browser and started a new study session.` : "Couldn't clear study events. Please try again.");
            }}
          >
            Clear my study session
          </Button>
        </div>
      </details>
    </div>
  );
}
