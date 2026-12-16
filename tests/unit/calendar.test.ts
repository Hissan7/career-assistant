import { describe, expect, it } from "vitest";
import { buildIcs, daysBetween, londonToday } from "@/lib/calendar";

describe("deadline countdown", () => {
  it("counts whole days in UK time", () => {
    expect(londonToday(new Date("2026-06-30T23:30:00Z"))).toBe("2026-07-01"); // BST: already 1 July in London
    expect(daysBetween("2026-12-16", "2026-12-23")).toBe(7);
    expect(daysBetween("2026-12-16", "2026-12-16")).toBe(0);
    expect(daysBetween("2026-12-16", "2026-12-10")).toBe(-6);
  });
});

describe("buildIcs", () => {
  it("writes all-day events with reminders, escaped text and CRLF lines", () => {
    const ics = buildIcs(
      [
        { title: "Application deadline: Engineer at Acme, Inc; London", date: "2027-01-31", alarms: ["-P6DT15H", "-PT15H"] },
        { title: "Prepare for: Assessment centre", date: "2027-01-20", description: "From your checklist", alarms: ["PT9H"] },
      ],
      new Date("2026-12-16T10:00:00.000Z"),
    );
    const lines = ics.split("\r\n");
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(lines).toContain("SUMMARY:Application deadline: Engineer at Acme\\, Inc\; London");
    expect(lines).toContain("DTSTART;VALUE=DATE:20270131");
    expect(lines).toContain("DTEND;VALUE=DATE:20270201"); // the next day, across the month end
    expect(lines).toContain("DTSTAMP:20261216T100000Z");
    expect(lines.filter((l) => l === "BEGIN:VALARM")).toHaveLength(3);
    expect(lines).toContain("TRIGGER:PT9H");
    expect(lines.filter((l) => l === "BEGIN:VEVENT")).toHaveLength(2);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(lines.every((l) => l.length <= 75)).toBe(true);
  });
});
