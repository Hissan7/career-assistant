import type { Coverage, CvSection, GroundingResult, Requirement, SuggestionDraft } from "@/lib/ai/schemas";
import { allBlocks } from "@/lib/documents/structure";
import { skillsIn } from "@/lib/workflows/lexicon";

// Deterministic grounding rules. They catch invented numbers, skills, qualifications
// and names; they cannot prove that a rewrite means the same thing, so the UI still
// asks the user to verify every suggestion.

/** Rewording that does not add a new fact (action verbs and connectives). */
const ALLOWED_NEW_WORDS = new Set(
  "developed contributed completed collaborated responsible organised organized delivered supported built applied used using created designed implemented worked as part member of to in and with the a an for on by while including".split(
    " ",
  ),
);
const QUALIFICATION = /\b(phd|doctorate|dphil|msc|mba|ma|meng|beng|bsc|certified|certificate|certification|award(ed)?|first[- ]class|distinction|honours|chartered|professor|lecturer)\b/i;

function words(text: string): string[] {
  // Numbers stop before trailing punctuation, so "2024." at the end of a sentence is the same fact as "2024".
  return text.match(/[A-Za-z][A-Za-z+#'-]*|\d+(?:[.,]\d+)*%?|[£$€%]/g) ?? [];
}

export function newFactCheck(proposed: string, sourceCv: string): GroundingResult {
  const vocab = new Set(words(sourceCv).map((w) => w.toLowerCase()));
  // Sentence-initial capitals are not treated as names ("Finished a course…").
  const body = proposed.replace(/(^|[.!?;:]\s+|\n)([A-Z])(?=[a-z])/g, (_m, p: string, c: string) => p + c.toLowerCase());
  const fresh = [...new Set(words(body).filter((w) => !vocab.has(w.toLowerCase())))];
  const sourceSkills = new Set(skillsIn(sourceCv).map((s) => s.key));
  const newSkills = skillsIn(proposed).filter((s) => !sourceSkills.has(s.key)).map((s) => s.label);

  const facts = fresh.filter(
    (w) => /[\d£$€%]/.test(w) || QUALIFICATION.test(w) || (/^[A-Z]/.test(w) && !ALLOWED_NEW_WORDS.has(w.toLowerCase())),
  );
  const unsupported = [...new Set([...facts, ...newSkills])];
  if (unsupported.length) {
    return {
      verdict: "unsupported",
      reason: `Adds details not found in the CV: ${unsupported.join(", ")}.`,
      verifiedEvidence: [],
    };
  }
  const unknownWording = fresh.filter((w) => !ALLOWED_NEW_WORDS.has(w.toLowerCase()));
  if (unknownWording.length) {
    return {
      verdict: "uncertain",
      reason: `Uses wording not found in the CV (${unknownWording.slice(0, 5).join(", ")}); check the meaning is still accurate.`,
      verifiedEvidence: [],
    };
  }
  return { verdict: "supported", reason: "Only rewords text already in the CV; no new facts detected.", verifiedEvidence: [] };
}

/** Identifier and exact-span checks. Returns an error message, or null when the draft is structurally valid. */
export function structuralCheck(draft: SuggestionDraft, sections: CvSection[], requirements: Requirement[]): string | null {
  const blocks = new Map(allBlocks(sections).map((b) => [b.id, b.text]));
  const block = blocks.get(draft.blockId);
  if (block === undefined) return `Unknown block ${draft.blockId}.`;
  if (draft.blockId.startsWith("header-")) return "Contact details are not edited.";
  if (block.split(draft.originalText).length !== 2) return "Original text is not an exact, unique span of the block.";
  if (draft.suggestedText === draft.originalText) return "Suggestion does not change the text.";
  const reqIds = new Set(requirements.map((r) => r.id));
  if (draft.requirementIds.some((r) => !reqIds.has(r))) return "Refers to an unknown job requirement.";
  for (const e of draft.evidence) {
    const text = blocks.get(e.blockId);
    if (text === undefined || !text.includes(e.quote)) return "Evidence quote does not match the CV exactly.";
  }
  return null;
}

const STRICTNESS: Record<GroundingResult["verdict"], number> = { supported: 0, uncertain: 1, unsupported: 2 };

/** Combine the provider's verdict with the rule check: the stricter one wins, and evidence must quote the CV exactly. */
export function combinedGrounding(fromProvider: GroundingResult, suggestedText: string, sourceCv: string, sections: CvSection[]): GroundingResult {
  const rules = newFactCheck(suggestedText, sourceCv);
  const winner = STRICTNESS[rules.verdict] > STRICTNESS[fromProvider.verdict] ? rules : fromProvider;
  const blocks = new Map(allBlocks(sections).map((b) => [b.id, b.text]));
  return {
    verdict: winner.verdict,
    reason: winner.reason,
    verifiedEvidence: fromProvider.verifiedEvidence.filter((e) => blocks.get(e.blockId)?.includes(e.quote)),
  };
}

/** Keep only coverage the CV supports: one entry per known requirement, quotes copied exactly from non-header lines. */
export function checkedCoverage(proposed: Coverage[], sections: CvSection[], requirements: Requirement[]): Coverage[] {
  const blocks = new Map(allBlocks(sections).filter((b) => b.sectionId !== "header").map((b) => [b.id, b.text]));
  return requirements.map((req) => {
    const c = proposed.find((x) => x.requirementId === req.id);
    const evidence = (c?.evidence ?? []).filter((e) => blocks.get(e.blockId)?.includes(e.quote)).slice(0, 5);
    // A claim of evidence with no valid quote is not evidence.
    const status = c && (evidence.length || c.status === "not_evidenced") ? c.status : "not_evidenced";
    return { requirementId: req.id, status, evidence, missingKeywords: c?.missingKeywords ?? req.keywords };
  });
}
