import { requireUser } from "@/lib/auth";
import { extractText } from "@/lib/documents/parse";
import { ApiError, LIMITS, route } from "@/lib/security/api";

/** Extract text from an uploaded CV. The file is processed in memory and not stored. */
export const POST = route(async (req) => {
  await requireUser();
  if (Number(req.headers.get("content-length") ?? 0) > LIMITS.uploadBytes + 64 * 1024) throw new ApiError(413, "too_large", "Files must be 5 MB or smaller.");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new ApiError(400, "invalid_input", "Choose a file to upload.");
  const result = await extractText(Buffer.from(await file.arrayBuffer()), file.name);
  return Response.json(result);
});
