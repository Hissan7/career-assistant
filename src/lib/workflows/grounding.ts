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

/** Words that claim a level of skill or praise. New ones are claims, not rewording. The letter writer is told to avoid them too. */
export const CLAIM_WORD_LIST = [
  "proficient", "proficiency", "expert", "expertise", "extensive", "extensively", "advanced", "strong", "excellent", "exceptional", "outstanding", "skilled",
  "highly", "fluent", "senior", "multidisciplinary", "demonstrated", "innovative", "leading", "world-class", "renowned", "cutting-edge", "prestigious", "diverse",
  "national", "nationally", "international", "internationally", "global", "regional", "award-winning", "prize-winning", "winning", "won", "champion", "champions",
  "top", "best", "record", "record-breaking", "major", "significant", "successful", "successfully", "large-scale", "pioneering",
];
const CLAIM_WORDS = new RegExp(`^(${CLAIM_WORD_LIST.join("|")})$`, "i");

/** Number words, compared by value so "four" and "4" are the same fact. */
const NUMBER_WORDS = new Map(
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ").map((w, i) => [w, String(i)] as const),
);
for (const [w, n] of [["thirty", 30], ["forty", 40], ["fifty", 50], ["hundred", 100], ["thousand", 1000], ["dozen", 12]] as const) NUMBER_WORDS.set(w, String(n));
const norm = (w: string) => NUMBER_WORDS.get(w.toLowerCase()) ?? w.toLowerCase();

/** Initials of runs of capitalised words, so "Artificial Intelligence" in the CV allows "AI". */
function acronyms(text: string): string[] {
  return (text.match(/(?:[A-Z][a-z]+[ \t]+)+[A-Z][a-z]+/g) ?? []).flatMap((run) => {
    const initials = run.split(/\s+/).map((w) => w[0]).join("");
    // Every stretch of two or more words: "Studied Artificial Intelligence" gives SA, SAI and AI.
    const out: string[] = [];
    for (let i = 0; i < initials.length; i++) for (let j = i + 2; j <= initials.length; j++) out.push(initials.slice(i, j));
    return out;
  });
}

