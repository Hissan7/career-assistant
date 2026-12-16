// Deadline countdown and an .ics calendar file, made in the browser. Nothing is sent or scheduled by the app.

/** Today's date in the UK, as "YYYY-MM-DD". */
export const londonToday = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(now);

/** Whole days from one "YYYY-MM-DD" date to another (negative when `to` has passed). */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);

export interface CalendarEvent {
  title: string;
  /** An all-day event on this "YYYY-MM-DD" date. */
  date: string;
  description?: string;
  /** Reminder times relative to the start of the day, such as "PT9H" (9am that day) or "-PT15H" (9am the day before). */
  alarms: string[];
}

const escape = (text: string) => text.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
// shortcut: folds by characters, not bytes, so a long line full of accented text can pass 75 octets; calendar apps accept it.
const fold = (line: string) => line.match(/^.{1,75}|.{1,74}/g)!.join("\r\n ");

/** An iCalendar (RFC 5545) file of all-day events with reminders. */
export function buildIcs(events: CalendarEvent[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = (d: string) => d.replace(/-/g, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CareerAssist AI//Reminders//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  events.forEach((e, i) => {
    lines.push("BEGIN:VEVENT", `UID:${stamp}-${i}@careerassist.local`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day(e.date)}`, `DTEND;VALUE=DATE:${day(addDays(e.date, 1))}`, `SUMMARY:${escape(e.title)}`);
    if (e.description) lines.push(`DESCRIPTION:${escape(e.description)}`);
    lines.push("TRANSP:TRANSPARENT");
    for (const trigger of e.alarms) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escape(e.title)}`, `TRIGGER:${trigger}`, "END:VALARM");
    lines.push("END:VEVENT");
  });
  lines.push("END:VCALENDAR");
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
