import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ProviderConfigError } from "@/lib/ai/provider";

export const LIMITS = {
  uploadBytes: 5 * 1024 * 1024,
  cvChars: 50_000,
  advertChars: 20_000,
  chatChars: 2_000,
  answerChars: 5_000,
  coverLetterChars: 10_000,
  jsonBytes: 200_000,
  chatHistory: 20,
};

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = () => new ApiError(404, "not_found", "Not found.");

type Ctx = { params: Promise<Record<string, string>> };

/**
 * Wrap a route handler: same-origin check for state-changing requests, and consistent
 * safe errors ({code, message, requestId}). Logs never include request bodies.
 */
export function route(fn: (req: Request, ctx: Ctx) => Promise<Response>) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    const requestId = randomUUID();
    try {
      if (req.method !== "GET" && req.method !== "HEAD") {
        const origin = req.headers.get("origin");
        if (origin && origin !== new URL(req.url).origin)
          throw new ApiError(403, "forbidden_origin", "Cross-site request refused.");
      }
      return await fn(req, ctx);
    } catch (err) {
      if (err instanceof ApiError) return Response.json({ code: err.code, message: err.message, requestId }, { status: err.status });
      if (err instanceof z.ZodError)
        return Response.json({ code: "invalid_input", message: err.issues[0]?.message ?? "Invalid input.", requestId }, { status: 400 });
      if (err instanceof ProviderConfigError)
        return Response.json({ code: "provider_unavailable", message: err.message, requestId }, { status: 503 });
      console.error(`[${requestId}] ${req.method} ${new URL(req.url).pathname} failed:`, err instanceof Error ? err.name : "unknown");
      return Response.json({ code: "server_error", message: "Something went wrong. Please try again.", requestId }, { status: 500 });
    }
  };
}

export async function readJson<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  const text = await req.text();
  if (text.length > LIMITS.jsonBytes) throw new ApiError(413, "too_large", "Request is too large.");
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(400, "invalid_json", "Request body must be JSON.");
  }
  return schema.parse(body);
}

// shortcut: in-memory lock and rate limit only work for a single local server process; use a shared store if deployed.
const running = new Set<string>();
export async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (running.has(key)) throw new ApiError(409, "in_progress", "This is already being generated. Please wait.");
  running.add(key);
  try {
    return await fn();
  } finally {
    running.delete(key);
  }
}

const attempts = new Map<string, number[]>();
export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const recent = (attempts.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) throw new ApiError(429, "rate_limited", "Too many attempts. Please wait a few minutes and try again.");
  recent.push(now);
  attempts.set(key, recent);
}
export function clearRateLimit(key: string) {
  attempts.delete(key);
}
