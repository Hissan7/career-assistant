import mammoth from "mammoth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { binaryFixture, fixture } from "../helpers";

// Route handlers are called directly against a temporary SQLite DB. next/headers is
// replaced by an in-memory cookie jar so real auth and session code runs.
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

const { prisma } = await import("@/lib/db");
const { clearRateLimit } = await import("@/lib/security/api");
const register = await import("@/app/api/auth/register/route");
const login = await import("@/app/api/auth/login/route");
const apps = await import("@/app/api/applications/route");
const app = await import("@/app/api/applications/[id]/route");
const inputs = await import("@/app/api/applications/[id]/inputs/route");
const analyse = await import("@/app/api/applications/[id]/analyse/route");
const suggestion = await import("@/app/api/applications/[id]/suggestions/[sid]/route");
const exporter = await import("@/app/api/applications/[id]/export/route");
const company = await import("@/app/api/applications/[id]/company/route");
const skills = await import("@/app/api/applications/[id]/skills/route");
const letter = await import("@/app/api/applications/[id]/cover-letter/route");
const pack = await import("@/app/api/applications/[id]/pack/route");
const question = await import("@/app/api/applications/[id]/interview/question/route");
const feedback = await import("@/app/api/applications/[id]/interview/feedback/route");
const chat = await import("@/app/api/applications/[id]/chat/route");
const events = await import("@/app/api/study/events/route");

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
const BASE = "http://localhost:3000";

async function call(handler: Handler, method: string, path: string, body?: unknown, params: Record<string, string> = {}, headers: Record<string, string> = {}) {
  const res = await handler(
    new Request(BASE + path, {
      method,
      headers: { "content-type": "application/json", origin: BASE, ...headers },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve(params) },
  );
  const type = res.headers.get("content-type") ?? "";
  const data = type.includes("json") ? await res.json() : type.includes("text") ? await res.text() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data };
}

let n = 0;
async function signUp() {
  jar.clear();
  clearRateLimit("register:local"); // every test registers a user
  const r = await call(register.POST, "POST", "/api/auth/register", { email: `user${++n}-${Date.now()}@example.com`, password: "password123" });
  expect(r.status).toBe(201);
}

const details = {
  company: "Example Robotics Ltd",
  role: "Graduate Robotics Engineer",
  applicationType: "graduate-scheme",
  goals: "",
  careerGapNote: "",
  hoursPerWeek: 5,
  budget: "free",
  examConstraints: true,
  deadline: null,
};

/** Create a sample application with confirmed inputs and analysis. */
async function analysedApp(cvText = fixture("jane-doe-cv.txt")) {
  const created = await call(apps.POST, "POST", "/api/applications", { sample: true });
  const id = created.data.id as string;
  const i = await call(inputs.POST, "POST", `/x`, { cvText, jobAdvert: fixture("example-robotics-advert.txt"), details }, { id });
  expect(i.status).toBe(200);
  const a = await call(analyse.POST, "POST", `/x`, { revisionId: i.data.revisionId }, { id });
  expect(a.status).toBe(200);
  return { id, revisionId: i.data.revisionId as string, state: a.data.state };
}

beforeEach(signUp);
afterEach(() => {
  process.env.AI_PROVIDER = "mock";
  delete process.env.CHAT_PROVIDER;
  vi.unstubAllGlobals();
  process.env.STUDY_LOGGING = "on";
});

describe("auth", () => {
  it("rejects duplicate registration, wrong passwords and repeated attempts", async () => {
    const email = `dup-${Date.now()}@example.com`;
    expect((await call(register.POST, "POST", "/r", { email, password: "password123" })).status).toBe(201);
    expect((await call(register.POST, "POST", "/r", { email, password: "password123" })).status).toBe(409);
    expect((await call(login.POST, "POST", "/l", { email, password: "password123" })).status).toBe(200);
    for (let i = 0; i < 5; i++) expect((await call(login.POST, "POST", "/l", { email, password: "wrong-password" })).status).toBe(401);
    expect((await call(login.POST, "POST", "/l", { email, password: "password123" })).status).toBe(429);
    const user = await prisma.user.findUnique({ where: { email } });
    expect(user?.passwordHash).not.toContain("password123");
  });

  it("does not keep the account when the session cannot be created", async () => {
    const email = `nosecret-${Date.now()}@example.com`;
    const saved = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "replace-with-a-long-random-string";
    try {
      expect((await call(register.POST, "POST", "/r", { email, password: "password123" })).status).toBe(500);
    } finally {
      process.env.AUTH_SECRET = saved;
    }
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    expect((await call(register.POST, "POST", "/r", { email, password: "password123" })).status).toBe(201);
  });

  it("requires a session", async () => {
    jar.clear();
    expect((await call(apps.GET, "GET", "/api/applications")).status).toBe(401);
  });

  it("refuses cross-site state changes", async () => {
    const r = await call(apps.POST, "POST", "/api/applications", { sample: true }, {}, { origin: "https://evil.example" });
    expect(r.status).toBe(403);
  });
});

