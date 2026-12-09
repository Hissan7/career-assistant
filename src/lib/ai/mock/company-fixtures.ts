import type { CompanyInsights } from "@/lib/ai/schemas";

// Synthetic hiring information for the fictional "Example Robotics Ltd" sample.
// No URLs or dates: nothing here was retrieved from a real source.

const MOCK_NOTE = "Illustrative / mock — not verified. Written for the sample scenario; not a real page or post.";

export function exampleRoboticsInsights(): CompanyInsights {
  return {
    isGeneric: false,
    uncertainty:
      "Example Robotics Ltd is a fictional company. Every claim below is an illustrative example of how sourced information would be shown; none was retrieved from a real source.",
    deadline: null,
    sources: [
      { id: "src-official", title: "Example Robotics Ltd careers page (illustrative)", url: null, type: "official", publishedAt: null, accessedAt: null, excerpt: `Example of an official-style source. ${MOCK_NOTE}`, mock: true },
      { id: "src-forum-1", title: "Applicant forum post about the graduate interview (illustrative)", url: null, type: "anecdotal", publishedAt: null, accessedAt: null, excerpt: `Example of an applicant's personal account. ${MOCK_NOTE}`, mock: true },
      { id: "src-forum-2", title: "Second applicant forum post (illustrative)", url: null, type: "anecdotal", publishedAt: null, accessedAt: null, excerpt: `Example of a conflicting applicant account. ${MOCK_NOTE}`, mock: true },
    ],
    stages: [
      { id: "apply", order: 1, name: "Online application", description: "CV and cover letter submitted online.", tips: ["Tailor your CV to the essential requirements in the advert.", "Keep a copy of the advert; it may be removed after the closing date."] },
      { id: "assessment", order: 2, name: "Online assessment", description: "Reasoning or technical test, if used.", tips: ["Practise timed reasoning questions in a quiet place.", "Check whether calculators or notes are allowed before starting."] },
      { id: "technical", order: 3, name: "Technical interview", description: "Discussion of technical skills and projects.", tips: ["Be ready to explain the projects on your CV in detail.", "Talk through your reasoning aloud when solving problems."] },
      { id: "final", order: 4, name: "Final interview", description: "Conversation about motivation and teamwork.", tips: ["Prepare STAR examples for teamwork and learning.", "Prepare a few questions to ask the interviewers."] },
      { id: "offer", order: 5, name: "Decision", description: "Outcome communicated after the final stage.", tips: ["If unsuccessful, it is reasonable to ask politely for feedback."] },
    ],
    claims: [
      { id: "c-rolling", stageId: "apply", text: "Applications are reviewed on a rolling basis.", sourceIds: ["src-official"], conflictsWith: [] },
      { id: "c-test", stageId: "assessment", text: "Shortlisted applicants complete an online reasoning test.", sourceIds: ["src-official"], conflictsWith: ["c-no-test"] },
      { id: "c-no-test", stageId: "assessment", text: "One applicant reported going straight to interview without an online test.", sourceIds: ["src-forum-2"], conflictsWith: ["c-test"] },
      { id: "c-coding", stageId: "technical", text: "Applicants report a live coding exercise in C++ or Python.", sourceIds: ["src-forum-1"], conflictsWith: [] },
      { id: "c-final", stageId: "final", text: "The final interview is with the team lead and covers motivation and teamwork.", sourceIds: ["src-official"], conflictsWith: [] },
    ],
  };
}

export function genericInsights(company: string, role: string): CompanyInsights {
  return {
    isGeneric: true,
    uncertainty: `No information was retrieved about ${company}. Its actual hiring stages for the ${role} role are unknown. The steps below are a generic example of a typical process, not claims about ${company}.`,
    deadline: null,
    sources: [],
    claims: [],
    stages: [
      { id: "apply", order: 1, name: "Application", description: "Typically a CV, and sometimes a cover letter or form.", tips: ["Check the advert for what to submit and any closing date."] },
      { id: "screening", order: 2, name: "Screening or assessment (varies)", description: "Some employers use tests or a phone call; others do not.", tips: ["Look on the employer's own careers page for details."] },
      { id: "interview", order: 3, name: "Interview(s)", description: "One or more interviews; format varies.", tips: ["Prepare STAR examples from your CV."] },
      { id: "decision", order: 4, name: "Decision", description: "Outcome communicated; timing unknown.", tips: ["It is reasonable to ask about timelines at interview."] },
    ],
  };
}
