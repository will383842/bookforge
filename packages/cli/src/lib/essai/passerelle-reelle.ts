/** Passerelle RÉELLE (Claude Max), branchée comme `calibrate --real`. Jamais importée en test. */

import { createClaudeMaxGateway, type LlmGateway } from "@bookforge/llm";

export async function creerPasserelleReelle(): Promise<LlmGateway> {
  const sdk = (await import("@anthropic-ai/claude-agent-sdk")) as unknown as { query: unknown };
  if (typeof sdk.query !== "function") {
    throw new Error("Le Claude Agent SDK n'expose pas `query` : version incompatible.");
  }
  return createClaudeMaxGateway({
    query: sdk.query as Parameters<typeof createClaudeMaxGateway>[0]["query"],
  });
}
