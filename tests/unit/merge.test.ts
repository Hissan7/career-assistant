import { describe, expect, it } from "vitest";
import { MergeError, applyApproved, approvedFingerprint } from "@/lib/documents/merge";
import { renderCvText, structureCv } from "@/lib/documents/structure";
import { fixture } from "../helpers";

const sections = structureCv(fixture("jane-doe-cv.txt"));
const base = { originalText: "", approvedText: null as string | null, status: "pending" };
const s = (id: string, blockId: string, originalText: string, status: string, approvedText: string | null) => ({ ...base, id, blockId, originalText, status, approvedText });

describe("applyApproved", () => {
  const decisions = [
    s("a", "projects-1", "Worked on", "accepted", "Developed"),
    s("r", "projects-2", "I was part of", "rejected", null),
    s("p", "projects-3", "Did", "pending", null),
  ];

  it("applies only accepted changes and leaves the original untouched", () => {
    const before = JSON.stringify(sections);
    const text = renderCvText(applyApproved(sections, decisions));
    expect(text).toContain("- Developed a group project");
    expect(text).toContain("- I was part of a team of four");
    expect(text).toContain("- Did a tutorial series");
    expect(JSON.stringify(sections)).toBe(before);
  });

  it("refuses overlapping approved changes to one line", () => {
    expect(() => applyApproved(sections, [...decisions, s("b", "projects-1", "group project", "accepted", "team project")])).toThrow(MergeError);
  });

  it("refuses stale changes whose original text no longer matches", () => {
    expect(() => applyApproved(sections, [s("x", "projects-1", "Built a robot", "accepted", "Developed")])).toThrow(MergeError);
  });

  it("treats $ in approved text literally", () => {
    const text = renderCvText(applyApproved(sections, [s("a", "projects-1", "Worked on", "accepted", "Built $& $1")]));
    expect(text).toContain("Built $& $1 a group project");
  });
});

describe("approvedFingerprint", () => {
  it("changes only when approved changes change", () => {
    const a = [s("a", "projects-1", "Worked on", "accepted", "Developed"), s("p", "projects-3", "Did", "pending", null)];
    expect(approvedFingerprint(a)).toBe(approvedFingerprint([...a].reverse()));
    expect(approvedFingerprint(a)).not.toBe(approvedFingerprint([s("a", "projects-1", "Worked on", "accepted", "Built")]));
    expect(approvedFingerprint([a[1]])).toBe(approvedFingerprint([]));
  });
});
