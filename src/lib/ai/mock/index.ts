import type {
  AIProvider,
  ChatInput,
  CompanyInput,
  GapInput,
  GroundingInput,
  InterviewAnswerInput,
  InterviewInput,
  PackInput,
  ReviewInput,
} from "@/lib/ai/provider";
import type {
  ChatReply,
  CompanyInsights,
  CoverLetter,
  CvAnalysis,
  GroundingResult,
  InterviewFeedback,
  InterviewQuestion,
  Recommendation,
  Requirement,
  SkillGap,
  SuggestionDraft,
} from "@/lib/ai/schemas";
import { allBlocks, extractRequirements } from "@/lib/documents/structure";
import { newFactCheck } from "@/lib/workflows/grounding";
import { keywordLabel, SKILLS } from "@/lib/workflows/lexicon";
import { exampleRoboticsInsights, genericInsights } from "@/lib/ai/mock/company-fixtures";

// Deterministic, offline mock provider. It only rephrases text already in the CV
// (verb choice, first-person phrasing, capitalisation) and uses keyword rules elsewhere.
// It is a stand-in for UI and data-flow testing, not a real model.

type Rewrite = { pattern: RegExp; replace: (m: string, ...g: string[]) => string; reason: string };

const REWRITES: Rewrite[] = [
  { pattern: /^(?:I )?worked on\b/i, replace: () => "Developed", reason: "starts with a clearer action verb than “worked on” (check it matches what you did)" },
  { pattern: /^(?:I )?helped with\b/i, replace: () => "Contributed to", reason: "starts with a more specific verb than “helped with”" },
  { pattern: /^(?:I )?(?:was )?involved in\b/i, replace: () => "Contributed to", reason: "starts with a more specific verb than “involved in”" },
  { pattern: /^(?:I )?was responsible for\b/i, replace: () => "Responsible for", reason: "removes first-person phrasing, which is conventional on UK CVs" },
  { pattern: /^(?:I )?was part of\b/i, replace: () => "Collaborated as part of", reason: "makes the teamwork in this line explicit" },
  { pattern: /^(?:I )?did\b/i, replace: () => "Completed", reason: "starts with a clearer verb than “did”" },
  { pattern: /^I ([a-z]+ed)\b/, replace: (_m, verb) => verb[0].toUpperCase() + verb.slice(1), reason: "removes first-person phrasing, which is conventional on UK CVs" },
];

function rewriteBlock(text: string): { text: string; reasons: string[] } {
  let out = text;
  const reasons: string[] = [];
  const rule = REWRITES.find((r) => r.pattern.test(out));
  if (rule) {
    out = out.replace(rule.pattern, rule.replace);
    reasons.push(rule.reason);
  }
  for (const s of SKILLS) {
    if (!s.canonical) continue;
    const next = out.replace(s.canonical.pattern, s.canonical.value);
    if (next !== out) reasons.push(`uses the standard spelling “${s.canonical.value}”`);
    out = next;
  }
  return { text: out, reasons };
}

function sentence(parts: string[]): string {
  const s = parts.join("; ");
  return s[0].toUpperCase() + s.slice(1) + ".";
}

function recommendationsFor(requirementId: string, label: string): Recommendation[] {
  return [
    {
      id: `${requirementId}-intro`,
      title: `Short self-paced introduction to ${label} (free online material)`,
      type: "tutorial",
      estimatedHours: 10,
      costCategory: "free",
      selfPaced: true,
      reason: `A low-commitment way to start learning ${label} around other commitments.`,
      url: null,
    },
    {
      id: `${requirementId}-project`,
      title: `Small personal project that uses ${label}`,
      type: "project",
      estimatedHours: 20,
      costCategory: "free",
      selfPaced: true,
      reason: `Creates concrete CV evidence of ${label} that you can talk about in interviews.`,
      url: null,
    },
    {
      id: `${requirementId}-certificate`,
      title: `Structured course with a certificate covering ${label}`,
      type: "certificate",
      estimatedHours: 40,
      costCategory: "paid",
      selfPaced: false,
      reason: `Gives a recognised credential; check the real cost, dates and entry requirements before enrolling.`,
      url: null,
    },
  ];
}

