/**
 * Tests des miroirs zod du pipeline (docs/04, docs/06) — fixtures VALIDES ET INVALIDES
 * (docs/16 §1). Chaque schéma exporté par `pipeline.ts` a son `describe`.
 *
 * Zone critique CLAUDE.md : `costTokensSchema` porte les compteurs de consommation
 * Claude (quota) — il est testé sévèrement (bornes, entiers, défauts, clés inconnues).
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ACTIVE_RUN_STATUSES,
  COMMAND_NAMES,
  RUN_KINDS,
  RUN_STATUSES,
  STEP_STATUSES,
  UPDATE_RUN_KINDS,
  appEventDataSchema,
  artifactRefSchema,
  commandNameSchema,
  commandPayloadSchema,
  costTokensSchema,
  promptSnapshotContentSchema,
  runKindSchema,
  runScopeSchema,
  runStatusSchema,
  stepStatusSchema,
} from "./pipeline";

/** Contrat structurel minimal d'un schéma zod — évite un import de `zod` pour rien. */
type Parseur = { safeParse(value: unknown): { success: boolean } };

/** Le schéma REFUSE-t-il cette valeur ? (fixtures invalides, docs/16 §1) */
function rejette(schema: Parseur, value: unknown): boolean {
  return !schema.safeParse(value).success;
}

/** Le schéma ACCEPTE-t-il cette valeur ? */
function accepte(schema: Parseur, value: unknown): boolean {
  return schema.safeParse(value).success;
}

// ---------------------------------------------------------------------------------
// RUN_KINDS — l'arbitrage D-010
// ---------------------------------------------------------------------------------

describe("RUN_KINDS / runKindSchema (DECISIONS D-010, docs/15 §1)", () => {
  /** La liste littérale de D-010, recopiée à la main pour que le test soit un CONTRAT. */
  const KINDS_D010 = [
    "full",
    "update-chapter",
    "update-visuals",
    "retest-artifacts",
    "refresh-facts",
    "translate-sync",
    "refabricate",
    "new-edition-full",
  ] as const;

  it("contient exactement les HUIT `kind` de D-010, sans doublon ni valeur en trop", () => {
    expect([...RUN_KINDS].sort()).toEqual([...KINDS_D010].sort());
    expect(RUN_KINDS).toHaveLength(8);
    expect(new Set(RUN_KINDS).size).toBe(8);
  });

  it("accepte chacun des huit `kind`", () => {
    for (const kind of KINDS_D010) {
      expect(accepte(runKindSchema, kind), `kind refusé : ${kind}`).toBe(true);
    }
  });

  it("connaît `translate-sync` et REJETTE l'ancien nom `translate` (le défaut corrigé par D-010)", () => {
    // docs/04 nommait `translate` ce que docs/15 §1 — normatif sur les mises à jour —
    // appelle `translate-sync`. Retenir `translate` rendrait la ligne « retraduction des
    // seuls chapitres FR modifiés » de docs/15 §1 inexprimable telle qu'elle est écrite.
    expect(accepte(runKindSchema, "translate-sync")).toBe(true);
    expect(rejette(runKindSchema, "translate")).toBe(true);
    expect(RUN_KINDS).not.toContain("translate");
  });

  it("porte les deux `kind` de docs/15 §1 absents de docs/04", () => {
    // Sans eux, deux lignes du tableau de docs/15 §1 seraient inexprimables et le gate
    // du lot 9 (« chaque `kind` de run partiel testé ») serait impossible à satisfaire.
    expect(accepte(runKindSchema, "refresh-facts")).toBe(true);
    expect(accepte(runKindSchema, "new-edition-full")).toBe(true);
  });

  it("rejette les graphies voisines, les casses fantaisistes et les non-chaînes", () => {
    for (const invalide of [
      "translation",
      "update_chapter",
      "updateChapter",
      "Full",
      "FULL",
      "new-edition",
      "",
      " full",
      "full ",
      null,
      undefined,
      42,
      ["full"],
      { kind: "full" },
    ]) {
      expect(rejette(runKindSchema, invalide), `valeur acceptée à tort : ${String(invalide)}`).toBe(
        true,
      );
    }
  });

  it("UPDATE_RUN_KINDS = les sept mises à jour, sans la génération initiale", () => {
    expect(UPDATE_RUN_KINDS).toHaveLength(RUN_KINDS.length - 1);
    expect(UPDATE_RUN_KINDS).not.toContain("full");
    for (const kind of UPDATE_RUN_KINDS) {
      expect(RUN_KINDS).toContain(kind);
      expect(accepte(runKindSchema, kind)).toBe(true);
    }
    // Les sept types du tableau de docs/15 §1, un par ligne.
    expect([...UPDATE_RUN_KINDS].sort()).toEqual(
      [
        "new-edition-full",
        "refabricate",
        "refresh-facts",
        "retest-artifacts",
        "translate-sync",
        "update-chapter",
        "update-visuals",
      ].sort(),
    );
  });
});

// ---------------------------------------------------------------------------------
// Statuts de run et d'étape — cohérence avec le verrou SQL
// ---------------------------------------------------------------------------------