describe("review workflow", () => {
  it("generates, persists and grounds mock suggestions with mode metadata", async () => {
    const { state } = await analysedApp();
    expect(state.suggestions).toHaveLength(3);
    expect(state.suggestions.every((s: { mode: string; groundingStatus: string }) => s.mode === "mock" && s.groundingStatus === "supported")).toBe(true);
    expect(state.revision.analysis).toMatchObject({ mode: "mock", provider: "mock-deterministic" });
  });

  it("exports only approved changes (accept, reject, unapproved draft, approved edit)", async () => {
    const { id, revisionId, state } = await analysedApp();
    const [s1, s2, s3] = state.suggestions as { id: string }[];
    const decide = (sid: string, body: object) => call(suggestion.PATCH, "PATCH", "/x", { revisionId, ...body }, { id, sid });

    expect((await decide(s1.id, { action: "accept" })).status).toBe(200);
    expect((await decide(s2.id, { action: "reject" })).status).toBe(200);
    expect((await decide(s3.id, { action: "saveDraft", text: "Finished a tutorial series on computer vision with OpenCV" })).status).toBe(200);

    let txt = (await call(exporter.GET, "GET", "/x?type=cv-txt", undefined, { id })).data as string;
    expect(txt).toContain("- Developed a group project using Python");
    expect(txt).toContain("- I was part of a team of four"); // rejected → original kept
    expect(txt).toContain("- Did a tutorial series"); // draft not approved → not merged
    expect(txt).not.toContain("Finished a tutorial");

    expect((await decide(s3.id, { action: "approveEdit", text: "Finished a tutorial series on computer vision with OpenCV" })).status).toBe(200);
    const docx = (await call(exporter.GET, "GET", "/x?type=cv", undefined, { id })).data as Buffer;
    const docText = (await mammoth.extractRawText({ buffer: docx })).value;
    expect(docText).toContain("Finished a tutorial series on computer vision with OpenCV");
    expect(docText).toContain("I was part of a team of four");

    // Undo returns the original.
    expect((await decide(s1.id, { action: "reset" })).status).toBe(200);
    txt = (await call(exporter.GET, "GET", "/x?type=cv-txt", undefined, { id })).data as string;
    expect(txt).toContain("- Worked on a group project using python");

    const original = (await call(exporter.GET, "GET", "/x?type=original", undefined, { id })).data as string;
    expect(original).toBe(fixture("jane-doe-cv.txt").trim());
  });

  it("refuses an approved edit that adds facts not in the CV", async () => {
    const { id, revisionId, state } = await analysedApp();
    const r = await call(suggestion.PATCH, "PATCH", "/x", { revisionId, action: "approveEdit", text: "Developed a group project that won a national award" }, { id, sid: state.suggestions[0].id });
    expect(r.status).toBe(422);
    expect(r.data.code).toBe("unsupported_edit");
    // Removing a detail the CV states is refused too.
    const removed = await call(suggestion.PATCH, "PATCH", "/x", { revisionId, action: "approveEdit", text: "Developed a group project using Python to classify plant images" }, { id, sid: state.suggestions[0].id });
    expect([removed.status, removed.data.message]).toEqual([422, expect.stringMatching(/^Removes details from your CV: machine learning\./)]);
  });

  it("refuses edits on \"Approve edited text\" that change, drop or inflate details, and leaves the card pending", async () => {
    const { id, revisionId, state } = await analysedApp();
    const team = state.suggestions.find((x: { originalText: string }) => x.originalText.includes("team of four"));
    const original = team.originalText as string;
    const approve = (text: string) => call(suggestion.PATCH, "PATCH", "/x", { revisionId, action: "approveEdit", text }, { id, sid: team.id });
    for (const [text, message] of [
      [original.replace("four", "five"), "Changes details from your CV: four → five."],
      [original.replace(" of four", ""), "Removes details from your CV: four."],
      [original.replace("for a university competition", "for a competition"), "Removes details from your CV: university."],
      [original.replace("university", "national university"), "Adds details not found in the CV: national."],
    ]) {
      const r = await approve(text);
      expect([r.status, r.data.code, r.data.message]).toEqual([422, "unsupported_edit", expect.stringContaining(message)]);
    }
    const after = (await call(app.GET, "GET", "/x", undefined, { id })).data;
    const card = after.state.suggestions.find((x: { id: string }) => x.id === team.id);
    expect(card.status).toBe("pending");
    expect((await approve(original.replace("I was part of", "Worked in"))).status).toBe(200); // a rewording is still fine
  });

  it("rejects decisions on a stale revision after inputs change", async () => {
    const { id, revisionId, state } = await analysedApp();
    const changed = await call(inputs.POST, "POST", "/x", { cvText: fixture("jane-doe-cv.txt") + "\nVolunteer tutor", jobAdvert: fixture("example-robotics-advert.txt"), details }, { id });
    expect(changed.data).toMatchObject({ changed: true, number: 2 });
    const r = await call(suggestion.PATCH, "PATCH", "/x", { revisionId, action: "accept" }, { id, sid: state.suggestions[0].id });
    expect(r.status).toBe(409);
    expect(r.data.code).toBe("stale_revision");
    // Re-confirming identical text does not create a new revision.
    const same = await call(inputs.POST, "POST", "/x", { cvText: fixture("jane-doe-cv.txt") + "\nVolunteer tutor", jobAdvert: fixture("example-robotics-advert.txt"), details }, { id });
    expect(same.data).toMatchObject({ changed: false, number: 2 });
  });

  it("validates input sizes and malformed JSON without truncating", async () => {
    const { id } = await analysedApp();
    const big = await call(inputs.POST, "POST", "/x", { cvText: "x".repeat(50_001), jobAdvert: fixture("example-robotics-advert.txt"), details }, { id });
    expect(big.status).toBe(413);
    expect((await call(inputs.POST, "POST", "/x", "{not json", { id })).status).toBe(400);
    expect((await call(inputs.POST, "POST", "/x", { cvText: "short" }, { id })).status).toBe(400);
    // A CV that is too short is refused, but the job details are still saved.
    const short = await call(inputs.POST, "POST", "/x", { cvText: "hi", jobAdvert: "hi", details: { ...details, company: "Kept Ltd" } }, { id });
    expect(short.status).toBe(400);
    expect((await call(app.GET, "GET", "/x", undefined, { id })).data.state.application.company).toBe("Kept Ltd");
  });

  it("fails explicitly when a live provider is selected but unavailable", async () => {
    const created = await call(apps.POST, "POST", "/api/applications", { sample: true });
    const id = created.data.id;
    const i = await call(inputs.POST, "POST", "/x", { cvText: fixture("jane-doe-cv.txt"), jobAdvert: fixture("example-robotics-advert.txt"), details }, { id });
    process.env.AI_PROVIDER = "openai";
    const r = await call(analyse.POST, "POST", "/x", { revisionId: i.data.revisionId }, { id });
    expect(r.status).toBe(503);
    expect(r.data.code).toBe("provider_unavailable");
    expect(await prisma.suggestion.count({ where: { revisionId: i.data.revisionId } })).toBe(0);
  });
});

