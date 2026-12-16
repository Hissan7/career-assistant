import type { Coverage, CvSection, Requirement } from "@/lib/ai/schemas";
import { blockMentions, keywordsFor } from "@/lib/workflows/lexicon";

// Deterministic structuring of confirmed text. Block IDs are derived from the
// revision's own text, so they are stable for that revision and never come from a model.

const KNOWN_HEADINGS =
  /^(profile|personal (statement|profile)|summary|about me|education|(work |professional |relevant )?experience|employment( history)?|projects?|(technical |key )?skills|interests|achievements|awards|certifications?|volunteering|leadership|languages|publications|references|career (break|gap)|other)$/i;

export const BULLET = /^\s*(?:[-*•▪◦●○■□►➢–\uf0b7]|\d+[.)])\s+/;
/** Section nouns, so mixed-case headings such as "Skills & Languages" or "Relevant Experience" are found. */
const SECTION_WORD = /\b(skills|experience|education|projects|interests|achievements|awards|certifications|languages|publications|references|qualifications|activities|competencies|technologies|volunteering)\b/i;

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "section";
}

export function isHeading(line: string): boolean {
  const t = line.trim().replace(/:$/, "");
  if (!t || t.length > 40 || BULLET.test(line) || /[.,;:]/.test(t) || /\d/.test(t)) return false;
  if (KNOWN_HEADINGS.test(t)) return true;
  if (/[A-Z]/.test(t) && t === t.toUpperCase() && /^[A-Z &/-]+$/.test(t)) return true;
  // Title Case with a section noun ("Technical Skills & Languages"), but not a job title such as "Research Assistant".
  return SECTION_WORD.test(t) && t.split(/\s+/).length <= 5 && t.split(/\s+/).every((w) => /^[A-Z&/(]/.test(w) || /^(and|of|in|for|the)$/.test(w));
}

export function structureCv(text: string): CvSection[] {
  const sections: CvSection[] = [{ id: "header", title: "", blocks: [] }];
  const used = new Set(["header"]);
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    // Before the first section only known headings count, so a name in capitals stays in the protected header.
    if (isHeading(raw) && (sections.length > 1 || KNOWN_HEADINGS.test(raw.trim().replace(/:$/, "")))) {
      let id = slug(raw.trim().replace(/:$/, ""));
      while (used.has(id)) id += "-x";
      used.add(id);
      sections.push({ id, title: raw.trim().replace(/:$/, ""), blocks: [] });
      continue;
    }
    const section = sections[sections.length - 1];
    const bullet = BULLET.test(raw);
    section.blocks.push({
      id: `${section.id}-${section.blocks.length + 1}`,
      text: raw.replace(BULLET, "").trim(),
      bullet,
    });
  }
  return sections.filter((s) => s.blocks.length > 0 || s.id !== "header");
}

export function allBlocks(sections: CvSection[]) {
  return sections.flatMap((s) => s.blocks.map((b) => ({ ...b, sectionId: s.id, sectionTitle: s.title })));
}

/** Rebuild plain CV text from sections, optionally replacing block text by ID. */
export function renderCvText(sections: CvSection[], replacements: Map<string, string> = new Map()): string {
  return sections
    .map((s) => {
      const lines = s.blocks.map((b) => `${b.bullet ? "- " : ""}${replacements.get(b.id) ?? b.text}`);
      return (s.title ? [s.title.toUpperCase(), ...lines] : lines).join("\n");
    })
    .join("\n\n");
}

const REQUIRED_HEADING = /(essential|required|requirements|must have|minimum|what we('re| are) looking for|you will have|about you)/i;
const PREFERRED_HEADING = /(desirable|preferred|nice to have|bonus|advantage|plus)/i;

export function extractRequirements(advert: string): Requirement[] {
  const requirements: Requirement[] = [];
  const used = new Set<string>();
  let importance: Requirement["importance"] = "unknown";

  const add = (text: string, imp: Requirement["importance"]) => {
    const keywords = keywordsFor(text);
    let id = slug(keywords[0] ?? text);
    while (used.has(id)) id += "-x";
    used.add(id);
    requirements.push({ id, text: text.slice(0, 300), importance: imp, keywords });
  };

  for (const raw of advert.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (!BULLET.test(raw)) {
      if (line.length <= 60) {
        if (PREFERRED_HEADING.test(line)) importance = "preferred";
        else if (REQUIRED_HEADING.test(line)) importance = "required";
        else importance = "unknown";
      }
      continue;
    }
    if (importance === "unknown" && !/(experience|knowledge|skill|degree|ability|understanding|familiar|proficien)/i.test(line)) continue;
    const text = line.replace(BULLET, "");
    const inline = /\((preferred|desirable|nice to have)\)/i.test(text) ? "preferred" : importance;
    add(text, inline);
  }
  return requirements;
}

export function computeCoverage(sections: CvSection[], requirements: Requirement[]): Coverage[] {
  // The header holds name and contact details; it is never used as evidence.
  const blocks = allBlocks(sections).filter((b) => b.sectionId !== "header");
  return requirements.map((req) => {
    const evidence: Coverage["evidence"] = [];
    const missingKeywords: string[] = [];
    for (const kw of req.keywords) {
      const hits = blocks.filter((b) => blockMentions(b.text, kw));
      if (!hits.length) missingKeywords.push(kw);
      for (const b of hits) if (!evidence.some((e) => e.blockId === b.id)) evidence.push({ blockId: b.id, quote: b.text });
    }
    const status =
      req.keywords.length === 0 || missingKeywords.length === req.keywords.length
        ? "not_evidenced"
        : missingKeywords.length
          ? "partial"
          : "evidenced";
    return { requirementId: req.id, status, evidence: evidence.slice(0, 5), missingKeywords };
  });
}
