import { modeLabel } from "@/lib/mode";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Header } from "@/components/Header";
import { TrustPanel } from "@/components/TrustPanel";
import { getSessionUser } from "@/lib/auth";

const STEPS = ["Get your details in", "Improve the CV together", "How this company hires", "Fill the gaps in your CV", "Ready to apply"];

export default async function Home() {
  if (await getSessionUser()) redirect("/applications");
  const mode = modeLabel();
  return (
    <>
      <Header />
      <main id="main" className="mx-auto max-w-5xl space-y-8 px-4 py-10">
        <div className="space-y-4">
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Prepare a job application, with you in control</h1>
          <p className="max-w-2xl text-slate-700">
            CareerAssist AI helps students and graduates tailor a CV to a specific job advert, understand a hiring process, plan skill development and practise interviews.
            It is a candidate-facing tool: it never ranks you or predicts whether you will be hired.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/register" className="rounded-md bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800">
              Create an account
            </Link>
            <Link href="/login" className="rounded-md bg-white px-4 py-2 text-sm font-medium text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
              Sign in
            </Link>
          </div>
        </div>
        <TrustPanel />
        <section aria-labelledby="steps-heading">
          <h2 id="steps-heading" className="text-base font-semibold">Five steps</h2>
          <ol className="mt-3 grid gap-3 sm:grid-cols-5">
            {STEPS.map((s, i) => (
              <li key={s} className="rounded-md border border-slate-200 bg-white p-3 text-sm">
                <span className="block text-xs font-semibold text-indigo-700">Step {i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        </section>
        <p className="text-sm text-slate-600">
          This is a student prototype. Accounts need no email verification.{" "}
          {mode.live
            ? "The five steps and the assistant use OpenAI's model: your CV is sent to OpenAI, but only after you agree in Step 1."
            : `The five steps use rule-based example outputs, so your CV is not sent to an external AI service.${mode.chatLive ? " The assistant chat is the exception: it uses OpenAI and asks before sending anything." : ""}`}{" "}
          You can use the built-in sample CV instead of your own.
        </p>
      </main>
    </>
  );
}
