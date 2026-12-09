import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { cvToDocx } from "@/lib/documents/export";
import { ApiError, route } from "@/lib/security/api";
import { approvedCv } from "@/lib/workflows/review";

const safeName = (s: string) => s.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 40) || "application";

function download(body: BodyInit, filename: string, type: string) {
  return new Response(body, {
    headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" },
  });
}

/** Exports are rebuilt from server-held decisions: only approved changes are included. */
export const GET = route(async (req, { params }) => {
  const user = await requireUser();
  const { id } = await params;
  const type = new URL(req.url).searchParams.get("type");
  const { app, revision, approved, approvedText } = await approvedCv(user.id, id);
  const base = safeName(`${app.company}-${app.role}`);
  const mode = (revision.analysis as { mode?: string } | null)?.mode ?? "mock";

  if (type === "cv") return download(new Uint8Array(await cvToDocx(approved, mode)), `cv-${base}.docx`, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  if (type === "cv-txt") return download(approvedText, `cv-${base}.txt`, "text/plain; charset=utf-8");
  if (type === "original") return download(revision.cvText, `cv-original-${base}.txt`, "text/plain; charset=utf-8");
  if (type === "letter") {
    const pack = await prisma.applicationPack.findUnique({ where: { revisionId: revision.id } });
    if (!pack?.coverLetter.trim()) throw new ApiError(409, "no_letter", "Create a cover letter first.");
    return download(pack.coverLetter, `cover-letter-${base}.txt`, "text/plain; charset=utf-8");
  }
  throw new ApiError(400, "invalid_input", "Unknown export type.");
});
