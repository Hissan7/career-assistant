import { FileSearch, ShieldCheck, Tags } from "lucide-react";

// Addresses the pilot participant's question "Why wouldn't I use ChatGPT instead? Why would I trust your tool?"
const POINTS = [
  { Icon: FileSearch, title: "Grounded in your CV", text: "Each suggestion shows the exact line of your CV it comes from and the job requirement it relates to. Suggestions that add facts not in your CV are withheld." },
  { Icon: ShieldCheck, title: "You approve every change", text: "Your original CV is kept unchanged. Nothing is applied unless you accept or approve it, and only approved changes are exported." },
  { Icon: Tags, title: "Sources are labelled", text: "Company information is labelled Official, Anecdotal or Unknown, with its date or “date unknown”. Generic advice is kept separate from claims." },
];

export function TrustPanel() {
  return (
    <section aria-labelledby="trust-heading" className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-5">
      <h2 id="trust-heading" className="text-base font-semibold text-slate-900">
        How is this different from a general chatbot?
      </h2>
      <ul className="mt-3 grid gap-4 md:grid-cols-3">
        {POINTS.map(({ Icon, title, text }) => (
          <li key={title} className="flex gap-3">
            <Icon className="mt-0.5 h-5 w-5 shrink-0 text-indigo-700" aria-hidden />
            <div>
              <p className="text-sm font-semibold text-slate-900">{title}</p>
              <p className="text-sm text-slate-700">{text}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate-600">
        These safeguards reduce some risks but do not guarantee that advice is correct. Always check suggestions yourself. This tool does not rank candidates, predict hiring outcomes or submit applications.
      </p>
    </section>
  );
}
