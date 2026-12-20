/**
 * LES MODÈLES SUIVENT LE LIVRE (2.4-b) : un livre neuf part sur les nouveaux modèles, un livre
 * déjà commencé garde les anciens, et une étape reprise garde le modèle du début de son livre.
 * Aucun réseau : le transport est injecté et note le modèle réellement demandé.
 */

import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createGateway, type LlmTransport } from "./gateway";
import { LlmQueue } from "./queue";
import type { LlmRequest } from "./types";

const SCHEMA = z.object({ ok: z.boolean() }).strict();

function requete(runId: string | undefined, model: LlmRequest["model"]): LlmRequest {
  return {
    promptKey: "E3-redacteur-chapitre",
    compiled: "Demande.",
    model,
    outputSchema: SCHEMA,
    meta: { ...(runId === undefined ? {} : { runId }), stepKey: "E3", context: "test" },
  };
}

function montage(modelesDuRun?: (runId: string | undefined) => Promise<"anciens" | "nouveaux">) {
  const modeles: string[] = [];
  const transport: LlmTransport = {
    name: "espion",
    send: (input) => {
      modeles.push(input.model);
      return Promise.resolve({ text: '{"ok":true}', approxTokens: 1 });
    },
  };
  const gateway = createGateway({
    transport,
    queue: new LlmQueue(),
    sleep: () => Promise.resolve(),
    ...(modelesDuRun === undefined ? {} : { modelesDuRun }),
  });
  return { gateway, modeles };
}

describe("modèles par livre", () => {
  it("livre neuf = nouveaux modèles ; livre ancien = anciens ; les deux se suivent sans se mêler", async () => {
    const { gateway, modeles } = montage(async (runId) =>
      runId === "run-neuf" ? "nouveaux" : "anciens",
    );
    await gateway.run(requete("run-neuf", "opus"));
    await gateway.run(requete("run-ancien", "opus"));
    await gateway.run(requete("run-neuf", "sonnet"));
    await gateway.run(requete("run-ancien", "sonnet"));
    expect(modeles[0]).toMatch(/opus-5-5/);
    expect(modeles[1]).not.toMatch(/5-5/);
    expect(modeles[2]).toMatch(/sonnet-5-5/);
    expect(modeles[3]).not.toMatch(/5-5/);
  });

  it("sans choix (ou sans run) : anciens modèles, comme avant", async () => {
    const a = montage();
    await a.gateway.run(requete("run-1", "opus"));
    expect(a.modeles[0]).not.toMatch(/5-5/);
    const b = montage(async () => "nouveaux");
    await b.gateway.run(requete(undefined, "opus"));
    expect(b.modeles[0]).not.toMatch(/5-5/);
  });

  it("une panne du choix retombe sur les anciens modèles, sans casser l'appel", async () => {
    const { gateway, modeles } = montage(async () => {
      throw new Error("base en panne");
    });
    const r = await gateway.run(requete("run-1", "opus"));
    expect(r.ok).toBe(true);
    expect(modeles[0]).not.toMatch(/5-5/);
  });

  it("deux appels du même run (reprise) gardent le même modèle", async () => {
    const { gateway, modeles } = montage(async () => "nouveaux");
    await gateway.run(requete("run-neuf", "opus"));
    await gateway.run(requete("run-neuf", "opus"));
    expect(modeles[0]).toBe(modeles[1]);
  });
});
