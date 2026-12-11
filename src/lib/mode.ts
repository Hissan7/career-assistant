/** Human-readable AI mode for the header. Never claims live AI where the mock provider is active. */
export function modeLabel(): { mock: boolean; chatLive: boolean; label: string } {
  const p = (process.env.AI_PROVIDER ?? "mock").trim().toLowerCase();
  const chatLive = (process.env.CHAT_PROVIDER ?? "mock").trim().toLowerCase() === "openai";
  if (p !== "mock") return { mock: false, chatLive, label: `Live provider "${p}" selected (not available in this build)` };
  return { mock: true, chatLive, label: chatLive ? "Mock outputs · assistant chat uses OpenAI" : "Mock mode — no external AI calls" };
}