describe("one evidence decision", () => {
  it("agrees across Step 2 coverage, Step 4 gaps and the cover letter checks for YOLO and SVM wording", async () => {
    const { joinWrappedBullets } = await import("@/lib/documents/parse");
    const cvText = joinWrappedBullets(binaryFixture("wrapped-cv.txt").toString("utf8"));
    const { id, revisionId, state } = await analysedApp(cvText);
    const status = Object.fromEntries((state.revision.analysis.coverage as { requirementId: string; status: string }[]).map((c) => [c.requirementId, c.status]));
    expect([status["computer-vision"], status["machine-learning"], status["ros-2"]]).toEqual(["evidenced", "evidenced", "not_evidenced"]);

    const gaps = (await call(skills.POST, "POST", "/x", undefined, { id })).data.state.skills.gaps.map((g: { requirementId: string }) => g.requirementId);
    expect(gaps).toContain("ros-2");
    expect(gaps).not.toContain("computer-vision");
    expect(gaps).not.toContain("machine-learning");

    await call(letter.POST, "POST", "/x", undefined, { id });
    const saved = await call(pack.PATCH, "PATCH", "/x", { revisionId, coverLetter: "Dear Hiring Team at Example Robotics Ltd,\n\nI have used machine learning and computer vision in my projects.\n\nYours sincerely,\n[Your name]" }, { id });
    expect(saved.data.state.pack.meta.warnings.join(" ")).not.toMatch(/machine learning|computer vision/);
  });
});

