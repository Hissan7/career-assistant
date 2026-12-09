import { describe, expect, it } from "vitest";
import { structureCv, extractRequirements } from "@/lib/documents/structure";
import { newFactCheck, structuralCheck } from "@/lib/workflows/grounding";
import { fixture } from "../helpers";

const cv = fixture("jane-doe-cv.txt");
const sections = structureCv(cv);
const requirements = extractRequirements(fixture("example-robotics-advert.txt"));
const original = "Worked on a group project using python and machine learning to classify plant images";
const draft = {
  blockId: "projects-1",
  requirementIds: ["python"],
  originalText: original,
  suggestedText: "Developed a group project using Python and machine learning to classify plant images",
  reason: "Clearer verb.",
  evidence: [{ blockId: "projects-1", quote: original }],
};

describe("newFactCheck", () => {
  it("accepts rewording of existing facts", () => {
    expect(newFactCheck(draft.suggestedText, cv).verdict).toBe("supported");
  });

  it.each([
    ["Developed a group project that improved accuracy by 40%", "40%"],
    ["Completed a PhD in machine learning", "PhD"],
    ["Developed a group project using C++", "C++"],
    ["Developed a group project at Google", "Google"],
  ])("flags invented details: %s", (text, term) => {
    const r = newFactCheck(text, cv);
    expect(r.verdict).toBe("unsupported");
    expect(r.reason).toContain(term);
  });

  it("does not mistake a sentence-initial verb for a name", () => {
    expect(newFactCheck("Finished a group project using Python", cv).verdict).not.toBe("unsupported");
  });

  it("marks unfamiliar wording as uncertain rather than verified", () => {
    expect(newFactCheck("Developed an innovative group project using Python", cv).verdict).toBe("uncertain");
  });
});

describe("structuralCheck", () => {
  it("accepts a valid draft", () => {
    expect(structuralCheck(draft, sections, requirements)).toBeNull();
  });

  it.each([
    ["unknown block", { blockId: "projects-99" }],
    ["inexact span", { originalText: "Worked on a Python project" }],
    ["unknown requirement", { requirementIds: ["phd"] }],
    ["unmatched evidence", { evidence: [{ blockId: "projects-1", quote: "Led a team of 20" }] }],
    ["contact details", { blockId: "header-2", originalText: "London, UK", evidence: [{ blockId: "header-2", quote: "London, UK" }] }],
    ["no change", { suggestedText: original }],
  ])("rejects %s", (_name, patch) => {
    expect(structuralCheck({ ...draft, ...patch }, sections, requirements)).not.toBeNull();
  });
});
