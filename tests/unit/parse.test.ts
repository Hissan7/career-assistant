import { describe, expect, it } from "vitest";
import { cvToDocx } from "@/lib/documents/export";
import { extractText, zipUncompressedSize } from "@/lib/documents/parse";
import { structureCv } from "@/lib/documents/structure";
import { binaryFixture, fixture } from "../helpers";

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code);

describe("extractText", () => {
  it("extracts text from a PDF", async () => {
    const r = await extractText(binaryFixture("sample-cv.pdf"), "cv.pdf");
    expect(r.text).toContain("BSc Artificial Intelligence");
    expect(r.text).not.toMatch(/-- 1 of 1 --/);
  });

  it("extracts text from a DOCX", async () => {
    const docx = await cvToDocx(structureCv(fixture("jane-doe-cv.txt")), "mock");
    const r = await extractText(docx, "cv.docx");
    expect(r.text).toContain("Worked on a group project using python");
  });

  it("reads plain text and warns about embedded instructions", async () => {
    const r = await extractText(Buffer.from(fixture("malicious-cv.txt")), "cv.txt");
    expect(r.warnings.join(" ")).toMatch(/treated only as CV content/);
  });

  it.each([
    ["empty", Buffer.alloc(0), "cv.pdf", "empty_file"],
    ["oversized", Buffer.alloc(5 * 1024 * 1024 + 1, 1), "cv.txt", "too_large"],
    ["unsupported type", Buffer.from("hello world, this is my CV text"), "cv.exe", "unsupported_type"],
    ["fake PDF", Buffer.from("not really a pdf at all, just text here"), "cv.pdf", "bad_signature"],
    ["fake DOCX", Buffer.from("not really a docx file at all, just text"), "cv.docx", "bad_signature"],
    ["corrupt DOCX", Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(100)]), "cv.docx", "corrupt_file"],
    ["binary as text", Buffer.from([1, 0, 2, 3]), "cv.txt", "bad_signature"],
  ])("rejects %s", async (_n, buf, name, expected) => {
    expect(await code(extractText(buf, name))).toBe(expected);
  });

  it("explains that scanned PDFs are not supported (no OCR)", async () => {
    expect(await code(extractText(binaryFixture("scanned.pdf"), "scan.pdf"))).toBe("no_text");
  });
});

describe("zipUncompressedSize", () => {
  it("reads declared sizes so decompression bombs can be refused", async () => {
    const docx = await cvToDocx(structureCv(fixture("jane-doe-cv.txt")), "mock");
    expect(zipUncompressedSize(docx)).toBeGreaterThan(docx.length);
    // Inflate the first central-directory entry's declared size to 1 GB.
    const bomb = Buffer.from(docx);
    const cd = bomb.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    bomb.writeUInt32LE(1_000_000_000, cd + 24);
    expect(await code(extractText(bomb, "cv.docx"))).toBe("too_large");
  });
});
