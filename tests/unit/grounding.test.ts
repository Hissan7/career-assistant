import { describe, expect, it } from "vitest";
import { extractRequirements, renderCvText, structureCv } from "@/lib/documents/structure";
import { CLAIM_WORD_LIST, checkedCoverage, combinedGrounding, editProblems, newFactCheck, removedFacts, structuralCheck } from "@/lib/workflows/grounding";
import { joinWrappedBullets } from "@/lib/documents/parse";
import { binaryFixture, fixture } from "../helpers";

const cv = fixture("jane-doe-cv.txt");
// A CV as a PDF reader returns it: wrapped bullets, YOLO and SVM wording, and a mixed-case skills heading.
const wrappedCv = joinWrappedBullets(binaryFixture("wrapped-cv.txt").toString("utf8"));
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
    expect(newFactCheck("Developed a memorable group project using Python", cv).verdict).toBe("uncertain");
  });

  it("treats new claims of skill level as unsupported, but allows acronyms of CV words", () => {
    expect(newFactCheck("Proficient in Python", cv).reason).toMatch(/proficient/i);
    expect(newFactCheck("Worked in a multidisciplinary team", cv).verdict).toBe("unsupported");
    expect(newFactCheck("Studied AI", "Studied Artificial Intelligence").verdict).not.toBe("unsupported");
    expect(newFactCheck("Used AWS", "Used Python").reason).toBe("Adds details not found in the CV: AWS.");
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

describe("newFactCheck numbers", () => {
  it("treats a number at the end of a sentence as the same fact, but still catches new numbers", () => {
    expect(newFactCheck("BSc in Artificial Intelligence, 2021 to 2024.", "BSc Artificial Intelligence, 2021 to 2024").verdict).not.toBe("unsupported");
    expect(newFactCheck("Improved speed by 3.5%.", "Improved speed").verdict).toBe("unsupported");
    expect(newFactCheck("Scored 1,200 points.", "Scored 1,200 points").verdict).not.toBe("unsupported");
  });
});

describe("combinedGrounding", () => {
  const sections = [{ id: "s1", title: "Experience", blocks: [{ id: "b1", text: "Worked on a Python data project", bullet: true }] }];
  const cv = "Worked on a Python data project";

  it("lets the rule check overrule a provider that misses an invented skill", () => {
    const r = combinedGrounding({ verdict: "supported", reason: "fine", verifiedEvidence: [] }, "Developed a Python and Kubernetes data project", cv, sections);
    expect(r.verdict).toBe("unsupported");
    expect(r.reason).toMatch(/Kubernetes/);
  });

  it("keeps a stricter provider verdict and drops evidence that does not quote the CV", () => {
    const r = combinedGrounding(
      { verdict: "uncertain", reason: "overstates", verifiedEvidence: [{ blockId: "b1", quote: "Python data project" }, { blockId: "b1", quote: "invented" }] },
      "Developed a Python data project",
      cv,
      sections,
    );
    expect([r.verdict, r.reason]).toEqual(["uncertain", "overstates"]);
    expect(r.verifiedEvidence).toEqual([{ blockId: "b1", quote: "Python data project" }]);
  });
});

describe("checkedCoverage", () => {
  const sections = [
    { id: "header", title: "", blocks: [{ id: "h1", text: "Jane Doe, Python expert", bullet: false }] },
    { id: "s1", title: "Experience", blocks: [{ id: "b1", text: "Built a Python tool", bullet: true }] },
  ];
  // Requirements the lexicon doesn't cover, so only the analysis's own evidence counts.
  const reqs = ["r1", "r2", "r3"].map((id) => ({ id, text: "Building tools", importance: "required" as const, keywords: ["tool"] }));

  it("keeps exact quotes, downgrades unsupported claims and fills in missing requirements", () => {
    const out = checkedCoverage(
      [
        { requirementId: "r1", status: "evidenced", evidence: [{ blockId: "b1", quote: "Python tool" }], missingKeywords: [] },
        { requirementId: "r2", status: "evidenced", evidence: [{ blockId: "h1", quote: "Jane Doe" }, { blockId: "b1", quote: "made up" }], missingKeywords: [] },
        { requirementId: "unknown", status: "evidenced", evidence: [], missingKeywords: [] },
      ],
      sections,
      reqs,
    );
    expect(out.map((c) => [c.requirementId, c.status, c.evidence.length])).toEqual([
      ["r1", "evidenced", 1],
      ["r2", "not_evidenced", 0], // the header is never evidence, and invented quotes don't count
      ["r3", "not_evidenced", 0],
    ]);
  });

  it("counts specific techniques as evidence of the broader skill, whatever the analysis said", () => {
    const cvSections = structureCv(wrappedCv);
    const req = (id: string, text: string) => ({ id, text, importance: "required" as const, keywords: [text.toLowerCase()] });
    const reqs = [req("cv", "Familiarity with computer vision"), req("ml", "Machine learning experience"), req("ros", "ROS 2")];
    const notEvidenced = reqs.map((r) => ({ requirementId: r.id, status: "not_evidenced" as const, evidence: [], missingKeywords: r.keywords }));
    const out = checkedCoverage(notEvidenced, cvSections, reqs);
    expect(out.map((c) => [c.requirementId, c.status])).toEqual([["cv", "evidenced"], ["ml", "evidenced"], ["ros", "not_evidenced"]]);
    expect(out[0].evidence[0].quote).toMatch(/^Built a real-time object detector with YOLOv11n .* precision on a test set$/); // the whole wrapped bullet
    expect(out[1].evidence.some((e) => /SVM, LDA and logistic regression/.test(e.quote))).toBe(true);
    expect(out[0].missingKeywords).toEqual([]);
  });
});

describe("claim checks recognise techniques as the broader skill", () => {
  const cvText = renderCvText(structureCv(wrappedCv));
  it("doesn't call machine learning or computer vision new when the CV shows SVM or YOLO", () => {
    expect(newFactCheck("Applied machine learning and computer vision to sensor data and road signs", cvText).reason).not.toMatch(/machine learning|computer vision/);
    expect(newFactCheck("Applied machine learning to sensor data", "Compared two data sets").reason).toMatch(/machine learning/);
  });

  it("tells the letter writer to avoid every claim word, including diverse", () => {
    expect(CLAIM_WORD_LIST).toEqual(expect.arrayContaining(["strong", "advanced", "demonstrated", "diverse"]));
    expect(newFactCheck("Ran lab sessions for diverse students", cvText).reason).toBe("Adds details not found in the CV: diverse.");
  });
});

describe("removedFacts", () => {
  const degree = "BSc Artificial Intelligence, King's College London, 2:1, 2021–2024";
  it.each([
    ["BSc Artificial Intelligence, King's College London, 2021–2024", "Removes details from your CV: 2:1."],
    ["BSc Artificial Intelligence, King's College London, First, 2021–2024", "Changes details from your CV: 2:1 → First."],
    ["BSc Artificial Intelligence, 2:1, 2021–2024", "Removes details from your CV: King's, College, London."],
    ["Artificial Intelligence degree, King's College London, 2:1, 2021–2024", "Removes details from your CV: BSc."],
    ["BSc Artificial Intelligence, King's College London, 2:1, 2021–2023", "Changes details from your CV: 2024 → 2023."],
  ])("flags dropped or changed details: %s", (text, message) => {
    expect(removedFacts(degree, text)).toBe(message);
  });

  describe("a user's edit of a CV line", () => {
    const line = "I was part of a team of four that built a line-following robot for a university competition";
    it.each([
      [line.replace("four", "five"), "Changes details from your CV: four → five."],
      [line.replace(" of four", ""), "Removes details from your CV: four."],
      [line.replace("for a university competition", "for a competition"), "Removes details from your CV: university."],
      [line.replace("university", "national university"), "Adds details not found in the CV: national."],
      [line.replace("a line-following", "an award-winning line-following"), "Adds details not found in the CV: award-winning."],
    ])("refuses: %s", (edit, message) => {
      expect(editProblems(line, edit, cv)).toBe(message);
    });

    it("allows rewording that keeps every detail, with four written as 4", () => {
      expect(editProblems(line, "Built a line-following robot for a university competition in a team of 4", cv)).toBeNull();
    });
  });

  it("allows rewording that keeps every detail", () => {
    expect(removedFacts(degree, "King's College London: BSc Artificial Intelligence (2:1), 2021–2024")).toBeNull();
    expect(removedFacts(draft.originalText, draft.suggestedText)).toBeNull();
  });

  it("withholds a suggestion that removes a detail", () => {
    const line = sections.flatMap((s) => s.blocks).find((b) => /2021 to 2024/.test(b.text))!;
    const problem = structuralCheck({ ...draft, blockId: line.id, originalText: line.text, suggestedText: line.text.replace(", 2021 to 2024", ""), evidence: [] }, sections, requirements);
    expect(problem).toBe("Removes details from your CV: 2021, 2024.");
  });
});