describe("RUN_STATUSES / runStatusSchema et le verrou « un seul run actif » (docs/04 §3, docs/06)", () => {
  const MIGRATION_SQL = readFileSync(
    fileURLToPath(
      new URL(
        "../../../db/prisma/migrations/20260726231000_run_actif_unique_par_livre/migration.sql",
        import.meta.url,
      ),
    ),
    "utf8",
  );

  const TERMINAUX = ["failed", "completed", "cancelled"] as const;

  it("accepte les six statuts de docs/06 §1 et rejette tout le reste", () => {
    expect([...RUN_STATUSES].sort()).toEqual(
      ["cancelled", "completed", "failed", "paused_quota", "paused_user", "running"].sort(),
    );
    for (const status of RUN_STATUSES) {
      expect(accepte(runStatusSchema, status), `statut refusé : ${status}`).toBe(true);
    }
    for (const invalide of ["paused", "pending", "done", "RUNNING", "paused-quota", "", null, 0]) {
      expect(
        rejette(runStatusSchema, invalide),
        `statut accepté à tort : ${String(invalide)}`,
      ).toBe(true);
    }
  });

  it("ACTIVE_RUN_STATUSES = running | paused_quota | paused_user, tous acceptés par le schéma", () => {
    expect([...ACTIVE_RUN_STATUSES].sort()).toEqual(
      ["paused_quota", "paused_user", "running"].sort(),
    );
    for (const status of ACTIVE_RUN_STATUSES) {
      expect(accepte(runStatusSchema, status), `statut actif refusé : ${status}`).toBe(true);
      expect(RUN_STATUSES).toContain(status);
    }
  });

  it("les statuts actifs sont EXACTEMENT ceux de l'index unique partiel de la migration", () => {
    // Le commentaire d'en-tête de `pipeline.ts` promet que code et SQL coïncident. Si un
    // statut « actif » est ajouté d'un seul côté, deux runs concurrents redeviennent
    // possibles sur le même livre — corruption silencieuse du manuscrit (docs/06 §4).
    expect(MIGRATION_SQL).toMatch(/CREATE UNIQUE INDEX/i);
    expect(MIGRATION_SQL).toMatch(/ON "PipelineRun"\s*\(\s*"bookId"\s*\)/i);
    const clauseWhere = /WHERE\s+"status"\s+IN\s*\(([^)]*)\)/i.exec(MIGRATION_SQL);
    expect(clauseWhere, "clause WHERE de l'index partiel introuvable").not.toBeNull();
    const statutsSql = (clauseWhere?.[1] ?? "").match(/'([a-z_]+)'/g)?.map((s) => s.slice(1, -1));
    expect([...(statutsSql ?? [])].sort()).toEqual([...ACTIVE_RUN_STATUSES].sort());
  });

  it("les statuts terminaux n'occupent PAS le verrou (historique de runs illimité)", () => {
    for (const status of TERMINAUX) {
      expect(ACTIVE_RUN_STATUSES).not.toContain(status);
      expect(accepte(runStatusSchema, status), `statut terminal refusé : ${status}`).toBe(true);
    }
    const clauseWhere = /WHERE\s+"status"\s+IN\s*\(([^)]*)\)/i.exec(MIGRATION_SQL)?.[1] ?? "";
    for (const status of TERMINAUX) {
      expect(clauseWhere, `statut terminal dans le verrou : ${status}`).not.toContain(
        `'${status}'`,
      );
    }
  });
});

describe("STEP_STATUSES / stepStatusSchema (docs/06 §1)", () => {
  it("accepte les cinq statuts d'étape de la machine à états", () => {
    expect([...STEP_STATUSES].sort()).toEqual(
      ["done", "failed", "pending", "running", "skipped"].sort(),
    );
    for (const status of STEP_STATUSES) {
      expect(accepte(stepStatusSchema, status), `statut d'étape refusé : ${status}`).toBe(true);
    }
  });

  it("rejette les statuts de RUN appliqués à une étape (les deux vocabulaires sont distincts)", () => {
    // Une étape n'est jamais `paused_quota` : c'est le RUN qui se met en pause, et le
    // worker qui redémarre remet les `running` orphelins en `pending` (docs/06 §1).
    for (const invalide of ["paused_quota", "paused_user", "completed", "cancelled", "", null]) {
      expect(rejette(stepStatusSchema, invalide), `accepté à tort : ${String(invalide)}`).toBe(
        true,
      );
    }
  });
});

// ---------------------------------------------------------------------------------
// runScopeSchema
// ---------------------------------------------------------------------------------

