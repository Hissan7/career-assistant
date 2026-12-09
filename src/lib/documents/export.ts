import { Document, HeadingLevel, Packer, Paragraph } from "docx";
import type { CvSection } from "@/lib/ai/schemas";

// Rebuilds a simple DOCX from the server-owned CV sections. The uploaded layout is not
// preserved. The mock-mode note goes in document properties, not in the CV content.

export async function cvToDocx(sections: CvSection[], mode: string): Promise<Buffer> {
  const children = sections.flatMap((s) => [
    ...(s.title ? [new Paragraph({ text: s.title, heading: HeadingLevel.HEADING_2 })] : []),
    ...s.blocks.map((b) => new Paragraph({ text: b.text, ...(b.bullet ? { bullet: { level: 0 } } : {}) })),
  ]);
  const doc = new Document({
    creator: "CareerAssist AI",
    title: "CV",
    description: `Generated locally by CareerAssist AI (${mode} mode). Contains only the changes you approved.`,
    sections: [{ children }],
  });
  return Packer.toBuffer(doc);
}