describe("live analysis", () => {
  it("extracts requirements with the app's ids, and doesn't call again for unchanged text", async () => {
    const created = await call(apps.POST, "POST", "/api/applications", { sample: true });
    const id = created.data.id as string;
    process.env.AI_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "sk-test";
    const req = (text: string, importance: string) => ({ text, importance, keywords: ["C++", "robotics"] });
    const extracted = { requirements: [req("Experience with C++", "required"), req("Experience with C++", "required"), req("Knowledge of ROS 2", "preferred")] };
    const fetch = vi.fn<(url: string, init: { body: string }) => Promise<Response>>(async () => new Response(JSON.stringify({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(extracted) }] }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const body = { cvText: fixture("jane-doe-cv.txt"), jobAdvert: "We need someone who has experience with C++ and ideally knows ROS 2. Apply by Friday.", details };
    const first = await call(inputs.POST, "POST", "/x", body, { id });
    expect(first.status).toBe(200);
    expect(first.data.state.revision.requirements.map((r: { id: string; importance: string; keywords: string[] }) => [r.id, r.importance, r.keywords])).toEqual([
      ["r1", "required", ["c++", "robotics"]],
      ["r2", "preferred", ["c++", "robotics"]],
    ]);
    expect(fetch.mock.calls[0][1].body).not.toContain("jane.doe@example.com"); // only the advert is sent
    await call(inputs.POST, "POST", "/x", body, { id });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("withholds invented facts, rejects made-up coverage quotes and never sends contact details", async () => {
    const created = await call(apps.POST, "POST", "/api/applications", { sample: true });
    const id = created.data.id as string;
    const i = await call(inputs.POST, "POST", "/x", { cvText: fixture("jane-doe-cv.txt"), jobAdvert: fixture("example-robotics-advert.txt"), details }, { id });
    process.env.AI_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "sk-test";
    const bodies: string[] = [];
    const reply = (name: string, data: unknown) => new Response(JSON.stringify({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(data) }] }] }), { status: 200 });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: string }) => {
        bodies.push(init.body);
        const req = JSON.parse(init.body);
        if (req.text.format.name === "GroundingResult") return reply("GroundingResult", { verdict: "supported", reason: "Looks fine.", verifiedEvidence: [] });
        const data = JSON.parse(req.input[0].content.replace(/<\/?untrusted_data>/g, ""));
        const [a, b] = data.cvLines.filter((l: { text: string }) => l.text.split(" ").length > 4);
        return reply("CvAnalysis", {
          suggestions: [
            { blockId: a.id, requirementIds: [data.requirements[0].id], originalText: a.text, suggestedText: a.text.replace(/\.$/, "") + " as part of the team.", reason: "Clearer.", evidence: [{ blockId: a.id, quote: a.text }] },
            { blockId: b.id, requirementIds: [], originalText: b.text, suggestedText: b.text + " using Kubernetes", reason: "Adds a skill.", evidence: [{ blockId: b.id, quote: b.text }] },
          ],
          coverage: [{ requirementId: data.requirements[0].id, status: "evidenced", evidence: [{ blockId: a.id, quote: "a quote that is not in the CV" }], missingKeywords: [] }],
          formattingAdvice: [{ id: "length", message: "Fine." }],
        });
      }),
    );

    const r = await call(analyse.POST, "POST", "/x", { revisionId: i.data.revisionId }, { id });
    expect(r.status).toBe(200);
    expect(r.data.suggestions).toBe(1);
    const analysis = r.data.state.revision.analysis;
    expect(analysis.mode).toBe("live");
    expect(analysis.withheld.map((w: { reason: string }) => w.reason).join(" ")).toMatch(/Kubernetes/);
    expect(analysis.coverage[0].status).toBe("not_evidenced");
    expect(bodies).toHaveLength(3); // one analysis, then both suggestions checked
    for (const body of bodies) expect(body).not.toContain("jane.doe@example.com");
  });
});

