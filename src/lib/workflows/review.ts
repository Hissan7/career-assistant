import { z } from "zod";
import { cvAnalysisSchema, groundingResultSchema, requirementSchema, type CvSection, type Requirement } from "@/lib/ai/schemas";
import { prisma } from "@/lib/db";
import { MergeError, applyApproved } from "@/lib/documents/merge";
import { computeCoverage, renderCvText, structureCv } from "@/lib/documents/structure";
import { textWarnings } from "@/lib/documents/parse";
import { ApiError, LIMITS, notFound, withLock } from "@/lib/security/api";
import { detailsSchema, getOwned, providerFor, type RevisionAnalysis } from "@/lib/workflows/applications";
import { checkedCoverage, combinedGrounding, newFactCheck, removedFacts, structuralCheck } from "@/lib/workflows/grounding";

export const inputsSchema = z.object({
  cvText: z.string(),
  jobAdvert: z.string(),
  details: detailsSchema,
});

/** Confirm inputs. Changed text creates a new immutable revision; outputs tied to the old one no longer apply. */
export async function confirmInputs(userId: string, applicationId: string, input: z.infer<typeof inputsSchema>) {
  const app = await getOwned(userId, applicationId);
  const cvText = input.cvText.trim();
  const jobAdvert = input.jobAdvert.trim();
  if (!input.details.company || !input.details.role) throw new ApiError(400, "invalid_input", "Enter the company and role.");
  // The job details are saved even if the CV or advert needs fixing, so "your text has been kept" holds for them too.
  const { deadline, ...details } = input.details;
  await prisma.application.update({ where: { id: app.id }, data: { ...details, deadline: deadline ? new Date(deadline) : null } });
  if (cvText.length < 30) throw new ApiError(400, "invalid_input", "Add your CV text (at least a few lines).");
  if (jobAdvert.length < 30) throw new ApiError(400, "invalid_input", "Paste the job advert.");
  // Never truncate silently: ask for shorter input instead.
  if (cvText.length > LIMITS.cvChars) throw new ApiError(413, "text_too_long", `CV text is over ${LIMITS.cvChars.toLocaleString("en-GB")} characters. Please shorten it.`);
  if (jobAdvert.length > LIMITS.advertChars) throw new ApiError(413, "text_too_long", `The job advert is over ${LIMITS.advertChars.toLocaleString("en-GB")} characters. Please shorten it.`);


  const current = app.currentRevisionId ? await prisma.inputRevision.findUnique({ where: { id: app.currentRevisionId } }) : null;
  const unchanged = current && current.cvText === cvText && current.jobAdvert === jobAdvert;
  const sections = structureCv(cvText);
  // Unchanged text keeps its requirements, so nothing is sent to the provider again.
  const requirements = unchanged
    ? (current.requirements as Requirement[])
    : z.array(requirementSchema).parse(await providerFor(userId).extractRequirements({ jobAdvert }));
  const warnings = textWarnings(cvText + "\n" + jobAdvert);
  if (!requirements.length) warnings.push("No requirements were detected in the advert. Requirements listed as bullet points work best.");
  if (sections.length <= 1) warnings.push("No CV headings were detected. Headings such as EDUCATION, EXPERIENCE and SKILLS help.");

  if (unchanged) return { revisionId: current.id, number: current.number, changed: false, warnings };
  const revision = await prisma.$transaction(async (tx) => {
    const created = await tx.inputRevision.create({
      data: { applicationId: app.id, number: (current?.number ?? 0) + 1, cvText, jobAdvert, cvSections: sections, requirements },
    });
    await tx.application.update({ where: { id: app.id }, data: { currentRevisionId: created.id } });
    return created;
  });
  return { revisionId: revision.id, number: revision.number, changed: true, warnings };
}

export async function currentRevision(userId: string, applicationId: string, revisionId: string) {
  const app = await getOwned(userId, applicationId);
  if (app.currentRevisionId !== revisionId)
    throw new ApiError(409, "stale_revision", "Your inputs have changed since this was loaded. Reload to continue with the latest version.");
  const revision = await prisma.inputRevision.findUnique({ where: { id: revisionId } });
  if (!revision) throw notFound();
  return { app, revision, sections: revision.cvSections as CvSection[], requirements: revision.requirements as Requirement[] };
}

