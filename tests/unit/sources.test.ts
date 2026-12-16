import { describe, expect, it, vi } from "vitest";
import { datesIn, datesSupported, fetchPage, htmlToText, pageDate, sourceType, wordsNotOnPages } from "@/lib/ai/sources";

describe("sourceType", () => {
  it.each([
    ["https://www.reddit.com/r/UKJobs/comments/abc/arup_graduate_assessment_centre/", "anecdotal"],
    ["https://old.reddit.com/r/civilengineering/comments/x", "anecdotal"],
    ["https://www.glassdoor.co.uk/Interview/Arup-Interview-Questions-E1.htm", "anecdotal"],
    ["https://app.the-trackr.com/uk-technology/arup", "anecdotal"],
    ["https://www.thestudentroom.co.uk/showthread.php?t=1", "anecdotal"],
    ["https://www.gradcracker.com/forum/arup", "anecdotal"],
    ["https://www.gradcracker.com/hub/arup/graduate-job", "unknown"],
    ["https://www.arup.com/careers", "official"],
    ["https://jobs.arup.com/job/123", "official"],
    ["https://www.youtube.com/watch?v=1", "unknown"],
    ["https://www.harup.com/careers", "unknown"],
  ])("%s is %s", (url, type) => {
    expect(sourceType(url, "Arup")).toBe(type);
  });
});

describe("dates", () => {
  it("reads the common ways pages write dates", () => {
    expect([...datesIn("Advert Closing Date: 22 January 2027")]).toEqual(["2027-01", "2027-01-22"]);
    expect(datesIn("closes on January 22nd, 2027").has("2027-01-22")).toBe(true);
    expect(datesIn("Closing 22/01/2027").has("2027-01-22")).toBe(true);
    expect(datesIn("Opens September 2026").has("2026-09")).toBe(true);
  });

  it("needs the exact date to be on a page", () => {
    const page = "Advert Closing Date: 22 January 2027";
    expect(datesSupported("2026-12-18", [page])).toBe(false);
    expect(datesSupported("2027-01-22", [page])).toBe(true);
    expect(datesSupported("There is an online test.", [])).toBe(true); // no dates, nothing to check
  });
});

describe("page text", () => {
  it("lists claim words the page doesn't contain", () => {
    const page = "Graduate programme: online application, then online tests, then an assessment centre.";
    expect(wordsNotOnPages("Applicants complete online tests.", [page])).toEqual(["complete"]);
    expect(wordsNotOnPages("Only candidates who perform well in the tests reach the assessment centre.", [page])).toEqual(["perform", "well", "reach"]);
  });

  it("strips markup and reads the page's own date", () => {
    expect(htmlToText("<p>Closing&nbsp;date</p><script>x()</script><b>22 Jan 2027</b>")).toBe("Closing date 22 Jan 2027");
    expect(pageDate('<meta content="2025-03-12T10:00:00Z" property="article:published_time">')).toBe("2025-03-12");
    expect(pageDate('<script type="application/ld+json">{"dateModified":"2025-06-01"}</script>')).toBe("updated 2025-06-01");
    expect(pageDate("<p>No date</p>")).toBeNull();
  });
});

describe("fetchPage", () => {
  it("never fetches this machine or a private address, even through a redirect", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://127.0.0.1/admin" } }));
    vi.stubGlobal("fetch", fetch);
    expect(await fetchPage("http://localhost:3000/")).toBeNull();
    expect(await fetchPage("http://169.254.169.254/latest")).toBeNull();
    expect(await fetchPage("https://example.test/moved")).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1); // only the public page; the redirect target is refused
    vi.unstubAllGlobals();
  });
});
