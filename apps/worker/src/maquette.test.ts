/**
 * J18 — LE JUGE DE MAQUETTE (D-090). Zone QUOTA : ces épreuves existent AVANT que le juge
 * ne tourne en production (CLAUDE.md, TDD sur tout ce qui touche le quota Claude).
 *
 * Trois promesses, et pas une de plus :
 * 1. le verdict s'enregistre, avec les PAGES JOINTES réellement transmises à la passerelle ;
 * 2. un REFUS du juge n'arrête rien — non bloquant par doctrine (docs/08 §2.3) ;
 * 3. le QUOTA fermé, lui, remonte — c'est la seule erreur que la fabrication doit voir.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createLogger } from "@bookforge/shared";
import { loadTemplates } from "@bookforge/prompts";
import type { LlmGateway, LlmRequest } from "@bookforge/llm";
import { jugerMaquette, jugerMaquetteSansBloquer, type ApercuMaquette } from "./maquette";
import type { ExecutorDeps } from "./execute";
import type { RunContext } from "./context";

const log = createLogger({ name: "maquette-test", level: "fatal" });
let racine: string;

let homePrecedent: string | undefined;

beforeAll(() => {
  racine = mkdtempSync(join(tmpdir(), "bookforge-maquette-"));
  // La surcharge OFFICIELLE de la racine de données (paths.ts) : la variable d'environnement.
  homePrecedent = process.env.BOOKFORGE_HOME;
  process.env.BOOKFORGE_HOME = racine;
});

afterAll(() => {
  if (homePrecedent === undefined) delete process.env.BOOKFORGE_HOME;
  else process.env.BOOKFORGE_HOME = homePrecedent;
  rmSync(racine, { recursive: true, force: true });
});

/** Un PNG d'un pixel — le contenu n'importe pas, le TRANSPORT importe. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

const APERCUS: ApercuMaquette[] = [
  { role: "ouverture", png: PIXEL },
  { role: "sommaire", png: PIXEL },
];

const VERDICT = {
  target: "maquette-interieure",
  seen: "Deux pages intérieures d'un broché : une ouverture composée et un sommaire folioté.",
  scores: [
    { criterion: "gris-typographique", score: 8.1, evidence: "Gris régulier." },
    { criterion: "hierarchie-maquette", score: 8.3, evidence: "Niveaux nets." },
    { criterion: "ouvertures-chapitre", score: 8.0, evidence: "Blanc équilibré." },
  ],
  overall: 8.1,
  threshold: 7.5,
  passed: true,
  einkReadable: true,
  secondsToUnderstand: 3,
  textDetected: true,
  decision: "accepter",
  charges: [
    {
      criterion: "gris-typographique",
      severity: "mineur",
      observation: "Deux césures consécutives en bas de page.",
      zone: "bas de la page courante",
      correction: "Casser la seconde césure.",
    },
  ],
};

function contexte(): RunContext {
  return {
    bookId: "livre-maquette-test",
    step: { key: "FABRICATION:fr:print", locale: "fr" },
    options: { title: "Livre d'épreuve" },
    mold: { judges: [] },
    outputs: new Map(),
    pieces: [],
  } as unknown as RunContext;
}

function fauxDeps(run: (request: LlmRequest) => Promise<unknown>): ExecutorDeps & {
  verdicts: unknown[];
  requetes: LlmRequest[];
} {
  const verdicts: unknown[] = [];
  const requetes: LlmRequest[] = [];
  return {
    verdicts,
    requetes,
    prisma: {
      verdict: {
        create: vi.fn(async (args: { data: unknown }) => {
          verdicts.push(args.data);
          return args.data;
        }),
      },
    } as never,
    gateway: {
      run: async (request: LlmRequest) => {
        requetes.push(request);
        return run(request);
      },
    } as unknown as LlmGateway,
    templates: new Map(loadTemplates().map((template) => [template.key, template])),
    log,
  };
}

describe("J18 — le juge de maquette (D-090)", () => {
  it("enregistre un verdict, et la passerelle reçoit les PAGES JOINTES", async () => {
    const deps = fauxDeps(async () => ({ ok: true, data: VERDICT, usage: { durationMs: 1 } }));
    const rendu = await jugerMaquette(deps, "run-1", contexte(), "fr", APERCUS);

    expect(rendu).toBe(true);
    expect(deps.verdicts).toHaveLength(1);
    const verdict = deps.verdicts[0] as Record<string, unknown>;
    expect(verdict.judgeKey).toBe("J18-maquette");
    expect(verdict.targetId).toBe("maquette:fr");
    expect(verdict.score).toBe(8.1);
    expect(verdict.passed).toBe(true);
    // Les pièces jointes : une par aperçu, des fichiers RÉELLEMENT écrits sur le disque.
    const jointes = deps.requetes[0]?.attachments ?? [];
    expect(jointes).toHaveLength(2);
    for (const jointe of jointes) {
      expect(jointe.type).toBe("image");
      expect(jointe.path).toContain("maquette");
    }
  });

  it("un REFUS du juge n'arrête rien — non bloquant par doctrine (docs/08 §2.3)", async () => {
    const deps = fauxDeps(async () => ({
      ok: true,
      data: { ...VERDICT, overall: 4.2, passed: false },
      usage: { durationMs: 1 },
    }));
    // Aucune exception : le refus est TRACÉ, jamais transformé en panne (leçon D-083).
    await jugerMaquetteSansBloquer(deps, "run-2", contexte(), "fr", APERCUS);
    expect((deps.verdicts[0] as Record<string, unknown>).passed).toBe(false);
  });

  it("le QUOTA fermé remonte — la seule erreur que la fabrication doit voir", async () => {
    const deps = fauxDeps(async () => ({
      ok: false,
      failure: { kind: "quota_exhausted", message: "fenêtre fermée" },
    }));
    await expect(
      jugerMaquetteSansBloquer(deps, "run-3", contexte(), "fr", APERCUS),
    ).rejects.toThrow(/Quota atteint/);
  });

  it("un REFUS DE LA GARDE D'ARGENT met aussi J18 en pause (kind conservé, motif en plus)", async () => {
    const deps = fauxDeps(async () => ({
      ok: false,
      failure: { kind: "quota_exhausted", message: "Plafond atteint", motif: "plafond" },
    }));
    const erreur = await jugerMaquetteSansBloquer(deps, "run-3b", contexte(), "fr", APERCUS).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect((erreur as Error).message).toMatch(/Quota atteint/);
    // Le motif voyage : sans lui, le run serait réveillé tout seul au lieu d'être arrêté.
    expect((erreur as { details?: Record<string, unknown> }).details?.["motifGarde"]).toBe(
      "plafond",
    );
  });

  it("toute AUTRE défaillance est avalée : la fabrication a déjà prouvé son PDF", async () => {
    const deps = fauxDeps(async () => ({
      ok: false,
      failure: { kind: "refused", message: "réponse illisible" },
    }));
    await jugerMaquetteSansBloquer(deps, "run-4", contexte(), "fr", APERCUS);
    expect(deps.verdicts).toHaveLength(0);
  });

  it("zéro aperçu = zéro verdict, dit et journalisé — jamais un appel payé pour rien", async () => {
    const deps = fauxDeps(async () => {
      throw new Error("la passerelle ne doit PAS être appelée");
    });
    expect(await jugerMaquette(deps, "run-5", contexte(), "fr", [])).toBe(false);
    expect(deps.requetes).toHaveLength(0);
  });
});
