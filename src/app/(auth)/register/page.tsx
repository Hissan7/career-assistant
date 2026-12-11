import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { Header } from "@/components/Header";
import { getSessionUser } from "@/lib/auth";

export default async function Page() {
  if (await getSessionUser()) redirect("/applications");
  return (
    <>
      <Header />
      <main id="main" className="mx-auto max-w-md px-4 py-12">
        <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="mb-1 text-xl font-semibold">Create a local account</h1>
          <p className="mb-5 text-sm text-slate-600">
            This is a student prototype: accounts are stored only in this app&apos;s database. No email verification is sent. Use any email address you like; a made-up one is fine.
          </p>
          <AuthForm mode="register" />
        </div>
      </main>
    </>
  );
}
