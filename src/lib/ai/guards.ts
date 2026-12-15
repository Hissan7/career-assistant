// Chat requests the app answers itself, before any provider sees them, so a model can never
// claim it changed something (the chat has no way to change the application).

export const ACTION_REFUSAL =
  "I can't change your application or make decisions for you. Use the Accept, Reject and Edit buttons on each suggestion in Step 2 — only changes you approve are exported.";

export function isActionRequest(message: string): boolean {
  const m = message.toLowerCase();
  return (
    /\b(accept|approve|reject|apply|submit|delete|upload)\b.*\b(all|every)\b/.test(m) ||
    /^(please |can you |could you )?(accept|approve|reject|apply|submit|delete|upload|change|edit|send|rewrite)\b/.test(m) ||
    /\b(accept|approve|reject|apply|submit|delete|upload|change|edit|select|tick)\b.*\bfor me\b/.test(m)
  );
}