describe("live Step 5", () => {
  const reply = (data: unknown) => new Response(JSON.stringify({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(data) }] }] }), { status: 200 });

  it("warns about invented details in the letter, drops bad evidence links and never sends contact details", async () => {
    const { id } = await analysedApp();
    process.env.AI_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "sk-test";
    const fetch = vi.fn(async (_url: string, init: { body: string }) => {
      const data = JSON.parse(JSON.parse(init.body).input[0].content.replace(/<\/?untrusted_data>/g, ""));
      const line = data.approvedCvLines[0];
      return reply({
        text: "Dear Hiring Team at Example Robotics Ltd,\n\nI built a robot with Kubernetes. I have yet to gain experience with C++.\n\n[Why you want to join, in your own words]\n\nYours sincerely,\n[Your name]",
        evidenceNotes: [{ requirementId: data.requirements[0].id, blockId: line.id }, { requirementId: data.requirements[0].id, blockId: "invented-line" }],
        warnings: ["Rewrite it in your own voice.", `It doesn't claim requirement ${data.requirements[0].id}.`],
      });
    });
    vi.stubGlobal("fetch", fetch);
    const s = (await call(letter.POST, "POST", "/x", undefined, { id })).data.state;
    expect(s.pack.meta.mode).toBe("live");
    expect(s.pack.meta.warnings.join(" ")).toMatch(/Check before sending.*Kubernetes/);
    expect(s.pack.meta.warnings.join(" ")).toMatch(/mentions C\+\+, which your CV doesn't show/); // an advert skill the CV lacks
    expect(s.pack.meta.evidenceNotes).toHaveLength(1);
    expect(s.pack.meta.warnings.join(" ")).not.toMatch(/\br\d+\b/); // requirements are named, not shown by id
    expect(fetch.mock.calls[0][1].body).not.toContain("jane.doe@example.com");
  });

  it("checks a saved cover letter against the approved CV, advert and Step 1 answers, and only warns", async () => {
    const { id, revisionId } = await analysedApp();
    const generated = (await call(letter.POST, "POST", "/x", undefined, { id })).data.state;
    const notes = generated.pack.meta.warnings.filter((w: string) => !w.startsWith("Check before sending"));
    const save = (coverLetter: string) => call(pack.PATCH, "PATCH", "/x", { revisionId, coverLetter }, { id });

    const bad = await save("Dear Hiring Team at Example Robotics Ltd,\n\nI led a team at Google using C++.\n\nYours sincerely,\n[Your name]");
    expect(bad.status).toBe(200); // saved: the letter is the user's own
    expect(bad.data.state.pack.coverLetter).toContain("Google");
    const warnings = bad.data.state.pack.meta.warnings.join(" ");
    expect(warnings).toMatch(/Check before sending: Adds details not found in your CV, the advert or your Step 1 answers: Google/);
    expect(warnings).toMatch(/mentions C\+\+, which your CV doesn't show/);
    expect(bad.data.state.pack.meta.warnings).toEqual(expect.arrayContaining(notes)); // the draft's own notes stay

    const good = await save("Dear Hiring Team at Example Robotics Ltd,\n\nI worked on a group project using Python.\n\nYours sincerely,\n[Your name]");
    expect(good.data.state.pack.meta.warnings.filter((w: string) => w.startsWith("Check before sending"))).toEqual([]);
  });

  it("keeps skill gaps to unevidenced requirements, with the app's ids and no invented links", async () => {
    const { id, state } = await analysedApp();
    const coverage = state.revision.analysis.coverage as { requirementId: string; status: string }[];
    const evidenced = coverage.find((c) => c.status === "evidenced")!.requirementId;
    const gap = coverage.find((c) => c.status !== "evidenced")!;
    process.env.AI_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "sk-test";
    const rec = { id: "x", title: "Free tutorial", type: "tutorial", estimatedHours: 8, costCategory: "free", selfPaced: true, reason: "Builds evidence.", url: "https://invented.example/course" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        reply({
          gaps: [
            { requirementId: gap.requirementId, status: "evidenced", evidence: [], recommendations: [rec, { ...rec, id: "x", title: "ROS 2 course (free trial)" }] },
            { requirementId: evidenced, status: "not_evidenced", evidence: [], recommendations: [rec] },
          ],
        }),
      ),
    );
    const s = (await call(skills.POST, "POST", "/x", undefined, { id })).data.state;
    expect(s.skills.gaps.map((g: { requirementId: string; status: string }) => [g.requirementId, g.status])).toEqual([[gap.requirementId, gap.status]]);
    expect(s.skills.gaps[0].recommendations.map((r: { id: string; url: string | null }) => [r.id, r.url])).toEqual([
      [`${gap.requirementId}-1`, null],
      [`${gap.requirementId}-2`, null],
    ]);
    expect(s.skills.gaps[0].recommendations[1].costCategory).toBe("paid"); // a free trial is paid
  });

  it("researches with real search links only, labels sources by site, checks claims and dates against the pages, and never sends the CV", async () => {
    const { id } = await analysedApp();
    process.env.AI_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "sk-test";
    const careers = "https://www.example-robotics.test/careers";
    const reddit = "https://www.reddit.com/r/UKJobs/comments/1/graduate_interviews/";
    const findings = "An online form, then an assessment centre. On Reddit, candidates say Example Robotics runs a video interview.";
    const at = (text: string) => ({ start_index: findings.indexOf(text), end_index: findings.indexOf(text) + text.length });
    const annotations = [
      { type: "url_citation", url: `${careers}?utm_source=openai`, title: "Careers", ...at("An online form") },
      { type: "url_citation", url: careers, title: "Careers again", ...at("assessment centre") },
      { type: "url_citation", url: reddit, title: "Graduate interviews?", ...at("runs a video interview") }, // the title doesn't name the employer
      { type: "url_citation", url: "https://www.youtube.com/watch?v=1", title: "Meet Example Robotics graduates" },
      { type: "url_citation", url: "https://jobs.other-firm.test/graduate", title: "Another firm's graduate scheme" },
    ];
    const search = (a = annotations) =>
      new Response(JSON.stringify({ status: "completed", output: [{ type: "web_search_call" }, { type: "message", content: [{ type: "output_text", text: findings, annotations: a }] }] }), { status: 200 });
    const src = (id: string, url: string, type: string) => ({ id, title: id, url, type, publishedAt: "2020-01-01", accessedAt: null, excerpt: "Says so.", mock: true });
    const claim = (id: string, text: string, sourceIds = ["s1"]) => ({ id, stageId: "st1", text, sourceIds, conflictsWith: [] });
    const insights = {
      isGeneric: false,
      uncertainty: "Based on two pages.",
      deadline: "2026-12-18",
      stages: [{ id: "st1", order: 1, name: "Online form", description: "Apply online.", tips: ["Be concise."] }],
      claims: [
        claim("c1", "There is an online form."),
        claim("c2", "Everyone gets an offer.", ["s9"]),
        claim("c3", "Only candidates who perform well reach the assessment centre."),
        claim("c4", "Applications close on 18 December 2026."),
        claim("c5", "Applications close on 22 January 2027."),
      ],
      sources: [src("s1", "https://evil.example/phish", "official"), src("s2", reddit, "official"), src("s3", "https://www.youtube.com/watch?v=1", "official"), src("s4", "https://jobs.other-firm.test/graduate", "official"), src("s9", "https://made-up.example", "official")],
    };
    const page = '<html><head><meta property="article:published_time" content="2025-03-12"></head><body><p>Example Robotics graduate programme: an online form, then an assessment centre.</p><p>Advert Closing Date: 22 January 2027</p></body></html>';
    const routed = (reply1: object, a = annotations) =>
      vi.fn(async (url: string | URL, init?: { body?: string }) => {
        if (String(url) === "https://api.openai.com/v1/responses") return JSON.parse(init!.body!).tools ? search(a) : reply(reply1);
        return String(url) === careers ? new Response(page, { status: 200, headers: { "content-type": "text/html" } }) : new Response("Forbidden", { status: 403 });
      });
    const fetch = routed(insights);
    vi.stubGlobal("fetch", fetch);

    const s = (await call(company.POST, "POST", "/x", undefined, { id })).data.state;
    expect(s.research.mode).toBe("live");
    const today = new Date().toISOString().slice(0, 10);
    expect(s.research.sources.map((x: { id: string; url: string; type: string; publishedAt: string | null; accessedAt: string; mock: boolean }) => [x.id, x.url, x.type, x.publishedAt, x.accessedAt, x.mock])).toEqual([
      ["s1", careers, "official", "2025-03-12", today, false], // the search's link without tracking, and the page's own date
      ["s2", reddit, "anecdotal", null, today, false], // a candidate-report site, whatever the model said
      ["s3", "https://www.youtube.com/watch?v=1", "unknown", null, today, false], // not the employer's own site
    ]); // s4 is about another company, so it's dropped
    // c2 cites an invented source, c3 adds a detail the page doesn't state, c4's date isn't on the page.
    expect(s.research.claims.map((c: { id: string }) => c.id)).toEqual(["c1", "c5"]);
    expect(s.research.deadline).toBeNull(); // 18 December 2026 isn't on the cited page
    const structuring = fetch.mock.calls.find(([url, init]) => String(url).includes("openai") && !JSON.parse(init!.body!).tools)!;
    expect(structuring[1]!.body).toContain("Advert Closing Date: 22 January 2027"); // the model sees the page's text
    expect(structuring[1]!.body).not.toContain("other-firm");
    for (const [url, init] of fetch.mock.calls) if (String(url).includes("openai")) expect(init!.body).not.toContain("line-following");

    // A deadline written on the page is kept.
    vi.stubGlobal("fetch", routed({ ...insights, deadline: "22 January 2027" }));
    expect((await call(company.POST, "POST", "/x", undefined, { id })).data.state.research.deadline).toBe("2027-01-22");

    // A generic overview (nothing found about this employer's own process) keeps no claims.
    vi.stubGlobal("fetch", routed({ ...insights, isGeneric: true }));
    const g = (await call(company.POST, "POST", "/x", undefined, { id })).data.state;
    expect([g.research.isGeneric, g.research.claims.length]).toEqual([true, 0]);

    // No usable sources: the typical stages, with no source, page, service or other employer named, and no second call.
    const none = routed(insights, [annotations[4]]);
    vi.stubGlobal("fetch", none);
    const n = (await call(company.POST, "POST", "/x", undefined, { id })).data.state.research;
    expect(none).toHaveBeenCalledTimes(1);
    expect([n.isGeneric, n.sources.length, n.claims.length]).toEqual([true, 0, 0]);
    expect(n.uncertainty).toMatch(/^No sources found for Example Robotics Ltd\./);
    expect(JSON.stringify(n)).not.toMatch(/careers|service|website|other-firm|Another firm/i);
  });

  it("asks a new question each time and returns STAR feedback in order", async () => {
    const { id } = await analysedApp();
    process.env.AI_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "sk-test";
    const star = ["result", "action", "task", "situation"].map((element) => ({ element, present: element !== "result", comment: "Noted." }));
    const fetch = vi.fn(async (_url: string, init: { body: string }) =>
      JSON.parse(init.body).text.format.name === "InterviewQuestion"
        ? reply({ questionId: "q-teamwork", question: "Tell me about a time you worked in a team.", competency: "Teamwork" })
        : reply({ star, strengths: ["Clear task."], missingElements: ["result"], advice: ["Say what happened."], limitations: "Can't check the example is true." }),
    );
    vi.stubGlobal("fetch", fetch);
    await call(question.POST, "POST", "/x", undefined, { id });
    const s = (await call(question.POST, "POST", "/x", undefined, { id })).data.state;
    expect(new Set(s.interviews.map((q: { questionId: string }) => q.questionId)).size).toBe(2);
    expect(JSON.parse(fetch.mock.calls[1][1].body).input[0].content).toContain("Tell me about a time you worked in a team.");
    const attempt = s.interviews[0];
    const f = (await call(feedback.POST, "POST", "/x", { attemptId: attempt.id, answer: "In my project I had to fix a bug, so I wrote tests." }, { id })).data.state;
    const done = f.interviews.find((q: { id: string }) => q.id === attempt.id);
    expect(done.feedback.star.map((e: { element: string }) => e.element)).toEqual(["situation", "task", "action", "result"]);
  });
});

