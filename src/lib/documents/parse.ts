import mammoth from "mammoth";
import "pdf-parse/worker"; // must load before pdf-parse so its worker is found on serverless hosts (Vercel)
import { PDFParse } from "pdf-parse";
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

function normalise(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Sum the uncompressed sizes in a ZIP central directory, to refuse decompression bombs before parsing. */
export function zipUncompressedSize(buf: Buffer): number {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new ApiError(422, "corrupt_file", "This file appears to be damaged. Try another file or paste your CV text.");
  const entries = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  let total = 0;
  for (let i = 0; i < entries; i++) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== 0x02014b50)
      throw new ApiError(422, "corrupt_file", "This file appears to be damaged. Try another file or paste your CV text.");
    total += buf.readUInt32LE(offset + 24);
    offset += 46 + buf.readUInt16LE(offset + 28) + buf.readUInt16LE(offset + 30) + buf.readUInt16LE(offset + 32);
  }
  return total;
}

export async function extractText(buf: Buffer, filename: string): Promise<ParsedText> {
  if (buf.length === 0) throw new ApiError(400, "empty_file", "The file is empty.");
  if (buf.length > LIMITS.uploadBytes) throw new ApiError(413, "too_large", "Files must be 5 MB or smaller.");
  const ext = filename.toLowerCase().split(".").pop();
  const warnings = ["Check the extracted text carefully: columns, tables and formatting may not be preserved."];
  let raw: string;

  if (ext === "pdf") {
    if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new ApiError(415, "bad_signature", "This file is not a valid PDF.");
    const parser = new PDFParse({ data: new Uint8Array(buf) });
    try {
      raw = (await parser.getText()).text;
    } catch {
      throw new ApiError(422, "corrupt_file", "We couldn't read this PDF. Try another file or paste your CV text.");
    } finally {
      await parser.destroy().catch(() => undefined);
    }
    // pdf-parse adds page separators such as "-- 1 of 2 --".
    raw = raw.replace(/^-- \d+ of \d+ --$/gm, "");
  } else if (ext === "docx") {
    if (buf.readUInt32LE(0) !== 0x04034b50) throw new ApiError(415, "bad_signature", "This file is not a valid DOCX document.");
    if (zipUncompressedSize(buf) > MAX_UNZIPPED_BYTES) throw new ApiError(413, "too_large", "This document expands to an unusually large size and was refused.");
    try {
      raw = (await mammoth.extractRawText({ buffer: buf })).value;
    } catch {
      throw new ApiError(422, "corrupt_file", "We couldn't read this document. Try another file or paste your CV text.");
    }
  } else if (ext === "txt") {
    if (buf.includes(0)) throw new ApiError(415, "bad_signature", "This doesn't look like a plain text file.");
    raw = buf.toString("utf8");
  } else {
    throw new ApiError(415, "unsupported_type", "Upload a PDF, DOCX or TXT file, or paste your CV text.");
  }

  const text = normalise(raw);
  if (text.replace(/\s/g, "").length < 30)
    throw new ApiError(422, "no_text", "No readable text was found. Scanned PDFs are not supported (no OCR). Please paste your CV text instead.");
  if (text.length > LIMITS.cvChars)
    throw new ApiError(413, "text_too_long", `The extracted text is over ${LIMITS.cvChars.toLocaleString("en-GB")} characters. Please paste a shorter version.`);
  return { text, warnings: [...warnings, ...textWarnings(text)] };
}