/** Generate, validate and ground suggestions for the current revision. Idempotent per revision. */
export async function analyseRevision(userId: string, applicationId: string, revisionId: string) {
  const { revision, sections, requirements } = await currentRevision(userId, applicationId, revisionId);
  if (revision.analysis) return { alreadyAnalysed: true };

  return withLock(`analyse:${revisionId}`, async () => {
    const provider = providerFor(userId);
    // Name and contact details (the header) are never sent to the provider.
    const body = sections.filter((s) => s.id !== "header");
    const cvBody = renderCvText(body);
    const analysis = cvAnalysisSchema.parse(await provider.analyseCV({ sections: body, requirements, coverage: computeCoverage(sections, requirements), cvText: cvBody }));
    const coverage = checkedCoverage(analysis.coverage, sections, requirements);

    const withheld: RevisionAnalysis["withheld"] = [];
    const candidates = analysis.suggestions.filter((draft) => {
      const problem = structuralCheck(draft, sections, requirements);
      if (problem) withheld.push({ blockId: draft.blockId, reason: problem });
      return !problem;
    });
    // Checked in parallel; the stricter of the provider's verdict and the rule check wins.
    const verdicts = await Promise.all(
      candidates.map(async (draft) =>
        combinedGrounding(groundingResultSchema.parse(await provider.checkGrounding({ suggestion: draft, cvText: cvBody, sections: body })), draft.suggestedText, revision.cvText, sections),
      ),
    );
    const accepted = [];
    const seenBlocks = new Set<string>();
    for (const [i, draft] of candidates.entries()) {
      const grounding = verdicts[i];
      if (grounding.verdict === "unsupported") withheld.push({ blockId: draft.blockId, reason: grounding.reason });
      else if (seenBlocks.has(draft.blockId)) withheld.push({ blockId: draft.blockId, reason: "Overlaps another suggestion for the same line." });
      else {
        seenBlocks.add(draft.blockId);
        accepted.push({ draft, grounding });
      }
    }

    const meta = { mode: provider.mode, provider: provider.name, generatedAt: new Date().toISOString() };
    const stored: RevisionAnalysis = { coverage, formattingAdvice: analysis.formattingAdvice, withheld, ...meta };
    await prisma.$transaction([
      prisma.suggestion.createMany({
        data: accepted.map(({ draft, grounding }) => ({
          revisionId,
          blockId: draft.blockId,
          requirementIds: draft.requirementIds,
          originalText: draft.originalText,
          suggestedText: draft.suggestedText,
          reason: draft.reason,
          evidence: grounding.verifiedEvidence.length ? grounding.verifiedEvidence : draft.evidence,
          groundingStatus: grounding.verdict,
          groundingReason: grounding.reason,
          mode: provider.mode,
          provider: provider.name,
        })),
      }),
      prisma.inputRevision.update({ where: { id: revisionId }, data: { analysis: stored as object } }),
    ]);
    return { alreadyAnalysed: false, suggestions: accepted.length, withheld: withheld.length };
  });
}

export const decisionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["accept", "reject", "reset"]), revisionId: z.string() }),
  z.object({ action: z.enum(["saveDraft", "approveEdit"]), revisionId: z.string(), text: z.string().trim().min(1, "The edited text can't be empty.").max(5000) }),
]);

/** Record a user decision. No model call: decisions are server-owned state. */
export async function decideSuggestion(userId: string, applicationId: string, suggestionId: string, input: z.infer<typeof decisionSchema>) {
  const { revision } = await currentRevision(userId, applicationId, input.revisionId);
  return prisma.$transaction(async (tx) => {
    const s = await tx.suggestion.findFirst({ where: { id: suggestionId, revisionId: revision.id } });
    if (!s) throw notFound();
    const now = new Date();
    if (input.action === "reject") return tx.suggestion.update({ where: { id: s.id }, data: { status: "rejected", approvedText: null, decidedAt: now } });
    if (input.action === "reset") return tx.suggestion.update({ where: { id: s.id }, data: { status: "pending", approvedText: null, editedDraft: null, decidedAt: now } });
    if (input.action === "saveDraft") return tx.suggestion.update({ where: { id: s.id }, data: { editedDraft: input.text } });

    const approvedText = input.action === "approveEdit" ? input.text : s.suggestedText;
    if (input.action === "approveEdit") {
      const check = newFactCheck(approvedText, revision.cvText);
      const problems = [removedFacts(s.originalText, approvedText), check.verdict === "unsupported" ? check.reason : null].filter(Boolean);
      if (problems.length)
        throw new ApiError(422, "unsupported_edit", `${problems.join(" ")} Keep the details your CV states; if something new is true, add it to your CV in Step 1 first so it becomes part of your confirmed CV.`);
    }
    const others = await tx.suggestion.count({ where: { revisionId: revision.id, blockId: s.blockId, status: "accepted", id: { not: s.id } } });
    if (others) throw new ApiError(409, "conflict", "Another approved change already edits this line. Reset it first.");
    return tx.suggestion.update({
      where: { id: s.id },
      data: { status: "accepted", approvedText, ...(input.action === "approveEdit" ? { editedDraft: input.text } : {}), decidedAt: now },
    });
  });
}

/** Approved CV built only from server-held decisions on the current revision. */
export async function approvedCv(userId: string, applicationId: string) {
  const app = await getOwned(userId, applicationId);
  if (!app.currentRevisionId) throw new ApiError(409, "no_inputs", "Confirm your CV and job advert first.");
  const revision = await prisma.inputRevision.findUnique({ where: { id: app.currentRevisionId }, include: { suggestions: true } });
  if (!revision) throw notFound();
  const sections = revision.cvSections as CvSection[];
  try {
    const approved = applyApproved(sections, revision.suggestions);
    return { app, revision, approved, approvedText: renderCvText(approved) };
  } catch (err) {
    if (err instanceof MergeError) throw new ApiError(409, "conflict", err.message);
    throw err;
  }
}
