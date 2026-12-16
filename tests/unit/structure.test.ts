import { describe, expect, it } from "vitest";
import { computeCoverage, extractRequirements, renderCvText, structureCv } from "@/lib/documents/structure";
import { fixture } from "../helpers";

describe("structureCv", () => {
  const sections = structureCv(fixture("jane-doe-cv.txt"));

  it("splits headings into sections with stable block IDs", () => {
    expect(sections.map((s) => s.id)).toEqual(["header", "profile", "education", "experience", "career-break", "projects", "skills"]);
    const projects = sections.find((s) => s.id === "projects")!;
    expect(projects.blocks.map((b) => b.id)).toEqual(["projects-1", "projects-2", "projects-3"]);
    expect(projects.blocks[0]).toMatchObject({ bullet: true, text: "Worked on a group project using python and machine learning to classify plant images" });
    expect(structureCv(fixture("jane-doe-cv.txt"))).toEqual(sections);
  });

  it("keeps a name written in capitals and the contact line in the protected header", () => {
    const s = structureCv("JANE DOE\njane@example.com | 07700 900000\nEDUCATION\nBSc Computer Science\nRESEARCH PROJECTS\nRobot arm");
    expect(s.map((x) => [x.id, x.blocks.map((b) => b.id)])).toEqual([
      ["header", ["header-1", "header-2"]],
      ["education", ["education-1"]],
      ["research-projects", ["research-projects-1"]],
    ]);
  });

  it("finds mixed-case section headings but not job titles or labelled lines", () => {
    const s = structureCv("EDUCATION\nBSc Physics\nRelevant Experience\nResearch Assistant\nWorked in a lab\nSkills & Languages\nLanguages: Python, C++");
    expect(s.map((x) => [x.title, x.blocks.map((b) => b.text)])).toEqual([
      ["EDUCATION", ["BSc Physics"]],
      ["Relevant Experience", ["Research Assistant", "Worked in a lab"]],
      ["Skills & Languages", ["Languages: Python, C++"]],
    ]);
  });

  it("round-trips text through renderCvText", () => {
    const text = renderCvText(sections);
    expect(text).toContain("PROJECTS\n- Worked on a group project");
    expect(structureCv(text)).toEqual(sections);
  });
});

describe("extractRequirements", () => {
  it("distinguishes essential and desirable requirements", () => {
    const reqs = extractRequirements(fixture("example-robotics-advert.txt"));
    const byId = Object.fromEntries(reqs.map((r) => [r.id, r.importance]));
    expect(byId).toEqual({ degree: "required", python: "required", "machine-learning": "required", teamwork: "required", cpp: "required", "ros-2": "preferred", "computer-vision": "preferred" });
  });

  it("returns nothing for an advert without requirements rather than guessing", () => {
    expect(extractRequirements("We are a friendly company.\nApply now.")).toEqual([]);
  });
});

describe("computeCoverage", () => {
  it("labels evidenced and not evidenced requirements and never uses contact details", () => {
    const sections = structureCv(fixture("jane-doe-cv.txt"));
    const reqs = extractRequirements(fixture("example-robotics-advert.txt"));
    const cov = Object.fromEntries(computeCoverage(sections, reqs).map((c) => [c.requirementId, c]));
    expect(cov.python.status).toBe("evidenced");
    expect(cov.cpp.status).toBe("not_evidenced");
    expect(cov["ros-2"].status).toBe("not_evidenced");
    expect(Object.values(cov).flatMap((c) => c.evidence).some((e) => e.blockId.startsWith("header"))).toBe(false);
  });
});