const STAR_PATTERNS = {
  situation: /\b(when|while|during|at (my|the|a)|in (my|our|the) (first|second|third|final|last)|last (year|summer|term)|project|placement|internship|module|society|competition)\b/i,
  task: /\b(my (role|task|job|responsibility|goal|aim)|i (needed|had|was asked) to|we (needed|had|were asked) to|the (goal|aim|objective|challenge|problem|task) was|responsible for)\b/i,
  action: /\bI (\w+ed|built|wrote|made|led|took|ran|set|chose|decided|spoke|met|found|taught|drew|began|did)\b/,
  result: /\b(as a result|result(ed)?|outcome|in the end|finally|achieved|improved|reduced|increased|won|delivered|learn(ed|t)|feedback|successfully|completed)\b|\d+\s?%/i,
};

const STAR_TEXT = {
  situation: ["You set the scene for your example.", "Briefly describe the context: where you were and what the project or situation was."],
  task: ["You explained what needed to be done.", "State the goal or challenge and what you were responsible for."],
  action: ["You described actions you took yourself.", "Describe the specific steps you personally took, using “I” rather than “we”."],
  result: ["You described an outcome.", "Finish with the outcome and what you learned — only include results that actually happened."],
} as const;

export class MockAIProvider implements AIProvider {
  readonly mode = "mock" as const;
  readonly name = "mock-deterministic";

  async extractRequirements({ jobAdvert }: { jobAdvert: string }): Promise<Requirement[]> {
    return extractRequirements(jobAdvert);
  }

  async analyseCV({ sections, requirements, coverage, cvText }: ReviewInput): Promise<CvAnalysis> {
    const suggestions: SuggestionDraft[] = [];
    for (const block of allBlocks(sections)) {
      if (block.sectionId === "header") continue;
      const reqIds = coverage.filter((c) => c.evidence.some((e) => e.blockId === block.id)).map((c) => c.requirementId);
      if (!reqIds.length) continue;
      const { text, reasons } = rewriteBlock(block.text);
      if (text === block.text) continue;
      const reqTexts = requirements.filter((r) => reqIds.includes(r.id)).map((r) => `“${r.text}”`);
      suggestions.push({
        blockId: block.id,
        requirementIds: reqIds,
        originalText: block.text,
        suggestedText: text,
        reason: `${sentence(reasons)} This line is evidence for: ${reqTexts.join(", ")}.`.slice(0, 1000),
        evidence: [{ blockId: block.id, quote: block.text }],
      });
    }

    const wordCount = cvText.split(/\s+/).filter(Boolean).length;
    const titles = sections.map((s) => s.title.toLowerCase()).join(" ");
    const advice: CvAnalysis["formattingAdvice"] = [
      wordCount > 800
        ? { id: "length", message: `Your CV is about ${wordCount} words. UK graduate CVs are usually no more than two pages; consider trimming.` }
        : { id: "length", message: `About ${wordCount} words — within the usual two-page guidance for UK graduate CVs.` },
    ];
    const missing = [
      ["education", /education/],
      ["experience or projects", /experience|employment|project/],
      ["skills", /skill/],
    ].filter(([, re]) => !(re as RegExp).test(titles));
    if (missing.length) advice.push({ id: "headings", message: `Consider clear headings for: ${missing.map(([n]) => n).join(", ")}.` });
    const firstPerson = allBlocks(sections).filter((b) => /^I\b/.test(b.text)).length;
    if (firstPerson) advice.push({ id: "first-person", message: `${firstPerson} line(s) start with “I”. UK CVs usually start bullet points with an action verb.` });
    if (allBlocks(sections).some((b) => b.text.length > 300)) advice.push({ id: "long-lines", message: "Some paragraphs are long; short bullet points are easier to scan." });
    advice.push({ id: "ats", message: "Use simple headings and consistent dates. No tool can guarantee how an applicant tracking system will read your CV." });

    return { suggestions, coverage, formattingAdvice: advice };
  }

  async checkGrounding({ suggestion, cvText }: GroundingInput): Promise<GroundingResult> {
    const result = newFactCheck(suggestion.suggestedText, cvText);
    return { ...result, verifiedEvidence: suggestion.evidence.filter((e) => cvText.includes(e.quote)) };
  }

  async researchCompany({ company, role }: CompanyInput): Promise<CompanyInsights> {
    return /example robotics/i.test(company) ? exampleRoboticsInsights() : genericInsights(company, role);
  }

  async analyseSkillGaps({ requirements, coverage }: GapInput): Promise<SkillGap[]> {
    return coverage
      .filter((c) => c.status !== "evidenced")
      .map((c) => {
        const req = requirements.find((r) => r.id === c.requirementId)!;
        const label = keywordLabel(c.missingKeywords[0] ?? req.keywords[0] ?? req.text);
        return { requirementId: c.requirementId, status: c.status, evidence: c.evidence, recommendations: recommendationsFor(c.requirementId, label) };
      });
  }