function words(text: string): string[] {
  // Numbers stop before trailing punctuation, so "2024." at the end of a sentence is the same fact as "2024".
  return text.match(/[A-Za-z][A-Za-z+#'-]*|\d+(?:[.,]\d+)*%?|[£$€%]/g) ?? [];
}

/** Sentence-initial capitals are not treated as names ("Finished a course…"). */
const lowerSentenceStarts = (text: string) => text.replace(/(^|[.!?;:]\s+|\n)([A-Z])(?=[a-z])/g, (_m, p: string, c: string) => p + c.toLowerCase());

/** Facts in the proposed text that the source doesn't state: numbers, qualifications, claim words, names and skills. */
function newFacts(proposed: string, sourceCv: string): string[] {
  const vocab = new Set([...words(sourceCv), ...acronyms(sourceCv)].map(norm));
  const fresh = [...new Set(words(lowerSentenceStarts(proposed)).filter((w) => !vocab.has(norm(w))))];
  const sourceSkills = new Set(skillsIn(sourceCv).map((s) => s.key));
  const facts = fresh.filter(
    (w) =>
      /[\d£$€%]/.test(w) || NUMBER_WORDS.has(w.toLowerCase()) || QUALIFICATION.test(w) || CLAIM_WORDS.test(w) || (/^[A-Z]/.test(w) && !ALLOWED_NEW_WORDS.has(w.toLowerCase())),
  );
  // A skill's label only when none of its words is already listed ("AWS", not "AWS, cloud platforms").
  const newSkills = skillsIn(proposed)
    .filter((s) => !sourceSkills.has(s.key) && !facts.some((w) => s.patterns.some((p) => p.test(w))))
    .map((s) => s.label);
  return [...new Set([...facts, ...newSkills])];
}

export function newFactCheck(proposed: string, sourceCv: string): GroundingResult {
  const unsupported = newFacts(proposed, sourceCv);
  if (unsupported.length) {
    return {
      verdict: "unsupported",
      reason: `Adds details not found in the CV: ${unsupported.join(", ")}.`,
      verifiedEvidence: [],
    };
  }
  const vocab = new Set([...words(sourceCv), ...acronyms(sourceCv)].map(norm));
  const fresh = [...new Set(words(lowerSentenceStarts(proposed)).filter((w) => !vocab.has(norm(w))))];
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

const GRADE = /\b\d:\d\b|\bfirst[- ]class\b|\b(?:distinction|merit|honours|gpa)\b/gi;
const INSTITUTION = /^(university|college|school|academy|institute|polytechnic)$/i;

/** Facts a rewrite of one CV line must keep: grades (2:1, GPA), numbers (digits or words) and dates, institutions,
 * and names (capitalised words mid-sentence: degrees, employers, months, First). */
function keyFacts(text: string): string[] {
  const rest = text.replace(/\b\d:\d\b/g, " "); // "2:1" is one fact, not the numbers 2 and 1
  const lowered = words(lowerSentenceStarts(rest)); // the same words, with sentence-initial capitals lowered
  const facts = words(rest).filter(
    (w, i) => /\d/.test(w) || NUMBER_WORDS.has(w.toLowerCase()) || INSTITUTION.test(w) || (/^[A-Z]/.test(lowered[i]) && w !== "I" && !ALLOWED_NEW_WORDS.has(w.toLowerCase())),
  );
  const seen = new Set<string>();
  return [...(text.match(GRADE) ?? []), ...facts].filter((f) => !seen.has(norm(f)) && seen.add(norm(f)));
}

const kind = (fact: string) =>
  /^(\d:\d|first|gpa|distinction|merit|honours)/i.test(fact) ? "grade" : /\d/.test(fact) || NUMBER_WORDS.has(fact.toLowerCase()) ? "number" : "name";

/** Details of the original line that the rewrite changes ("four" → "five") or drops, including skills it names. */
export function lineChanges(original: string, proposed: string): { changed: [string, string][]; removed: string[] } {
  const has = (text: string) => new Set([...words(text), ...(text.match(GRADE) ?? [])].map(norm));
  const inProposed = has(proposed);
  const inOriginal = has(original);
  const gained = keyFacts(proposed).filter((f) => !inOriginal.has(norm(f)));
  const changed: [string, string][] = [];
  const removed: string[] = [];
  for (const f of keyFacts(original).filter((x) => !inProposed.has(norm(x)))) {
    // A dropped detail replaced by a new one of the same kind (number, grade or name) is a change.
    const i = gained.findIndex((g) => kind(g) === kind(f));
    if (i >= 0) changed.push([f, gained.splice(i, 1)[0]]);
    else removed.push(f);
  }
  const keptSkills = new Set(skillsIn(proposed).map((k) => k.key));
  removed.push(...skillsIn(original).filter((k) => !keptSkills.has(k.key)).map((k) => k.label));
  return { changed, removed };
}

/** The changed and dropped details as a message, or null when the rewrite keeps them all. */
export function removedFacts(original: string, proposed: string): string | null {
  const { changed, removed } = lineChanges(original, proposed);
  const parts = [
    changed.length ? `Changes details from your CV: ${changed.map(([a, b]) => `${a} → ${b}`).join(", ")}.` : "",
    removed.length ? `Removes details from your CV: ${removed.join(", ")}.` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" ") : null;
}

/** Everything wrong with a user's edit of one line: details changed, dropped, or added that the CV doesn't state. Null when it's a safe rewording. */
export function editProblems(original: string, proposed: string, sourceCv: string): string | null {
  const replacements = new Set(lineChanges(original, proposed).changed.map(([, b]) => norm(b)));
  const added = newFacts(proposed, sourceCv).filter((f) => !replacements.has(norm(f))); // "five" is already reported as four → five
  const parts = [removedFacts(original, proposed), added.length ? `Adds details not found in the CV: ${added.join(", ")}.` : null].filter(Boolean);
  return parts.length ? parts.join(" ") : null;
}

const TRIVIAL_WORDS = new Set("a an the in of and to for on at with".split(" "));

/** Identifier and exact-span checks. Returns an error message, or null when the draft is structurally valid. */
export function structuralCheck(draft: SuggestionDraft, sections: CvSection[], requirements: Requirement[]): string | null {
  const blocks = new Map(allBlocks(sections).map((b) => [b.id, b.text]));
  const block = blocks.get(draft.blockId);
  if (block === undefined) return `Unknown block ${draft.blockId}.`;
  if (draft.blockId.startsWith("header-")) return "Contact details are not edited.";
  if (block.split(draft.originalText).length !== 2) return "Original text is not an exact, unique span of the block.";
  if (draft.suggestedText === draft.originalText) return "Suggestion does not change the text.";
  const significant = (t: string) => t.toLowerCase().match(/[a-z0-9+#]+/g)?.filter((w) => !TRIVIAL_WORDS.has(w)).join(" ") ?? "";
  if (significant(draft.suggestedText) === significant(draft.originalText)) return "Only adds or removes small words such as \"in\" or \"the\": too small to be worth reviewing.";
  const removed = removedFacts(draft.originalText, draft.suggestedText);
  if (removed) return removed;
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

const RANK = { not_evidenced: 0, partial: 1, evidenced: 2 } as const;

/** The rule-based evidence decision, shared by every step: a requirement's specific skills (from the lexicon, synonyms and
 * techniques included) each found in a CV line. Null when it names none, or none is found, so the analysis decides. */
export function ruleEvidence(req: Requirement, lines: { id: string; text: string }[]): Pick<Coverage, "status" | "evidence"> | null {
  const skills = skillsIn([req.text, ...req.keywords].join(" ")).filter((k) => !k.soft);
  const hits = skills.map((k) => lines.filter((l) => k.patterns.some((p) => p.test(l.text))));
  const found = hits.filter((h) => h.length).length;
  if (!found) return null;
  const evidence = [...new Map(hits.flat().map((l) => [l.id, { blockId: l.id, quote: l.text }])).values()].slice(0, 5);
  return { status: found === skills.length ? "evidenced" : "partial", evidence };
}

/** Keep only coverage the CV supports: one entry per known requirement, quotes copied exactly from non-header lines.
 * The rule-based decision is a floor, so a line the claim checks count as evidence (YOLO for computer vision) is never "not evidenced" here. */
export function checkedCoverage(proposed: Coverage[], sections: CvSection[], requirements: Requirement[]): Coverage[] {
  const lines = allBlocks(sections).filter((b) => b.sectionId !== "header");
  const blocks = new Map(lines.map((b) => [b.id, b.text]));
  return requirements.map((req) => {
    const c = proposed.find((x) => x.requirementId === req.id);
    let evidence = (c?.evidence ?? []).filter((e) => blocks.get(e.blockId)?.includes(e.quote)).slice(0, 5);
    // A claim of evidence with no valid quote is not evidence.
    let status = c && (evidence.length || c.status === "not_evidenced") ? c.status : "not_evidenced";
    const rule = ruleEvidence(req, lines);
    if (rule && RANK[rule.status] > RANK[status]) {
      status = rule.status;
      evidence = [...evidence, ...rule.evidence.filter((e) => !evidence.some((x) => x.blockId === e.blockId))].slice(0, 5);
    }
    const missingKeywords = status === "evidenced" ? [] : (c?.missingKeywords ?? req.keywords);
    return { requirementId: req.id, status, evidence, missingKeywords };
  });
}
