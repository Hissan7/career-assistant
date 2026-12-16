import type { CompanyInsights } from "@/lib/ai/schemas";

// Deterministic rules for Step 3's web sources: who published a page, what it says and which dates it states.
// The model's own labels and dates are never trusted.

const brandOf = (company: string) => company.toLowerCase().replace(/^the\s+/, "").match(/[a-z0-9]+/)?.[0] ?? "";

/** Does this text name the company (its first word, ignoring spacing and punctuation)? */
export function mentions(text: string, company: string): boolean {
  const brand = brandOf(company);
  return brand.length >= 2 && text.toLowerCase().replace(/[^a-z0-9]/g, "").includes(brand);
}

/** The company's own domain or a subdomain of it: a host label starting with the company's first word (arup.com, jobs.arup.com, not youtube.com or harup.com).
 * shortcut: a parent brand with a different name shows as "unknown"; add a domain field if that matters. */
export function isCompanySite(url: string, company: string): boolean {
  const brand = brandOf(company);
  return brand.length >= 2 && new URL(url).hostname.toLowerCase().split(".").some((label) => label.replace(/[^a-z0-9]/g, "").startsWith(brand));
}

/** Candidate-report sites: what applicants say, not what the employer states. */
const ANECDOTAL: [host: RegExp, path?: RegExp][] = [
  [/(^|\.)reddit\.com$/],
  [/(^|\.)the-trackr\.com$/],
  [/(^|\.)glassdoor\.[a-z.]+$/],
  [/(^|\.)thestudentroom\.co\.uk$/],
  [/(^|\.)gradcracker\.com$/, /forum/i],
];

export function sourceType(url: string, company: string): "official" | "anecdotal" | "unknown" {
  const { hostname, pathname } = new URL(url);
  if (ANECDOTAL.some(([host, path]) => host.test(hostname.toLowerCase()) && (!path || path.test(pathname)))) return "anecdotal";
  return isCompanySite(url, company) ? "official" : "unknown";
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const pad = (n: string | number) => String(n).padStart(2, "0");

/** Every date a text states, as "YYYY-MM-DD", plus "YYYY-MM" for each month it names with a year. UK day-first order for 01/02/2027. */
export function datesIn(text: string): Set<string> {
  const out = new Set<string>();
  const add = (y: string, m: number, d?: string) => {
    if (m < 1 || m > 12 || (d && (Number(d) < 1 || Number(d) > 31))) return;
    out.add(`${y}-${pad(m)}`);
    if (d) out.add(`${y}-${pad(m)}-${pad(d)}`);
  };
  const month = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) add(m[1], Number(m[2]), m[3]);
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\.?,?\\s+(\\d{4})\\b`, "gi"))) add(m[3], month(m[2]), m[1]);
  for (const m of text.matchAll(new RegExp(`\\b${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "gi"))) add(m[3], month(m[1]), m[2]);
  for (const m of text.matchAll(new RegExp(`\\b${MONTH}\\.?,?\\s+(\\d{4})\\b`, "gi"))) add(m[2], month(m[1]));
  for (const m of text.matchAll(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g)) add(m[3], Number(m[2]), m[1]);
  return out;
}

/** True when every date the text states appears in at least one of the pages. */
export function datesSupported(text: string, pages: string[]): boolean {
  const onPages = new Set(pages.flatMap((p) => [...datesIn(p)]));
  return [...datesIn(text)].every((d) => onPages.has(d));
}

const STOPWORDS = new Set(
  "about after also among another apply applicant applicants applications application before being between candidate candidates could during each either every from have into more most must only other over same should some such than that their them then there these they this those through under upon very what when where which while will with within would your".split(" "),
);

/** Words of a claim (four letters or more, compared by their first five) that none of the pages contains. */
export function wordsNotOnPages(claim: string, pages: string[]): string[] {
  const stem = (w: string) => w.slice(0, 5);
  const onPages = new Set(pages.flatMap((p) => p.toLowerCase().match(/[a-z0-9]+/g) ?? []).map(stem));
  return [...new Set(claim.toLowerCase().match(/[a-z0-9]+/g) ?? [])].filter((w) => w.length >= 4 && !STOPWORDS.has(w) && !onPages.has(stem(w)));
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", pound: "£" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? m;
    const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
  });

