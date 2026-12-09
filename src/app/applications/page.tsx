import { redirect } from "next/navigation";
import { ApplicationList } from "@/components/ApplicationList";
import { Header } from "@/components/Header";
import { TrustPanel } from "@/components/TrustPanel";
import { getSessionUser } from "@/lib/auth";
import { listApplications } from "@/lib/workflows/applications";

export default async function ApplicationsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const apps = await listApplications(user.id);
  return (
    <>
      <Header email={user.email} />
      <main id="main" className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        <h1 className="text-2xl font-semibold tracking-tight">Your applications</h1>
        <TrustPanel />
        <ApplicationList initial={apps.map((a) => ({ ...a, updatedAt: a.updatedAt.toISOString() }))} />
      </main>
    </>
  );
}
