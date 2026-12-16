import { inflateRawSync } from "node:zlib";
import mammoth from "mammoth";
import "pdf-parse/worker"; // must load before pdf-parse so its worker is found on serverless hosts (Vercel)
import { PDFParse } from "pdf-parse";
import { getDocument, OPS, VerbosityLevel } from "pdfjs-dist/legacy/build/pdf.mjs";
import { BULLET, isHeading } from "@/lib/documents/structure";
import { ApiError, LIMITS } from "@/lib/security/api";

// Text extraction for uploaded CVs. Only text is extracted: no macros, scripts or
// embedded content are executed, no OCR is attempted, and the original file is not stored.

const MAX_UNZIPPED_BYTES = 50 * 1024 * 1024;

export interface ParsedText {
  text: string;
  warnings: string[];
}

const INJECTION = /(ignore (all |any )?(previous |prior |above )?instructions|system prompt|disregard (the|all|previous)|you are now|act as an? )/i;

export function textWarnings(text: string): string[] {
  const warnings: string[] = [];
  if (INJECTION.test(text))
    warnings.push("Some text looks like an instruction to an AI system. It will be treated only as CV content and never followed.");
  return warnings;
}

/** Join PDF lines that wrap inside a bullet back into one line. A line continues the bullet above it when it isn't a bullet
 * or heading and either starts in lower case or follows a full-width line with no closing punctuation, so an entry such
 * as "Teaching Assistant, Example University" after a short bullet stays its own line. */
export function joinWrappedBullets(text: string): string {
  const lines = text.split("\n");
  const width = Math.max(60, ...lines.map((l) => l.trim().length)); // a wrapped line is near the page's full width; short documents don't set one
  const out: string[] = [];
  let inBullet = false;
  let previous = "";
  for (const line of lines) {
    const t = line.trim();
    const continues =
      inBullet && t && !BULLET.test(line) && !isHeading(line) && (/^[a-z(]/.test(t) || (previous.length >= 0.75 * width && !/[.!?;:]$/.test(previous)));
    if (continues) out[out.length - 1] += ` ${t}`;
    else {
      out.push(line);
      inBullet = BULLET.test(line);
    }
    previous = t;
  }
  return out.join("\n");
}

function normalise(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

const corrupt = () => new ApiError(422, "corrupt_file", "This file appears to be damaged. Try another file or paste your CV text.");

/** Entries listed in a ZIP central directory, read without decompressing anything. */
function zipEntries(buf: Buffer) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw corrupt();
  const entries = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  const list: { name: string; method: number; compressedSize: number; size: number; localOffset: number }[] = [];
  for (let i = 0; i < entries; i++) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== 0x02014b50) throw corrupt();
    const nameLength = buf.readUInt16LE(offset + 28);
    list.push({
      name: buf.toString("utf8", offset + 46, offset + 46 + nameLength),
      method: buf.readUInt16LE(offset + 10),
      compressedSize: buf.readUInt32LE(offset + 20),
      size: buf.readUInt32LE(offset + 24),
      localOffset: buf.readUInt32LE(offset + 42),
    });
    offset += 46 + nameLength + buf.readUInt16LE(offset + 30) + buf.readUInt16LE(offset + 32);
  }
  return list;
}

/** Sum the uncompressed sizes in a ZIP central directory, to refuse decompression bombs before parsing. */
export function zipUncompressedSize(buf: Buffer): number {
  return zipEntries(buf).reduce((total, e) => total + e.size, 0);
}

/** One file from a ZIP (stored or deflated), or null if it isn't there. */
function zipFile(buf: Buffer, name: string): string | null {
  const e = zipEntries(buf).find((x) => x.name === name);
  if (!e || buf.readUInt32LE(e.localOffset) !== 0x04034b50) return null;
  const start = e.localOffset + 30 + buf.readUInt16LE(e.localOffset + 26) + buf.readUInt16LE(e.localOffset + 28);
  const data = buf.subarray(start, start + e.compressedSize);
  if (e.method === 0) return data.toString("utf8");
  return e.method === 8 ? inflateRawSync(data, { maxOutputLength: MAX_UNZIPPED_BYTES }).toString("utf8") : null;
}

const xmlText = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");

/** Text a reader can't see in a DOCX: white, hidden (vanish) or 1pt-or-smaller runs. Consecutive hidden runs in a paragraph are joined.
 * shortcut: run properties only; white set through a style or theme isn't detected. */
export function hiddenDocxText(documentXml: string): string[] {
  const hidden: string[] = [];
  for (const [paragraph] of documentXml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    let run = "";
    for (const [r] of paragraph.matchAll(/<w:r[ >][\s\S]*?<\/w:r>/g)) {
      const props = r.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
      const invisible =
        /<w:color w:val="(?:FFFFFF|ffffff)"/.test(props) || /<w:vanish(?:\/>| w:val="(?:true|1|on)")/.test(props) || /<w:sz w:val="[12]"/.test(props);
      const text = [...r.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => xmlText(m[1])).join("");
      if (invisible) run += text;
      else if (text) {
        if (run.trim()) hidden.push(run.trim());
        run = "";
      }
    }
    if (run.trim()) hidden.push(run.trim());
  }
  return hidden;
}

/** Text a reader can't see in a PDF: white fill, invisible rendering mode or a font under 1pt. Consecutive hidden text is joined.
 * shortcut: white on a white page is assumed, so white text on a coloured background is also flagged (the warning says to add it back). */