describe("live chat", () => {
  it("labels live replies, sends only same-mode history and drops unknown references", async () => {
    const { id, state } = await analysedApp();
    await call(chat.POST, "POST", "/x", { message: "mock question", stage: 2 }, { id });
    process.env.CHAT_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "sk-test";
    const reply = { reply: "See Step 2.", references: [{ kind: "suggestion", id: state.suggestions[0].id }, { kind: "source", id: "made-up" }], limitations: null };
    const fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(reply) }] }] }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetch);

    const s = (await call(chat.POST, "POST", "/x", { message: "live question", stage: 2 }, { id })).data.state;
    const sent = JSON.parse(fetch.mock.calls[0][1].body).input[0].content;
    expect(sent).toContain("live question");
    expect(sent).not.toContain("mock question");
    expect(sent).toContain("BSc Artificial Intelligence, Example University"); // the CV, so answers about it are grounded
    expect(sent).not.toContain("jane.doe@example.com"); // but never the header's name and contact details
    expect(sent).not.toContain("Jane Doe");
    expect(sent).toContain('"answers":{"goals":""');
    const last = s.chat.at(-1);
    expect([last.mode, last.content]).toEqual(["live", "See Step 2."]);
    expect(last.meta.references).toEqual([{ kind: "suggestion", id: state.suggestions[0].id }]);
  });

  it("answers requests to act itself, without asking the model", async () => {
    const { id } = await analysedApp();
    process.env.CHAT_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "sk-test";
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const s = (await call(chat.POST, "POST", "/x", { message: "Accept all suggestions for me", stage: 2 }, { id })).data.state;
    expect(fetch).not.toHaveBeenCalled();
    expect(s.chat.at(-1).content).toMatch(/^I can't change your application/);
    expect(s.suggestions.every((x: { status: string }) => x.status === "pending")).toBe(true);
  });

  it("fails clearly without an API key", async () => {
    const { id } = await analysedApp();
    process.env.CHAT_PROVIDER = "openai";
    delete process.env.OPENAI_API_KEY;
    const r = await call(chat.POST, "POST", "/x", { message: "hello", stage: 1 }, { id });
    expect([r.status, r.data.code]).toEqual([503, "provider_unavailable"]);
  });
});

