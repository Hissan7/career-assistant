/** Human-readable AI mode for the header. Never claims live AI where the mock provider is active. */
export function modeLabel(): { mock: boolean; live: boolean; chatLive: boolean; label: string } {
  const p = (process.env.AI_PROVIDER ?? "mock").trim().toLowerCase();
  const chatLive = (process.env.CHAT_PROVIDER ?? "mock").trim().toLowerCase() === "openai";
  if (p === "openai") return { mock: false, live: true, chatLive, label: "Live AI (OpenAI) — check every output" };
  if (p !== "mock") return { mock: false, live: false, chatLive, label: `AI provider "${p}" is not supported` };
  return { mock: true, live: false, chatLive, label: chatLive ? "Mock outputs · assistant chat uses OpenAI" : "Mock mode — no external AI calls" };
}