/** Readable text of an HTML page. */
export function htmlToText(html: string): string {
  return decode(html.replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/** The date a page states it was published, or else updated, from its metadata: "2025-03-12" or "updated 2025-03-12". */
export function pageDate(html: string): string | null {
  const meta = (names: string) => {
    for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi))
      if (new RegExp(`(?:property|name|itemprop)=["'](?:${names})["']`, "i").test(tag)) return tag.match(/content=["']([^"']+)["']/i)?.[1] ?? null;
    return null;
  };
  const ld = (key: string) => html.match(new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`))?.[1] ?? null;
  const valid = (v: string | null) => {
    const iso = v?.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
    return iso && Number(iso[1]) >= 1995 && Number(iso[1]) <= new Date().getUTCFullYear() + 1 ? iso[0] : null;
  };
  const published = valid(meta("article:published_time|datePublished|date|DC\\.date\\.issued|publish[-_]date") ?? ld("datePublished"));
  if (published) return published;
  const updated = valid(meta("article:modified_time|og:updated_time|dateModified|last-modified") ?? ld("dateModified"));
  return updated ? `updated ${updated}` : null;
}

/** Hosts a server should never fetch: this machine and private networks, written as names or IP addresses. */
const blockedHost = (host: string) => /^(localhost|.*\.(localhost|local|internal))$/i.test(host) || /^[\d.]+$/.test(host) || host.includes(":") || host.startsWith("[");

/** Fetch a cited page's text and date. Null when it can't be read (blocked, too slow, not HTML): its claims then rest on the search alone. */
export async function fetchPage(url: string, timeoutMs = 6_000): Promise<{ text: string; date: string | null } | null> {
  try {
    let target = new URL(url);
    for (let hop = 0; hop < 4; hop++) {
      if (!/^https?:$/.test(target.protocol) || blockedHost(target.hostname)) return null;
      // Redirects are followed by hand so every address is checked before it is fetched.
      const res = await fetch(target, { redirect: "manual", signal: AbortSignal.timeout(timeoutMs), headers: { "User-Agent": "Mozilla/5.0 (compatible; CareerAssist/1.0)", Accept: "text/html,text/plain" } });
      const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (next) {
        target = new URL(next, target);
        continue;
      }
      if (!res.ok || !/text\/(html|plain)/i.test(res.headers.get("content-type") ?? "") || Number(res.headers.get("content-length") ?? 0) > 3_000_000) return null;
      const html = (await res.text()).slice(0, 3_000_000);
      return { text: htmlToText(html), date: pageDate(html) };
    }
    return null;
  } catch {
    return null;
  }
}

/** The overview when the search found nothing about this company: typical stages only, naming no source, page, service or other employer. */
export function noSourcesInsights(company: string, role: string): CompanyInsights {
  return {
    isGeneric: true,
    uncertainty: `No sources found for ${company}. Its actual hiring stages for the ${role} role are unknown, so the stages below are a typical UK process, not claims about ${company}.`,
    deadline: null,
    sources: [],
    claims: [],
    stages: [
      { id: "apply", order: 1, name: "Application", description: "Typically a CV, and sometimes a cover letter or form.", tips: ["Check the advert for what to submit and any closing date."] },
      { id: "screening", order: 2, name: "Screening or assessment (varies)", description: "Some employers use tests or a phone call; others do not.", tips: ["If the advert mentions tests, practise similar ones beforehand."] },
      { id: "interview", order: 3, name: "Interview(s)", description: "One or more interviews; format varies.", tips: ["Prepare STAR examples from your CV."] },
      { id: "decision", order: 4, name: "Decision", description: "Outcome communicated; timing unknown.", tips: ["It is reasonable to ask about timelines at interview."] },
    ],
  };
}