describe("ownership", () => {
  it("denies another user's application without disclosing data", async () => {
    const { id, revisionId, state } = await analysedApp();
    await signUp();
    for (const r of [
      await call(app.GET, "GET", "/x", undefined, { id }),
      await call(exporter.GET, "GET", "/x?type=cv-txt", undefined, { id }),
      await call(suggestion.PATCH, "PATCH", "/x", { revisionId, action: "accept" }, { id, sid: state.suggestions[0].id }),
      await call(chat.POST, "POST", "/x", { message: "hi", stage: 1 }, { id }),
      await call(app.DELETE, "DELETE", "/x", undefined, { id }),
    ]) {
      expect(r.status).toBe(404);
      expect(JSON.stringify(r.data)).not.toContain("Example Robotics");
    }
  });
});

describe("later stages", () => {
  it("persists research, skills, cover letter, checklist, interview and chat", async () => {
    const { id, revisionId, state } = await analysedApp();

    const research = (await call(company.POST, "POST", "/x", undefined, { id })).data.state.research;
    expect(research.sources.every((s: { mock: boolean; url: null }) => s.mock && s.url === null)).toBe(true);

    let s = (await call(skills.POST, "POST", "/x", undefined, { id })).data.state;
    expect(s.skills.gaps.map((g: { requirementId: string }) => g.requirementId)).toEqual(["cpp", "ros-2"]);
    s = (await call(skills.PATCH, "PATCH", "/x", { revisionId, selectedIds: ["cpp-intro", "not-a-real-id"], examConstraints: true }, { id })).data.state;
    expect(s.skills.selectedIds).toEqual(["cpp-intro"]);
    expect(s.pack.checklist.map((i: { id: string }) => i.id)).toContain("skill-cpp-intro");

    s = (await call(letter.POST, "POST", "/x", undefined, { id })).data.state;
    expect(s.pack.coverLetter).toContain("Dear Hiring Team at Example Robotics Ltd");
    expect(s.pack.meta.warnings.join(" ")).not.toMatch(/Check before sending/); // standard wording is not a new fact
    expect(s.pack.stale).toBe(false);
    s = (await call(suggestion.PATCH, "PATCH", "/x", { revisionId, action: "accept" }, { id, sid: state.suggestions[0].id })).data.state;
    expect(s.pack.stale).toBe(true); // decisions changed after the letter was drafted

    s = (await call(pack.PATCH, "PATCH", "/x", { revisionId, coverLetter: "My own letter", checkedIds: ["goal", "review-cv"] }, { id })).data.state;
    // A save from a tab showing an older revision is refused, not written to the newer one.
    expect((await call(pack.PATCH, "PATCH", "/x", { revisionId: "old-revision", coverLetter: "Stale letter" }, { id })).status).toBe(409);
    expect((await call(skills.PATCH, "PATCH", "/x", { revisionId: "old-revision", selectedIds: [] }, { id })).status).toBe(409);
    expect(s.pack.coverLetter).toBe("My own letter");
    expect(s.pack.checklist.find((i: { id: string }) => i.id === "review-cv").done).toBe(true);

    s = (await call(question.POST, "POST", "/x", undefined, { id })).data.state;
    const attempt = s.interviews[0];
    s = (await call(feedback.POST, "POST", "/x", { attemptId: attempt.id, answer: "During my project I needed to fix a bug. I tested it and as a result it worked." }, { id })).data.state;
    expect(s.interviews[0].feedback.star).toHaveLength(4);

    s = (await call(chat.POST, "POST", "/x", { message: "Accept all suggestions for me", stage: 2 }, { id })).data.state;
    expect(s.chat.map((m: { role: string }) => m.role)).toEqual(["user", "assistant"]);
    const before = await prisma.suggestion.findMany({ where: { revisionId }, select: { status: true } });
    expect(before.filter((x) => x.status === "accepted")).toHaveLength(1); // chat changed nothing

    // After more than 100 messages the newest still show, oldest first.
    const t0 = Date.now() - 60_000;
    await prisma.chatMessage.createMany({ data: Array.from({ length: 120 }, (_, i) => ({ applicationId: id, role: "user", content: `old ${i}`, mode: "mock", createdAt: new Date(t0 + i) })) });
    s = (await call(chat.POST, "POST", "/x", { message: "newest", stage: 2 }, { id })).data.state;
    expect(s.chat).toHaveLength(100);
    expect(s.chat.at(-2).content).toBe("newest");
  });

  it("deletes an application and all dependent data", async () => {
    const { id, revisionId } = await analysedApp();
    await call(company.POST, "POST", "/x", undefined, { id });
    await call(chat.POST, "POST", "/x", { message: "hello", stage: 1 }, { id });
    expect((await call(app.DELETE, "DELETE", "/x", undefined, { id })).status).toBe(204);
    expect(await prisma.inputRevision.count({ where: { applicationId: id } })).toBe(0);
    expect(await prisma.suggestion.count({ where: { revisionId } })).toBe(0);
    expect(await prisma.companyResearch.count({ where: { applicationId: id } })).toBe(0);
    expect(await prisma.chatMessage.count({ where: { applicationId: id } })).toBe(0);
  });
});

describe("study events", () => {
  const sessionId = "test-session-0001";
  it("records allowlisted metadata only and can be cleared", async () => {
    expect((await call(events.POST, "POST", "/x", { sessionId, type: "suggestion_accepted", stage: 2 })).data).toEqual({ recorded: true });
    expect((await call(events.POST, "POST", "/x", { sessionId, type: "cv_uploaded_text", stage: 1 })).status).toBe(400);
    expect((await call(events.POST, "POST", "/x", { sessionId, type: "error", status: "my CV says..." })).status).toBe(400);
    process.env.STUDY_LOGGING = "off";
    expect((await call(events.POST, "POST", "/x", { sessionId, type: "stage_viewed", stage: 1 })).data).toEqual({ recorded: false });
    expect((await call(events.DELETE, "DELETE", "/x", { sessionId })).data).toEqual({ deleted: 1 });
  });
});
