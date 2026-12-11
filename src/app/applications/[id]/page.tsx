import { notFound, redirect } from "next/navigation";
import { Header } from "@/components/Header";
import { Workspace } from "@/components/workspace/Workspace";
import { getSessionUser } from "@/lib/auth";
import { modeLabel } from "@/lib/mode";
import { ApiError } from "@/lib/security/api";
import { getWorkspaceState } from "@/lib/workflows/applications";

export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const { id } = await params;
  const state = await getWorkspaceState(user.id, id).catch((e) => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });
  return (
    <>
      <Header email={user.email} />
      <Workspace initial={JSON.parse(JSON.stringify(state))} mock={modeLabel().mock} chatLive={modeLabel().chatLive} />
    </>
  );
}