export async function hiddenPdfText(data: Uint8Array): Promise<string[]> {
  const doc = await getDocument({ data, verbosity: VerbosityLevel.ERRORS }).promise;
  const shows = new Set<number>([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]);
  const hidden: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const { fnArray, argsArray } = await (await doc.getPage(p)).getOperatorList();
    let state = { white: false, invisible: false, tiny: false };
    const stack: (typeof state)[] = [];
    let run = "";
    fnArray.forEach((fn: number, i: number) => {
      const args = argsArray[i] as unknown[];
      if (fn === OPS.save) stack.push({ ...state });
      else if (fn === OPS.restore) state = stack.pop() ?? state;
      else if (fn === OPS.setFillRGBColor) state.white = String(args[0]).toLowerCase() === "#ffffff";
      else if (fn === OPS.setTextRenderingMode) state.invisible = args[0] === 3 || args[0] === 7;
      else if (fn === OPS.setFont) state.tiny = Math.abs(Number(args[1])) < 1;
      else if (shows.has(fn)) {
        const glyphs = (args.find(Array.isArray) ?? []) as (number | { unicode?: string } | null)[];
        const text = glyphs.map((g) => (typeof g === "number" ? (g < -100 ? " " : "") : (g?.unicode ?? ""))).join("");
        if (state.white || state.invisible || state.tiny) run += `${text} `;
        else if (text.trim()) {
          if (run.trim()) hidden.push(run.trim());
          run = "";
        }
      }
    });
    if (run.trim()) hidden.push(run.trim());
  }
  await doc.destroy();
  return hidden;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Remove each hidden string once from the extracted text (spacing may differ), and say what was removed. */
export function stripHidden(raw: string, hidden: string[]): { text: string; warning: string | null } {
  let text = raw;
  const removed: string[] = [];
  for (const h of hidden.map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x.replace(/\s/g, "").length >= 2)) {
    const pattern = new RegExp(h.split(" ").map(escapeRegExp).join("\\s*"));
    if (pattern.test(text)) {
      text = text.replace(pattern, " ");
      removed.push(h);
    }
  }
  if (!removed.length) return { text, warning: null };
  const shown = removed.join(" … ");
  return {
    text,
    warning: `Hidden text was found in your file and removed: “${shown.length > 200 ? `${shown.slice(0, 200)}…` : shown}”. It isn't in your CV text, so it won't be analysed, shown or exported. If it was meant to be visible (for example white text on a coloured background), add it back in the CV text box.`,
  };
}

export async function extractText(buf: Buffer, filename: string): Promise<ParsedText> {
  if (buf.length === 0) throw new ApiError(400, "empty_file", "The file is empty.");
  if (buf.length > LIMITS.uploadBytes) throw new ApiError(413, "too_large", "Files must be 5 MB or smaller.");
  const ext = filename.toLowerCase().split(".").pop();
  const warnings = ["Check the extracted text carefully: columns, tables and formatting may not be preserved."];
  let raw: string;
  let hidden: string[] = [];
  let isPdf = false;

  if (ext === "pdf") {
    if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new ApiError(415, "bad_signature", "This file is not a valid PDF.");
    const parser = new PDFParse({ data: new Uint8Array(buf) });
    try {
      raw = (await parser.getText()).text;
      hidden = await hiddenPdfText(new Uint8Array(buf));
    } catch {
      throw new ApiError(422, "corrupt_file", "We couldn't read this PDF. Try another file or paste your CV text.");
    } finally {
      await parser.destroy().catch(() => undefined);
    }
    // pdf-parse adds page separators such as "-- 1 of 2 --".
    raw = raw.replace(/^-- \d+ of \d+ --$/gm, "");
    isPdf = true;
  } else if (ext === "docx") {
    if (buf.readUInt32LE(0) !== 0x04034b50) throw new ApiError(415, "bad_signature", "This file is not a valid DOCX document.");
    if (zipUncompressedSize(buf) > MAX_UNZIPPED_BYTES) throw new ApiError(413, "too_large", "This document expands to an unusually large size and was refused.");
    try {
      raw = (await mammoth.extractRawText({ buffer: buf })).value;
      hidden = hiddenDocxText(zipFile(buf, "word/document.xml") ?? "");
    } catch {
      throw new ApiError(422, "corrupt_file", "We couldn't read this document. Try another file or paste your CV text.");
    }
  } else if (ext === "txt") {
    if (buf.includes(0)) throw new ApiError(415, "bad_signature", "This doesn't look like a plain text file.");
    raw = buf.toString("utf8");
  } else {
    throw new ApiError(415, "unsupported_type", "Upload a PDF, DOCX or TXT file, or paste your CV text.");
  }

  // Hidden text (often keywords meant for automated screening) is removed here, so it never reaches the stored CV, the AI or the exports.
  const stripped = stripHidden(raw, hidden);
  if (stripped.warning) warnings.push(stripped.warning);
  const text = normalise(isPdf ? joinWrappedBullets(normalise(stripped.text)) : stripped.text);
  if (text.replace(/\s/g, "").length < 30)
    throw new ApiError(422, "no_text", "No readable text was found. Scanned PDFs are not supported (no OCR). Please paste your CV text instead.");
  if (text.length > LIMITS.cvChars)
    throw new ApiError(413, "text_too_long", `The extracted text is over ${LIMITS.cvChars.toLocaleString("en-GB")} characters. Please paste a shorter version.`);
  return { text, warnings: [...warnings, ...textWarnings(text)] };
}
