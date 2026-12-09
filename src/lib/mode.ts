/** Human-readable AI mode for the header. Never claims live AI when the mock provider is active. */
export function modeLabel(): { mock: boolean; label: string } {
  const p = (process.env.AI_PROVIDER ?? "mock").trim().toLowerCase();
  return p === "mock"
    ? { mock: true, label: "Mock mode — no external AI calls" }
    : { mock: false, label: `Live provider "${p}" selected (not available in this build)` };
}