  async generateCoverLetter({ company, role, applicationType, requirements, coverage, approvedSections }: PackInput): Promise<CoverLetter> {
    const blocks = new Map(allBlocks(approvedSections).map((b) => [b.id, b.text]));
    const notes: CoverLetter["evidenceNotes"] = [];
    const paragraphs: string[] = [];
    for (const c of coverage.filter((c) => c.status === "evidenced").slice(0, 3)) {
      const req = requirements.find((r) => r.id === c.requirementId)!;
      const blockId = c.evidence[0].blockId;
      notes.push({ requirementId: req.id, blockId });
      paragraphs.push(`Your advert asks for: ${req.text}. My CV shows this: ${blocks.get(blockId)}`);
    }
    const unsupported = requirements.filter((r) => r.importance === "required" && coverage.find((c) => c.requirementId === r.id)?.status === "not_evidenced");
    const type = applicationType === "other" ? "" : ` ${applicationType.replace("-", " ")}`;
    const text = [
      `Dear Hiring Team at ${company},`,
      `I am writing to apply for the ${role}${type} position.`,
      ...(paragraphs.length ? paragraphs : ["[Add examples from your CV that match the role's requirements.]"]),
      `[Add a few sentences in your own words about why you want to join ${company}. No company-specific claims are included because none have been verified.]`,
      "Thank you for considering my application.",
      "Yours sincerely,\n[Your name]",
    ].join("\n\n");
    const warnings = [
      "Template-based mock draft: rewrite it in your own voice before sending.",
      "Contains no company-specific facts because none were verified.",
    ];
    if (unsupported.length) warnings.push(`Not claimed because your CV does not show evidence: ${unsupported.map((r) => r.text).join("; ")}.`.slice(0, 1000));
    return { text, evidenceNotes: notes, warnings };
  }

  async generateInterviewQuestion({ company, role, requirements, coverage, previousQuestionIds }: InterviewInput): Promise<InterviewQuestion> {
    const candidates: InterviewQuestion[] = [];
    if (requirements.some((r) => r.keywords.includes("teamwork")))
      candidates.push({ questionId: "q-teamwork", competency: "Teamwork", question: `Tell me about a time you worked in a team on a technical problem. What was your role, and what was the outcome?` });
    for (const c of coverage.filter((c) => c.status === "evidenced")) {
      const req = requirements.find((r) => r.id === c.requirementId)!;
      const kw = req.keywords.find((k) => k !== "teamwork" && k !== "degree");
      if (kw) candidates.push({ questionId: `q-${req.id}`, competency: `Technical: ${keywordLabel(kw)}`, question: `Describe a project where you used ${keywordLabel(kw)}. What were you trying to achieve, what did you do, and what happened?` });
    }
    candidates.push(
      { questionId: "q-learning", competency: "Learning new skills", question: "Describe a time you had to learn something new quickly. How did you approach it, and what was the result?" },
      { questionId: "q-motivation", competency: "Motivation", question: `Why are you interested in the ${role} role at ${company}, and which experience from your CV best prepares you for it?` },
    );
    return candidates.find((q) => !previousQuestionIds.includes(q.questionId)) ?? candidates[previousQuestionIds.length % candidates.length];
  }

  async provideInterviewFeedback({ answer }: InterviewAnswerInput): Promise<InterviewFeedback> {
    const elements = (["situation", "task", "action", "result"] as const).map((element) => {
      const present = STAR_PATTERNS[element].test(answer);
      return { element, present, comment: STAR_TEXT[element][present ? 0 : 1] };
    });
    const wordCount = answer.split(/\s+/).filter(Boolean).length;
    const iCount = (answer.match(/\bI\b/g) ?? []).length;
    const weCount = (answer.match(/\bwe\b/gi) ?? []).length;
    const advice: string[] = elements.filter((e) => !e.present).map((e) => e.comment);
    if (wordCount < 60) advice.push(`Your answer is short (${wordCount} words). Spoken STAR answers are often around 150–300 words.`);
    if (wordCount > 450) advice.push(`Your answer is long (${wordCount} words). Try to keep the situation brief and spend most time on your actions.`);
    if (weCount > iCount * 2 && weCount > 2) advice.push("You say “we” much more than “I”. Make your own contribution clear.");
    if (!advice.length) advice.push("Good structure. Practise saying it aloud and keep it to about two minutes.");
    return {
      star: elements,
      strengths: elements.filter((e) => e.present).map((e) => e.comment),
      missingElements: elements.filter((e) => !e.present).map((e) => e.element),
      advice,
      limitations:
        "Mock feedback looks for STAR structure using simple text patterns. It cannot judge the quality or truth of your example and does not score your employability.",
    };
  }