describe("runScopeSchema — `PipelineRun.scope` (docs/04, docs/15)", () => {
  const VALIDE = {
    chapterPositions: [3, 7],
    figKeys: ["fig:cycle-de-vente", "fig:matrice-effort-impact"],
    artifactIds: ["ckq1artefact0001", "ckq1artefact0002"],
    locales: ["fr", "en"],
    reason: "Chiffres 2025 périmés dans les chapitres 3 et 7.",
  };

  it("accepte un périmètre de mise à jour réaliste", () => {
    const result = runScopeSchema.safeParse(VALIDE);
    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual(VALIDE);
  });

  it("comble les quatre listes par défaut sur un objet vide, `reason` restant absent", () => {
    const scope = runScopeSchema.parse({});
    expect(scope).toEqual({
      chapterPositions: [],
      figKeys: [],
      artifactIds: [],
      locales: [],
    });
    expect(scope.reason).toBeUndefined();
  });

  it("ne partage pas ses tableaux par défaut entre deux parses (pas d'aliasing)", () => {
    // Un scope muté par une étape ne doit jamais contaminer le scope d'un autre run.
    const a = runScopeSchema.parse({});
    const b = runScopeSchema.parse({});
    expect(a.chapterPositions).not.toBe(b.chapterPositions);
  });

  it("rejette une clé inconnue — le schéma est `.strict()`", () => {
    expect(rejette(runScopeSchema, { ...VALIDE, chapters: [1] })).toBe(true);
    expect(rejette(runScopeSchema, { chapterPositons: [1] })).toBe(true);
    expect(rejette(runScopeSchema, { reason: "ok", scope: {} })).toBe(true);
  });

  it("rejette des numéros de chapitre négatifs, nuls ou non entiers", () => {
    expect(rejette(runScopeSchema, { chapterPositions: [-1] })).toBe(true);
    expect(rejette(runScopeSchema, { chapterPositions: [1.5] })).toBe(true);
    expect(rejette(runScopeSchema, { chapterPositions: ["3"] })).toBe(true);
    expect(rejette(runScopeSchema, { chapterPositions: [Number.NaN] })).toBe(true);
    // Le champ compte les CHAPITRES, pas les pièces : le premier chapitre est le 1, et
    // le rang 0 désignerait le préambule — une pièce qu'`update-chapter` ne réécrit pas.
    // Accepter 0 laissait passer un décalage d'un rang, c'est-à-dire du quota dépensé sur
    // le chapitre voisin pendant que le vrai défaut reste en place.
    expect(rejette(runScopeSchema, { chapterPositions: [0] })).toBe(true);
    expect(accepte(runScopeSchema, { chapterPositions: [1] })).toBe(true);
  });

  it("rejette une langue hors du couple FR/EN et une locale mal typée", () => {
    expect(rejette(runScopeSchema, { locales: ["de"] })).toBe(true);
    expect(rejette(runScopeSchema, { locales: ["FR"] })).toBe(true);
    expect(rejette(runScopeSchema, { locales: "fr" })).toBe(true);
  });

  it("rejette une racine qui n'est pas un objet", () => {
    for (const invalide of [null, [], "scope", 3, true]) {
      expect(rejette(runScopeSchema, invalide), `accepté à tort : ${String(invalide)}`).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------------
// costTokensSchema — ZONE CRITIQUE : quota Claude (CLAUDE.md)
// ---------------------------------------------------------------------------------

describe("costTokensSchema — `PipelineRun.costTokens`, compteurs de quota (docs/04, docs/05 §3)", () => {
  const VALIDE = {
    byStep: {
      "S1-carte-identite": { calls: 1, approxTokens: 4_200, durationMs: 18_400 },
      "E3-redaction-ch03": { calls: 4, approxTokens: 61_800, durationMs: 246_100 },
    },
    totals: { calls: 5, approxTokens: 66_000, durationMs: 264_500, quotaPauses: 1 },
  };

  it("accepte un relevé de consommation réaliste", () => {
    const result = costTokensSchema.safeParse(VALIDE);
    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual(VALIDE);
  });

  it("traite les champs absents comme des compteurs à ZÉRO, jamais comme `undefined`", () => {
    // Un compteur manquant qui remonterait `undefined` ferait afficher « NaN » dans le
    // modèle coût-temps du wizard (docs/05 §3) ou fausserait une addition silencieusement.
    expect(costTokensSchema.parse({})).toEqual({
      byStep: {},
      totals: { calls: 0, approxTokens: 0, durationMs: 0, quotaPauses: 0 },
    });
    expect(costTokensSchema.parse({ byStep: { S2: {} } }).byStep["S2"]).toEqual({
      calls: 0,
      approxTokens: 0,
      durationMs: 0,
    });
  });

  it("accepte zéro partout (un run qui n'a encore rien consommé)", () => {
    expect(
      accepte(costTokensSchema, {
        byStep: { S1: { calls: 0, approxTokens: 0, durationMs: 0 } },
        totals: { calls: 0, approxTokens: 0, durationMs: 0, quotaPauses: 0 },
      }),
    ).toBe(true);
  });

  it("REJETTE tout compteur négatif — un quota consommé ne se rembourse pas", () => {
    for (const champ of ["calls", "approxTokens", "durationMs"] as const) {
      expect(
        rejette(costTokensSchema, { byStep: { S1: { [champ]: -1 } } }),
        `byStep.${champ} négatif accepté`,
      ).toBe(true);
      expect(
        rejette(costTokensSchema, { totals: { [champ]: -1 } }),
        `totals.${champ} négatif accepté`,
      ).toBe(true);
    }
    expect(rejette(costTokensSchema, { totals: { quotaPauses: -1 } })).toBe(true);
    expect(rejette(costTokensSchema, { totals: { approxTokens: -0.001 } })).toBe(true);
  });

  it("REJETTE les nombres à virgule là où un entier est exigé", () => {
    expect(rejette(costTokensSchema, { totals: { calls: 1.5 } })).toBe(true);
    expect(rejette(costTokensSchema, { totals: { approxTokens: 4_200.7 } })).toBe(true);
    expect(rejette(costTokensSchema, { totals: { durationMs: 18_400.001 } })).toBe(true);
    expect(rejette(costTokensSchema, { totals: { quotaPauses: 0.5 } })).toBe(true);
    expect(rejette(costTokensSchema, { byStep: { S1: { approxTokens: 12.34 } } })).toBe(true);
  });

  it("REJETTE NaN, Infinity et les nombres déguisés en chaîne (aucune coercition)", () => {
    for (const valeur of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "12"]) {
      expect(
        rejette(costTokensSchema, { totals: { approxTokens: valeur } }),
        `totals.approxTokens accepté à tort : ${String(valeur)}`,
      ).toBe(true);
      expect(
        rejette(costTokensSchema, { byStep: { S1: { calls: valeur } } }),
        `byStep.calls accepté à tort : ${String(valeur)}`,
      ).toBe(true);
    }
  });

  it("rejette une clé inconnue à la racine, dans `totals` et dans une entrée de `byStep`", () => {
    expect(rejette(costTokensSchema, { ...VALIDE, costUsd: 1.2 })).toBe(true);
    expect(rejette(costTokensSchema, { totals: { tokens: 10 } })).toBe(true);
    expect(rejette(costTokensSchema, { totals: { calls: 1, quotaPause: 1 } })).toBe(true);
    expect(rejette(costTokensSchema, { byStep: { S1: { calls: 1, cachedTokens: 10 } } })).toBe(
      true,
    );
  });

  it("rejette des structures mal formées (byStep non-objet, entrée non-objet, racine non-objet)", () => {
    expect(rejette(costTokensSchema, { byStep: [] })).toBe(true);
    expect(rejette(costTokensSchema, { byStep: { S1: 42 } })).toBe(true);
    expect(rejette(costTokensSchema, { byStep: { S1: null } })).toBe(true);
    expect(rejette(costTokensSchema, { totals: [] })).toBe(true);
    expect(rejette(costTokensSchema, null)).toBe(true);
    expect(rejette(costTokensSchema, "0")).toBe(true);
  });
});

// ---------------------------------------------------------------------------------
// artifactRefSchema
// ---------------------------------------------------------------------------------

describe("artifactRefSchema — `StepState.artifactRef` (docs/04 §1)", () => {
  const VALIDE = {
    type: "chapter_version",
    ids: ["ckq1chapterversion0007"],
    paths: ["livres/guide-de-test/chapitres/03-le-cadre.md"],
    checksums: { "livres/guide-de-test/chapitres/03-le-cadre.md": "sha256:9f2b" },
  };

  it("accepte une référence d'artefact réaliste", () => {
    const result = artifactRefSchema.safeParse(VALIDE);
    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual(VALIDE);
  });

  it('accepte la forme minimale `{ type: "none" }` et comble les collections', () => {
    // Une étape sans artefact (contrôle, agrégation) doit pouvoir s'écrire sans bruit.
    expect(artifactRefSchema.parse({ type: "none" })).toEqual({
      type: "none",
      ids: [],
      paths: [],
      checksums: {},
    });
  });

  it("accepte les treize types d'artefact déclarés, y compris ceux du banc d'essai", () => {
    for (const type of [
      "chapter_version",
      "asset",
      "export",
      "verdict",
      "compiled_prompts",
      "fact_batch",
      "identity_card",
      "bible",
      "brief_batch",
      "glossary",
      "artifact_test",
      "cover_design",
      "none",
    ]) {
      expect(accepte(artifactRefSchema, { type }), `type refusé : ${type}`).toBe(true);
    }
  });

  it("rejette un type absent, inconnu ou mal typé (forme invalide n°1)", () => {
    expect(rejette(artifactRefSchema, {})).toBe(true);
    expect(rejette(artifactRefSchema, { type: "chapter" })).toBe(true);
    expect(rejette(artifactRefSchema, { type: "ChapterVersion" })).toBe(true);
    expect(rejette(artifactRefSchema, { type: null })).toBe(true);
    expect(rejette(artifactRefSchema, { type: ["asset"] })).toBe(true);
  });

  it("rejette une clé inconnue — le schéma est `.strict()` (forme invalide n°2)", () => {
    expect(rejette(artifactRefSchema, { ...VALIDE, sizeBytes: 1_024 })).toBe(true);
    expect(rejette(artifactRefSchema, { type: "asset", path: "x.png" })).toBe(true);
    expect(rejette(artifactRefSchema, { type: "asset", id: "abc" })).toBe(true);
  });

  it("rejette des collections mal typées : ids, paths, checksums (forme invalide n°3)", () => {
    expect(rejette(artifactRefSchema, { type: "asset", ids: [1, 2] })).toBe(true);
    expect(rejette(artifactRefSchema, { type: "asset", ids: "abc" })).toBe(true);
    expect(rejette(artifactRefSchema, { type: "asset", paths: [null] })).toBe(true);
    expect(rejette(artifactRefSchema, { type: "asset", paths: {} })).toBe(true);
    expect(rejette(artifactRefSchema, { type: "asset", checksums: { "a.png": 42 } })).toBe(true);
    expect(rejette(artifactRefSchema, { type: "asset", checksums: [] })).toBe(true);
  });

  it("rejette une racine qui n'est pas un objet (forme invalide n°4)", () => {
    for (const invalide of [null, undefined, [], "asset", 0]) {
      expect(rejette(artifactRefSchema, invalide), `accepté à tort : ${String(invalide)}`).toBe(
        true,
      );
    }
  });
});

// ---------------------------------------------------------------------------------
// promptSnapshotContentSchema
// ---------------------------------------------------------------------------------

describe("promptSnapshotContentSchema — gel du PromptSet (docs/04, docs/07 §4)", () => {
  const PROMPT_VALIDE = {
    templateKey: "A1-architecture",
    templateVersion: 3,
    model: "opus",
    content: "Tu es l'architecte du livre « Guide de test ». Propose un plan en 3 chapitres.",
    editedByUser: false,
  };

  const VALIDE = {
    frozenAt: "2026-07-26T23:10:00.000Z",
    prompts: [
      PROMPT_VALIDE,
      {
        templateKey: "E3-redaction",
        templateVersion: 1,
        model: "sonnet",
        content: "Rédige le chapitre {{position}} à partir de son brief.",
        editedByUser: true,
      },
    ],
    verification: {
      linterPassed: true,
      judgePassed: true,
      corrections: ["A1 : variable {{philosophie}} non déclarée — corrigée"],
    },
  };

  it("accepte un instantané de prompts réaliste", () => {
    const result = promptSnapshotContentSchema.safeParse(VALIDE);
    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual(VALIDE);
  });

  it("rend `verification` facultative et `editedByUser` par défaut à false", () => {
    const parsed = promptSnapshotContentSchema.parse({
      frozenAt: "2026-07-26T23:10:00.000Z",
      prompts: [
        {
          templateKey: "S1-carte-identite",
          templateVersion: 1,
          model: "opus",
          content: "Établis la carte d'identité du livre.",
        },
      ],
    });
    expect(parsed.verification).toBeUndefined();
    expect(parsed.prompts[0]?.editedByUser).toBe(false);
  });

  it("exige AU MOINS un prompt et un `frozenAt` non vide (forme invalide n°1)", () => {
    // Un instantané vide rendrait le livre non re-générable — c'est toute la raison
    // d'être du gel (docs/07 §4).
    expect(rejette(promptSnapshotContentSchema, { frozenAt: "2026-07-26", prompts: [] })).toBe(
      true,
    );
    expect(rejette(promptSnapshotContentSchema, { frozenAt: "", prompts: [PROMPT_VALIDE] })).toBe(
      true,
    );
    expect(rejette(promptSnapshotContentSchema, { prompts: [PROMPT_VALIDE] })).toBe(true);
    expect(rejette(promptSnapshotContentSchema, { frozenAt: "2026-07-26" })).toBe(true);
  });

  it("rejette un prompt incomplet ou mal typé (forme invalide n°2)", () => {
    const base = { frozenAt: "2026-07-26T23:10:00.000Z" };
    expect(rejette(promptSnapshotContentSchema, { ...base, prompts: [{}] })).toBe(true);
    expect(
      rejette(promptSnapshotContentSchema, {
        ...base,
        prompts: [{ ...PROMPT_VALIDE, templateKey: "" }],
      }),
    ).toBe(true);
    expect(
      rejette(promptSnapshotContentSchema, {
        ...base,
        prompts: [{ ...PROMPT_VALIDE, content: "" }],
      }),
    ).toBe(true);
    expect(
      rejette(promptSnapshotContentSchema, {
        ...base,
        prompts: [{ ...PROMPT_VALIDE, templateVersion: 0 }],
      }),
    ).toBe(true);
    expect(
      rejette(promptSnapshotContentSchema, {
        ...base,
        prompts: [{ ...PROMPT_VALIDE, templateVersion: 1.5 }],
      }),
    ).toBe(true);
    expect(
      rejette(promptSnapshotContentSchema, {
        ...base,
        prompts: [{ ...PROMPT_VALIDE, editedByUser: "oui" }],
      }),
    ).toBe(true);
  });

  it("rejette une intention de modèle hors `opus|sonnet` (forme invalide n°3)", () => {
    const base = { frozenAt: "2026-07-26T23:10:00.000Z" };
    for (const model of ["haiku", "claude-opus-4", "Opus", "gpt-4", "", null]) {
      expect(
        rejette(promptSnapshotContentSchema, {
          ...base,
          prompts: [{ ...PROMPT_VALIDE, model }],
        }),
        `modèle accepté à tort : ${String(model)}`,
      ).toBe(true);
    }
  });

  it("rejette une clé inconnue à la racine, dans un prompt et dans `verification` (n°4)", () => {
    expect(rejette(promptSnapshotContentSchema, { ...VALIDE, promptSetId: "abc" })).toBe(true);
    expect(
      rejette(promptSnapshotContentSchema, {
        ...VALIDE,
        prompts: [{ ...PROMPT_VALIDE, phase: "architecture" }],
      }),
    ).toBe(true);
    expect(
      rejette(promptSnapshotContentSchema, {
        ...VALIDE,
        verification: { linterPassed: true, judgePassed: true, score: 9 },
      }),
    ).toBe(true);
  });

  it("exige les deux verdicts de VÉRIF-PROMPTS quand `verification` est présente (n°5)", () => {
    // Niveau 1 (linter) et niveau 2 (juge) sont deux contrôles distincts : un rapport
    // qui n'en porte qu'un ne dit pas si l'autre a été passé ou omis (docs/07 §4).
    expect(
      rejette(promptSnapshotContentSchema, { ...VALIDE, verification: { linterPassed: true } }),
    ).toBe(true);
    expect(
      rejette(promptSnapshotContentSchema, { ...VALIDE, verification: { judgePassed: true } }),
    ).toBe(true);
    expect(
      rejette(promptSnapshotContentSchema, {
        ...VALIDE,
        verification: { linterPassed: "oui", judgePassed: true },
      }),
    ).toBe(true);
    expect(
      rejette(promptSnapshotContentSchema, {
        ...VALIDE,
        verification: { linterPassed: true, judgePassed: true, corrections: [42] },
      }),
    ).toBe(true);
  });

  it("rejette `prompts` non tableau et une racine non-objet (n°6)", () => {
    expect(
      rejette(promptSnapshotContentSchema, { frozenAt: "2026-07-26", prompts: PROMPT_VALIDE }),
    ).toBe(true);
    for (const invalide of [null, [], "snapshot", 1]) {
      expect(
        rejette(promptSnapshotContentSchema, invalide),
        `accepté à tort : ${String(invalide)}`,
      ).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------------
// commandPayloadSchema
// ---------------------------------------------------------------------------------

describe("COMMAND_NAMES / commandPayloadSchema — `CommandQueue.payload` (docs/02 §3, docs/04)", () => {
  const VALIDE = {
    command: "regenerate-chapter",
    bookId: "ckq1book0001",
    runId: "ckq1run0001",
    stepKey: "E3-redaction-ch03",
    chapterPosition: 3,
    note: "Ton trop technique, viser un dirigeant non spécialiste.",
  };

  it("accepte une commande UI réaliste", () => {
    const result = commandPayloadSchema.safeParse(VALIDE);
    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual(VALIDE);
  });

  it("accepte les douze noms de commande, et seulement eux", () => {
    // Neuf jusqu'au lot 10 ; `import-cover-background` est le dixième — l'import manuel de
    // fond de couverture de docs/11 §3, que le Studio pose et que le worker exécute ;
    // `remove-remark` (3.5-b) est le onzième ; `set-cap` (3.3-b, D-203) le douzième.
    expect(COMMAND_NAMES).toHaveLength(12);
    expect(new Set(COMMAND_NAMES).size).toBe(12);
    expect(COMMAND_NAMES).toContain("set-cap");
    expect(COMMAND_NAMES).toContain("remove-remark");
    expect(COMMAND_NAMES).toContain("import-cover-background");
    for (const command of COMMAND_NAMES) {
      expect(accepte(commandNameSchema, command), `commande refusée : ${command}`).toBe(true);
      expect(accepte(commandPayloadSchema, { command }), `payload refusé : ${command}`).toBe(true);
    }
    for (const invalide of ["delete-book", "start_run", "startRun", "pause", "", null]) {
      expect(rejette(commandNameSchema, invalide), `commande acceptée : ${String(invalide)}`).toBe(
        true,
      );
      expect(rejette(commandPayloadSchema, { command: invalide })).toBe(true);
    }
  });

  it("porte l'`assetId` de l'import de fond de couverture (docs/11 §3)", () => {
    // Le contrat que le Studio et le worker partagent : l'action de l'écran couverture pose
    // `bookId`, `editionId` et `assetId`. Sans le champ, `.strict()` refuserait la charge
    // utile et le bouton serait muet — la panne la plus difficile à diagnostiquer.
    expect(
      accepte(commandPayloadSchema, {
        command: "import-cover-background",
        bookId: "ckq1book0001",
        editionId: "ckq1edition0001",
        assetId: "ckq1asset0001",
      }),
    ).toBe(true);
    // Optionnel : la source de vérité reste `CoverDesign.chosenBgAssetId`, le champ recoupe.
    expect(accepte(commandPayloadSchema, { command: "import-cover-background" })).toBe(true);
    expect(rejette(commandPayloadSchema, { command: "import-cover-background", assetId: 7 })).toBe(
      true,
    );
  });

  it("exige le nom de commande : un payload sans `command` est refusé", () => {
    expect(rejette(commandPayloadSchema, {})).toBe(true);
    expect(rejette(commandPayloadSchema, { bookId: "ckq1book0001" })).toBe(true);
  });

  it("n'accepte que les trois décisions d'arbitrage de docs/08 §2", () => {
    for (const decision of ["accept", "reject", "rewrite"]) {
      expect(
        accepte(commandPayloadSchema, {
          command: "arbitrate-verdict",
          verdictId: "ckq1verdict0001",
          decision,
        }),
        `décision refusée : ${decision}`,
      ).toBe(true);
    }
    // « Aucun abaissement de seuil » : abaisser un seuil n'est pas une décision d'arbitrage.
    for (const decision of ["lower-threshold", "accepter", "Accept", "skip", ""]) {
      expect(
        rejette(commandPayloadSchema, { command: "arbitrate-verdict", decision }),
        `décision acceptée à tort : ${decision}`,
      ).toBe(true);
    }
  });

  it("rejette une position de chapitre négative ou non entière", () => {
    expect(
      rejette(commandPayloadSchema, { command: "regenerate-chapter", chapterPosition: -1 }),
    ).toBe(true);
    expect(
      rejette(commandPayloadSchema, { command: "regenerate-chapter", chapterPosition: 2.5 }),
    ).toBe(true);
    expect(
      rejette(commandPayloadSchema, { command: "regenerate-chapter", chapterPosition: "3" }),
    ).toBe(true);
    expect(
      accepte(commandPayloadSchema, { command: "regenerate-chapter", chapterPosition: 0 }),
    ).toBe(true);
  });

  /**
   * docs/15 §1 pose sept types de mise à jour, et l'UI doit pouvoir les demander. Le
   * champ s'appelle `runKind`, jamais `kind` : ce dernier reste refusé, parce qu'il a
   * déjà un sens ailleurs dans le dépôt et qu'un même mot pour deux choses finit toujours
   * par désigner la mauvaise.
   */
  it("porte le type de run et son périmètre, pour les mises à jour de docs/15 §1", () => {
    expect(
      accepte(commandPayloadSchema, {
        command: "start-run",
        bookId: "ckq1book0001",
        runKind: "update-chapter",
        scope: { chapterPositions: [3, 7], reason: "Chiffres de 2024 périmés." },
      }),
    ).toBe(true);
    // Un run sans type reste un run complet : c'est le comportement d'origine.
    expect(accepte(commandPayloadSchema, { command: "start-run", bookId: "b" })).toBe(true);
    // Mais un type inventé est refusé — il produirait un plan que personne ne sait bâtir.
    expect(rejette(commandPayloadSchema, { command: "start-run", runKind: "update-cover" })).toBe(
      true,
    );
    expect(rejette(commandPayloadSchema, { command: "start-run", scope: { chapitres: [3] } })).toBe(
      true,
    );
  });

  it("rejette une clé inconnue — le schéma est `.strict()`", () => {
    expect(rejette(commandPayloadSchema, { ...VALIDE, priority: 1 })).toBe(true);
    expect(rejette(commandPayloadSchema, { command: "start-run", kind: "full" })).toBe(true);
    expect(rejette(commandPayloadSchema, { command: "start-run", book_id: "x" })).toBe(true);
  });

  /**
   * Le point de contrôle final (docs/14 §2) rend une décision sur UNE ÉDITION et, quand
   * elle est négative, sur des PIÈCES nommées : « vos notes deviennent des consignes de
   * réécriture CIBLÉE ». Un livre porte plusieurs éditions (une par langue, docs/12 §2, et
   * une par version) : une décision qui ne dit pas laquelle est inapplicable. Et une
   * consigne sans cible relance le livre entier — c'est-à-dire du quota dépensé là où
   * personne ne l'a demandé.
   */
  it("porte l'édition et les pièces visées par une décision de point de contrôle", () => {
    expect(
      accepte(commandPayloadSchema, {
        command: "approve-checkpoint",
        bookId: "ckq1book0001",
        editionId: "ckq1edition0001",
        decision: "accept",
      }),
    ).toBe(true);
    expect(
      accepte(commandPayloadSchema, {
        command: "approve-checkpoint",
        bookId: "ckq1book0001",
        editionId: "ckq1edition0001",
        decision: "reject",
        note: "Le chapitre 3 promet une méthode et n'en donne aucune.",
        targets: ["ckq1chapter0003"],
      }),
    ).toBe(true);
    // Une liste de cibles VIDE est refusée : elle prétend cibler et ne cible rien.
    expect(
      rejette(commandPayloadSchema, {
        command: "approve-checkpoint",
        editionId: "ckq1edition0001",
        targets: [],
      }),
    ).toBe(true);
    for (const invalide of ["ckq1chapter0003", [""], [42], [null]]) {
      expect(
        rejette(commandPayloadSchema, { command: "approve-checkpoint", targets: invalide }),
        `cibles acceptées à tort : ${JSON.stringify(invalide)}`,
      ).toBe(true);
    }
    expect(rejette(commandPayloadSchema, { command: "approve-checkpoint", editionId: 7 })).toBe(
      true,
    );
  });

  it("rejette des identifiants mal typés et une racine non-objet", () => {
    expect(rejette(commandPayloadSchema, { command: "start-run", bookId: 42 })).toBe(true);
    expect(rejette(commandPayloadSchema, { command: "pause-run", runId: null })).toBe(true);
    expect(rejette(commandPayloadSchema, { command: "retry-step", stepKey: ["E3"] })).toBe(true);
    expect(rejette(commandPayloadSchema, { command: "cancel-run", note: 0 })).toBe(true);
    for (const invalide of [null, [], "start-run", 7]) {
      expect(rejette(commandPayloadSchema, invalide), `accepté à tort : ${String(invalide)}`).toBe(
        true,
      );
    }
  });
});

// ---------------------------------------------------------------------------------
// appEventDataSchema
// ---------------------------------------------------------------------------------

describe("appEventDataSchema — `AppEvent.data` (docs/18 §3, docs/06 §6)", () => {
  const VALIDE = {
    runId: "ckq1run0001",
    bookId: "ckq1book0001",
    stepKey: "E3-redaction-ch03",
    progress: 0.42,
    durationMs: 246_100,
    error: "LLM_QUOTA_EXHAUSTED",
    details: { tentative: 2, reprise: true, jusquA: "2026-07-27T00:10:00.000Z", cause: null },
  };

  it("accepte un contexte d'événement réaliste", () => {
    const result = appEventDataSchema.safeParse(VALIDE);
    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual(VALIDE);
  });

  it("accepte un contexte vide : tous les champs sont facultatifs", () => {
    expect(appEventDataSchema.parse({})).toEqual({});
  });

  it("borne la progression à [0, 1] — une barre honnête (docs/06 §6)", () => {
    expect(accepte(appEventDataSchema, { progress: 0 })).toBe(true);
    expect(accepte(appEventDataSchema, { progress: 1 })).toBe(true);
    expect(accepte(appEventDataSchema, { progress: 0.999 })).toBe(true);
    expect(rejette(appEventDataSchema, { progress: -0.01 })).toBe(true);
    expect(rejette(appEventDataSchema, { progress: 1.01 })).toBe(true);
    expect(rejette(appEventDataSchema, { progress: 42 })).toBe(true);
    expect(rejette(appEventDataSchema, { progress: "0.5" })).toBe(true);
    expect(rejette(appEventDataSchema, { progress: Number.NaN })).toBe(true);
  });

  it("exige une durée entière positive", () => {
    expect(accepte(appEventDataSchema, { durationMs: 0 })).toBe(true);
    expect(rejette(appEventDataSchema, { durationMs: -1 })).toBe(true);
    expect(rejette(appEventDataSchema, { durationMs: 12.5 })).toBe(true);
    expect(rejette(appEventDataSchema, { durationMs: "12" })).toBe(true);
  });

  it("n'accepte dans `details` que des valeurs scalaires (jamais un objet imbriqué)", () => {
    // `details` est du contexte de journal, pas un dépotoir : une structure imbriquée
    // échapperait à la rédaction des secrets du logger (docs/18 §1).
    expect(accepte(appEventDataSchema, { details: { a: "x", b: 1, c: true, d: null } })).toBe(true);
    expect(accepte(appEventDataSchema, { details: {} })).toBe(true);
    expect(rejette(appEventDataSchema, { details: { nested: { a: 1 } } })).toBe(true);
    expect(rejette(appEventDataSchema, { details: { list: [1, 2] } })).toBe(true);
    expect(rejette(appEventDataSchema, { details: { fn: undefined } })).toBe(true);
    expect(rejette(appEventDataSchema, { details: [] })).toBe(true);
    expect(rejette(appEventDataSchema, { details: "libre" })).toBe(true);
  });

  it("rejette une clé inconnue — le schéma est `.strict()`", () => {
    // `message` est légitimement refusé ici : il a sa propre colonne dans `AppEvent`
    // (docs/04). `status`, lui, n'avait de place NULLE PART — défaut trouvé par l'escouade
    // et corrigé dans la foulée (lot 1) : sans lui, journaliser une transition de docs/06
    // §6 échouait à la validation, et le journal de docs/18 §3 restait vide de l'essentiel.
    expect(rejette(appEventDataSchema, { message: "étape terminée" })).toBe(true);
    expect(rejette(appEventDataSchema, { run_id: "ckq1run0001" })).toBe(true);
    expect(rejette(appEventDataSchema, { level: "warn" })).toBe(true);
  });

  it("porte le `status` de la transition de docs/06 §6, borné aux statuts d'étape", () => {
    for (const statut of STEP_STATUSES) {
      expect(accepte(appEventDataSchema, { ...VALIDE, status: statut })).toBe(true);
    }
    // Le vocabulaire des runs n'est PAS celui des étapes : un événement d'étape ne peut
    // pas se déclarer `paused_quota`, qui n'existe qu'au niveau du run.
    expect(rejette(appEventDataSchema, { ...VALIDE, status: "paused_quota" })).toBe(true);
    expect(rejette(appEventDataSchema, { ...VALIDE, status: "" })).toBe(true);
  });

  it("rejette des identifiants mal typés et une racine non-objet", () => {
    expect(rejette(appEventDataSchema, { runId: 1 })).toBe(true);
    expect(rejette(appEventDataSchema, { bookId: null })).toBe(true);
    expect(rejette(appEventDataSchema, { stepKey: ["E3"] })).toBe(true);
    expect(rejette(appEventDataSchema, { error: { code: "X" } })).toBe(true);
    for (const invalide of [null, [], "data", 3, false]) {
      expect(rejette(appEventDataSchema, invalide), `accepté à tort : ${String(invalide)}`).toBe(
        true,
      );
    }
  });
});

describe("runScopeSchema — remarques de l'auteur (3.5-a)", () => {
  const remarque = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: "r1",
    cible: "promesse",
    texte: "Plus de promesse concrète.",
    le: "2026-12-19T10:00:00.000Z",
    ...extra,
  });

  it("accepte une remarque sur la promesse et sur le sommaire, sans chapitre", () => {
    expect(accepte(runScopeSchema, { remarques: [remarque()] })).toBe(true);
    expect(accepte(runScopeSchema, { remarques: [remarque({ cible: "sommaire" })] })).toBe(true);
  });

  it("exige `chapitre` si et seulement si la cible est « chapitre »", () => {
    expect(rejette(runScopeSchema, { remarques: [remarque({ cible: "chapitre" })] })).toBe(true);
    expect(
      accepte(runScopeSchema, { remarques: [remarque({ cible: "chapitre", chapitre: 3 })] }),
    ).toBe(true);
    expect(rejette(runScopeSchema, { remarques: [remarque({ chapitre: 3 })] })).toBe(true);
    expect(
      rejette(runScopeSchema, { remarques: [remarque({ cible: "chapitre", chapitre: 0 })] }),
    ).toBe(true);
  });

  it("borne le texte à 5 000 caractères (arbitrage du pilote), sans troncature", () => {
    expect(accepte(runScopeSchema, { remarques: [remarque({ texte: "x".repeat(5000) })] })).toBe(
      true,
    );
    expect(rejette(runScopeSchema, { remarques: [remarque({ texte: "x".repeat(5001) })] })).toBe(
      true,
    );
    expect(rejette(runScopeSchema, { remarques: [remarque({ texte: "" })] })).toBe(true);
  });

  it("refuse une cible inconnue, une date invalide, une clé inconnue et plus de 50 remarques", () => {
    expect(rejette(runScopeSchema, { remarques: [remarque({ cible: "titre" })] })).toBe(true);
    expect(rejette(runScopeSchema, { remarques: [remarque({ le: "hier" })] })).toBe(true);
    expect(rejette(runScopeSchema, { remarques: [remarque({ titre: "autre" })] })).toBe(true);
    expect(
      rejette(runScopeSchema, { remarques: Array.from({ length: 51 }, () => remarque()) }),
    ).toBe(true);
    expect(
      accepte(runScopeSchema, { remarques: Array.from({ length: 50 }, () => remarque()) }),
    ).toBe(true);
  });

  it("un scope sans remarques reste valide et n'en invente pas", () => {
    expect(runScopeSchema.parse({}).remarques).toBeUndefined();
  });
});
