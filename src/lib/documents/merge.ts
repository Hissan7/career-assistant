import type { CvSection } from "@/lib/ai/schemas";
import { allBlocks } from "@/lib/documents/structure";

// Approved-only merge. The original sections are never mutated; pending, rejected and
// draft-only suggestions are ignored. Each accepted change must still match its
// original span exactly, and only one change per block is allowed.

export interface DecisionLike {
  id: string;
  blockId: string;
  originalText: string;
  status: string;
  approvedText: string | null;
}

export class MergeError extends Error {}

export function approvedReplacements(sections: CvSection[], suggestions: DecisionLike[]): Map<string, string> {
  const blocks = new Map(allBlocks(sections).map((b) => [b.id, b.text]));
  const out = new Map<string, string>();
  for (const s of suggestions) {
    if (s.status !== "accepted" || s.approvedText === null) continue;
    const text = blocks.get(s.blockId);
    if (text === undefined || text.split(s.originalText).length !== 2)
      throw new MergeError(`Suggestion ${s.id} no longer matches the CV text.`);
    if (out.has(s.blockId)) throw new MergeError(`More than one approved change targets the same line (${s.blockId}).`);
    const approved = s.approvedText;
    out.set(s.blockId, text.replace(s.originalText, () => approved));
  }
  return out;
}

export function applyApproved(sections: CvSection[], suggestions: DecisionLike[]): CvSection[] {
  const replacements = approvedReplacements(sections, suggestions);
  return sections.map((s) => ({ ...s, blocks: s.blocks.map((b) => ({ ...b, text: replacements.get(b.id) ?? b.text })) }));
}

/** Identifies the set of approved changes, so outputs built from an older set can be flagged stale. */
export function approvedFingerprint(suggestions: DecisionLike[]): string {
  const parts = suggestions
    .filter((s) => s.status === "accepted" && s.approvedText !== null)
    .map((s) => `${s.id}:${s.approvedText}`)
    .sort();
  // Change-detection key, not a security hash; kept dependency-free so the browser preview can share this module.
  let h = 5381;
  for (const ch of parts.join("\n")) h = (h * 33 + ch.codePointAt(0)!) >>> 0;
  return `${parts.length}-${h.toString(16)}`;
}