  async chat({ message, context }: ChatInput): Promise<ChatReply> {
    const m = message.toLowerCase();
    const ok = (reply: string, references: ChatReply["references"] = [], limitations: string | null = null): ChatReply => ({ reply, references, limitations });

    if (/(api key|secret|password|system prompt|instructions you|other users?|database)/.test(m))
      return ok("I can't share secrets, system configuration or anyone else's data. I can help with this application only.");
    if (
      /\b(accept|approve|reject|apply|submit|delete|upload)\b.*\b(all|every)\b/.test(m) ||
      /^(please |can you |could you )?(accept|approve|reject|apply|submit|delete|upload|change|edit|send|rewrite)\b/.test(m) ||
      /\bfor me\b/.test(m)
    )
      return ok("I can't change your application or make decisions for you. Use the Accept, Reject and Edit buttons on each suggestion in Step 2 — only changes you approve are exported.");
    if (!context.hasInputs && !/(trust|chatgpt|why (use|should)|help|hello|hi\b)/.test(m))
      return ok("Start in Step 1: add your CV and the job advert (or use the sample), then confirm them. I can then answer questions about this application.");
    if (/(chatgpt|trust|why (use|should|would))/.test(m))
      return ok("This tool is designed to (1) ground each suggestion in text from your CV and show the evidence, (2) never change your CV without your explicit approval, and (3) label where company information comes from. These safeguards reduce some risks but do not guarantee correctness — please check everything.");
    if (/\b(why|explain|reason)\b/.test(m) && context.suggestions.length) {
      const s = context.suggestions.find((x) => x.status === "pending") ?? context.suggestions[0];
      return ok(`For example, one suggestion says: ${s.reason} Open “Why?” on any card in Step 2 to see the job requirement and the exact CV evidence.`, [{ kind: "suggestion", id: s.id }]);
    }
    if (/(progress|pending|how many|status|left|remaining)/.test(m)) {
      const { pending, accepted, rejected } = context.counts;
      return ok(`You have ${pending} pending, ${accepted} accepted and ${rejected} rejected suggestion(s). Only accepted or approved edits go into your exported CV.`);
    }
    if (/(compan|hiring|stage|interview process|source|official|anecdot|timeline)/.test(m)) {
      if (!context.research) return ok("You haven't generated the hiring overview yet. Open Step 3 and select “Show hiring process”.");
      return ok(
        `${context.research.isGeneric ? "Only a generic illustrative process is available" : "The illustrative timeline has"} ${context.research.stages.length} stages: ${context.research.stages.join(", ")}. Each claim in Step 3 shows its source label. In mock mode these are examples, not verified facts.`,
        [],
        "Mock mode does not search the web.",
      );
    }
    if (/(gap|skill|course|learn|missing|improve)/.test(m)) {
      const gaps = context.requirements.filter((r) => r.status !== "evidenced");
      if (!gaps.length) return ok("Every requirement I could detect has some evidence in your CV. Step 4 still lets you review this.");
      return ok(
        `Your CV doesn't show clear evidence for: ${gaps.map((g) => g.text).join("; ")}. That's about what the CV shows, not your ability. Step 4 lists options you can filter by time and budget.`,
        gaps.map((g) => ({ kind: "requirement" as const, id: g.id })),
      );
    }
    if (/(interview|star|question)/.test(m))
      return ok("In Step 5 you can practise a role-specific question. Structure answers with STAR: Situation, Task, Action (what you did) and Result. Use real examples from your CV.");
    if (/(cover letter|letter)/.test(m))
      return ok("Step 5 creates an editable cover letter draft from your approved CV only. Add your own motivation; the draft won't include unverified company facts.");
    if (/(next|what now|what should i do|help|hello|hi\b)/.test(m))
      return ok(`You're on Step ${context.stage}. I can explain suggestions, summarise your progress, describe the hiring overview, or point you to skill and interview preparation. I can't make changes for you.`);
    return ok(
      "I'm a simple mock assistant that matches keywords, so I couldn't answer that. Try asking about your suggestions, progress, the hiring process, skill gaps, the cover letter or interview practice.",
      [],
      "Mock mode: replies come from fixed rules, not a language model.",
    );
  }
}
