import { Briefcase, FlaskConical } from "lucide-react";
import Link from "next/link";
import { modeLabel } from "@/lib/mode";
import { LogoutButton } from "@/components/LogoutButton";

export function Header({ email }: { email?: string }) {
  const mode = modeLabel();
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
        <Link href={email ? "/applications" : "/"} className="flex items-center gap-2 font-semibold text-slate-900">
          <Briefcase className="h-5 w-5 text-indigo-700" aria-hidden />
          CareerAssist AI
          <span className="text-xs font-normal text-slate-500">prototype</span>
        </Link>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${mode.live || (mode.mock && mode.chatLive) ? "bg-amber-50 text-amber-900 ring-amber-300" : mode.mock ? "bg-violet-50 text-violet-800 ring-violet-200" : "bg-red-50 text-red-800 ring-red-200"}`}
        >
          <FlaskConical className="h-3.5 w-3.5" aria-hidden />
          {mode.label}
        </span>
        {email && (
          <div className="ml-auto flex items-center gap-3 text-sm text-slate-600">
            <span className="hidden sm:inline">{email}</span>
            <LogoutButton />
          </div>
        )}
      </div>
    </header>
  );
}
