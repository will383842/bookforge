/**
 * Le gel du PromptSet (docs/07 §4, « Traçabilité »).
 *
 * Ces tests ne visent pas le chemin heureux — il est trivial. Ils visent la seule chose qui
 * rende un gel utile six mois plus tard : qu'il ÉCHOUE quand il est incomplet, plutôt que de
 * s'archiver en silence et de mentir au moment où on essaiera de rejouer le livre.
 */

import { describe, expect, it } from "vitest";
import { BookForgeError } from "@bookforge/shared";
import type { ModelIntent, PromptSnapshotContent } from "@bookforge/shared";
import type { CompiledPrompt } from "./compiler";
import type { JudgeResult } from "./judge";
import type { LintReport } from "./linter";
import type { PromptTemplate } from "./template";
import {
  buildSnapshot,
  parseSnapshotContent,
  snapshotDiff,
  verifySnapshot,
  type SnapshotEntry,
  type VersionedTemplate,
} from "./snapshot";

const LINT_OK: LintReport = { ok: true, errors: [], warnings: [] };
const GEL_LE = "2026-08-04T10:00:00.000Z";

function gabarit(key: string, model: ModelIntent = "opus"): PromptTemplate {
  return {
    key,
    phase: "strategie",
    model,
    variables: [],
    outputSchema: "identityCardSchema",
    selfChecks: ["vérifier"],
    body: `corps de ${key}`,
  };
}

function compile(key: string, content: string, editedByUser = false): CompiledPrompt {
  return { key, content, unresolved: [], unused: [], editedByUser };
}

function entree(
  key: string,
  options: { version?: number; content?: string; model?: ModelIntent; editedByUser?: boolean } = {},
): SnapshotEntry {
  return {
    template: gabarit(key, options.model ?? "opus"),
    version: options.version ?? 1,
    compiled: compile(key, options.content ?? `texte compilé de ${key}`, options.editedByUser),
  };
}

function gel(entries: readonly SnapshotEntry[], frozenAt = GEL_LE): PromptSnapshotContent {
  return buildSnapshot(entries, { lint: LINT_OK, frozenAt });
}

describe("buildSnapshot — le gel du PromptSet (docs/07 §4)", () => {
  it("fige contenu compilé, version, modèle et édition manuelle", () => {
    const content = buildSnapshot(
      [
        entree("S1", { version: 3, content: "Rôle : stratège." }),
        entree("E3", { model: "sonnet" }),
      ],
      { lint: LINT_OK, frozenAt: GEL_LE },
    );

    expect(content.frozenAt).toBe(GEL_LE);
    expect(content.prompts).toEqual([
      {
        templateKey: "E3",
        templateVersion: 1,
        model: "sonnet",
        content: "texte compilé de E3",
        editedByUser: false,
      },
      {
        templateKey: "S1",
        templateVersion: 3,
        model: "opus",
        content: "Rôle : stratège.",
        editedByUser: false,
      },
    ]);
  });

  it("conserve la marque d'édition manuelle, qui survit aux recompilations (docs/07 §1)", () => {
    const content = gel([entree("W2", { editedByUser: true })]);
    expect(content.prompts[0]?.editedByUser).toBe(true);
  });

  it("ordonne les prompts par clé, pour que deux gels soient comparables tels quels", () => {
    const content = gel([entree("Z8"), entree("A1"), entree("E0")]);
    expect(content.prompts.map((prompt) => prompt.templateKey)).toEqual(["A1", "E0", "Z8"]);
  });

  it("accepte une Date et la normalise en ISO-8601 UTC", () => {
    const content = buildSnapshot([entree("S1")], {
      lint: LINT_OK,
      frozenAt: new Date("2026-08-04T10:00:00Z"),
    });
    expect(content.frozenAt).toBe(GEL_LE);
  });

  it("date le gel de maintenant quand l'instant n'est pas fourni", () => {
    const avant = Date.now();
    const content = buildSnapshot([entree("S1")], { lint: LINT_OK });
    const fige = Date.parse(content.frozenAt);
    expect(Number.isNaN(fige)).toBe(false);
    expect(fige).toBeGreaterThanOrEqual(avant - 1000);
  });
});

describe("buildSnapshot — ce qui doit ÉCHOUER bruyamment", () => {
  it("refuse un gel vide : le schéma exige au moins un prompt", () => {
    expect(() => buildSnapshot([], { lint: LINT_OK })).toThrowError(BookForgeError);
    expect(() => buildSnapshot([], { lint: LINT_OK })).toThrowError(/promptSnapshotContentSchema/);
  });

  it("refuse un prompt compilé vide — un gel de rien n'est pas un gel", () => {
    expect(() => gel([entree("S1", { content: "" })])).toThrowError(/promptSnapshotContentSchema/);
  });

  it("refuse un gabarit fourni deux fois, en nommant la clé", () => {
    expect(() => gel([entree("S1"), entree("S1", { version: 2 })])).toThrowError(
      /« S1 » est fourni deux fois/,
    );
  });

  it("refuse un texte compilé dont la clé ne correspond pas au gabarit", () => {
    // Figer le texte de E3 sous la clé de E1 rendrait le livre « re-générable », mais faux.
    const bancal: SnapshotEntry = {
      template: gabarit("E1"),
      version: 1,
      compiled: compile("E3", "texte de E3"),
    };
    expect(() => gel([bancal])).toThrowError(/« E3 » ne correspond pas au gabarit « E1 »/);
  });

  it("refuse une version absente du catalogue de versions (0, négative ou décimale)", () => {
    for (const version of [0, -1, 1.5, Number.NaN]) {
      expect(() => gel([entree("S1", { version })]), `version ${version}`).toThrowError(
        BookForgeError,
      );
    }
  });

  it("refuse un gel auquel il manque un gabarit attendu, et dit lequel", () => {
    // Le cas qui ne se verrait sinon qu'au moment de rejouer le livre, six mois trop tard.
    expect(() =>
      buildSnapshot([entree("S1"), entree("S2")], {
        lint: LINT_OK,
        frozenAt: GEL_LE,
        expectedKeys: ["S1", "S2", "S3", "E0"],
      }),
    ).toThrowError(/manquant\(s\) — S3, E0/);
  });

  it("accepte le gel quand toutes les clés attendues sont là", () => {
    const content = buildSnapshot([entree("S1"), entree("S2")], {
      lint: LINT_OK,
      frozenAt: GEL_LE,
      expectedKeys: ["S1", "S2"],
    });
    expect(content.prompts).toHaveLength(2);
  });

  it("refuse une date de gel inexploitable", () => {
    expect(() => gel([entree("S1")], "pas une date")).toThrowError(/n'est pas une date/);
  });

  it("porte le code d'erreur stable du domaine", () => {
    try {
      gel([entree("S1"), entree("S1")]);
      expect.unreachable("le gel aurait dû être refusé");
    } catch (error) {
      expect(error).toBeInstanceOf(BookForgeError);
      expect((error as BookForgeError).code).toBe("CONFIG_INVALID");
    }
  });
});

describe("buildSnapshot — la trace de VÉRIF-PROMPTS (docs/07 §4)", () => {
  it("écrit toujours la vérification : l'omettre ferait passer « non vérifié » pour « rien à signaler »", () => {
    const content = gel([entree("S1")]);
    expect(content.verification).toEqual({
      linterPassed: true,
      judgePassed: false,
      corrections: [],
    });
  });

  it("ne déclare PAS le juge passé quand le juge n'a pas tourné", () => {
    // Une absence n'est jamais un succès : un juge qui n'a pas tourné n'a rien approuvé.
    const content = gel([entree("S1")]);
    expect(content.verification?.judgePassed).toBe(false);
  });

  it("déclare le juge passé quand il a rendu un rapport sans blocage", () => {
    const judge: JudgeResult = {
      ok: true,
      report: { findings: [], summary: "jeu de prompts sain" },
      toRecompile: [],
    };
    const content = buildSnapshot([entree("S1")], { lint: LINT_OK, frozenAt: GEL_LE, judge });
    expect(content.verification?.judgePassed).toBe(true);
    expect(content.verification?.corrections).toEqual([]);
  });

  it("archive POURQUOI le linter a échoué, pas seulement qu'il a échoué", () => {
    const lint: LintReport = {
      ok: false,
      errors: [
        {
          promptKey: "E3",
          code: "VARIABLE_NON_RESOLUE",
          message: "Variables non résolues : bible.",
        },
      ],
      warnings: [
        { promptKey: "S1", code: "VARIABLE_INUTILISEE", message: "Variables inutilisées : moule." },
      ],
    };
    const content = buildSnapshot([entree("E3")], { lint, frozenAt: GEL_LE });

    expect(content.verification?.linterPassed).toBe(false);
    expect(content.verification?.corrections).toEqual([
      "linter VARIABLE_NON_RESOLUE (E3) : Variables non résolues : bible.",
      "linter (avertissement) VARIABLE_INUTILISEE (S1) : Variables inutilisées : moule.",
    ]);
  });

  it("archive les corrections du juge, avec leur gravité et les clés visées", () => {
    const judge: JudgeResult = {
      ok: false,
      report: {
        findings: [
          {
            promptKeys: ["E1", "E3"],
            severity: "bloquante",
            issue: "Le ton de E3 contredit E1.",
            fix: "Aligner la consigne de ton de E3 sur E1.",
          },
        ],
        summary: "une contradiction",
      },
      toRecompile: ["E1", "E3"],
    };
    const content = buildSnapshot([entree("E1"), entree("E3")], {
      lint: LINT_OK,
      frozenAt: GEL_LE,
      judge,
    });

    expect(content.verification?.judgePassed).toBe(false);
    expect(content.verification?.corrections).toEqual([
      "juge bloquante (E1, E3) : Aligner la consigne de ton de E3 sur E1.",
    ]);
  });

  it("garde la trace d'un juge qui n'a PAS pu se prononcer", () => {
    // `judgePrompts` distingue « défauts trouvés » de « pas de verdict » : le gel aussi.
    const judge: JudgeResult = {
      ok: false,
      toRecompile: [],
      error: "LLM_QUOTA_REACHED — quota atteint",
    };
    const content = buildSnapshot([entree("S1")], { lint: LINT_OK, frozenAt: GEL_LE, judge });

    expect(content.verification?.judgePassed).toBe(false);
    expect(content.verification?.corrections).toEqual([
      "juge non concluant : LLM_QUOTA_REACHED — quota atteint",
    ]);
  });
});

describe("snapshotDiff — ce que l'écran Prompts affiche (docs/07 §5)", () => {
  it("ne voit aucun écart entre deux gels identiques", () => {
    const diff = snapshotDiff(gel([entree("S1"), entree("E3")]), gel([entree("S1"), entree("E3")]));
    expect(diff.identical).toBe(true);
    expect(diff.unchanged).toEqual(["E3", "S1"]);
  });

  it("distingue un gabarit ajouté d'un gabarit retiré", () => {
    const diff = snapshotDiff(gel([entree("S1"), entree("S2")]), gel([entree("S1"), entree("E0")]));

    expect(diff.added.map((prompt) => prompt.templateKey)).toEqual(["E0"]);
    expect(diff.removed.map((prompt) => prompt.templateKey)).toEqual(["S2"]);
    expect(diff.identical).toBe(false);
  });

  it("voit une version qui bouge même si le texte compilé est rigoureusement identique", () => {
    // Cas tordu : le gabarit a été réédité puis remis dans son état d'origine. Le texte ne
    // dit rien, la version dit tout — et « quel livre a utilisé quoi » repose dessus.
    const diff = snapshotDiff(
      gel([entree("S1", { version: 1, content: "identique" })]),
      gel([entree("S1", { version: 2, content: "identique" })]),
    );

    expect(diff.versionChanged).toEqual([
      { templateKey: "S1", before: 1, after: 2, regressed: false },
    ]);
    expect(diff.contentChanged).toEqual([]);
    expect(diff.unchanged).toEqual([]);
    expect(diff.identical).toBe(false);
  });

  it("signale un texte qui bouge SANS changement de version comme une anomalie", () => {
    const diff = snapshotDiff(
      gel([entree("S1", { version: 4, content: "avant" })]),
      gel([entree("S1", { version: 4, content: "après" })]),
    );

    expect(diff.versionChanged).toEqual([]);
    expect(diff.contentChanged).toEqual([
      {
        templateKey: "S1",
        beforeVersion: 4,
        afterVersion: 4,
        beforeContent: "avant",
        afterContent: "après",
        sameVersion: true,
      },
    ]);
  });

  it("signale une version qui RÉGRESSE", () => {
    const diff = snapshotDiff(
      gel([entree("S1", { version: 7 })]),
      gel([entree("S1", { version: 3 })]),
    );
    expect(diff.versionChanged[0]).toMatchObject({ before: 7, after: 3, regressed: true });
  });

  it("ne rate pas un changement de modèle seul (opus → sonnet)", () => {
    // Même texte, même version, autre modèle : le livre suivant ne sera pas écrit pareil.
    const diff = snapshotDiff(
      gel([entree("E3", { model: "opus" })]),
      gel([entree("E3", { model: "sonnet" })]),
    );

    expect(diff.modelChanged).toEqual([{ templateKey: "E3", before: "opus", after: "sonnet" }]);
    expect(diff.identical).toBe(false);
    expect(diff.unchanged).toEqual([]);
  });

  it("ne rate pas le passage à l'édition manuelle seule", () => {
    const diff = snapshotDiff(
      gel([entree("W2", { content: "même texte", editedByUser: false })]),
      gel([entree("W2", { content: "même texte", editedByUser: true })]),
    );
    expect(diff.editedByUserChanged).toEqual([{ templateKey: "W2", before: false, after: true }]);
    expect(diff.identical).toBe(false);
  });

  it("rapporte les deux instants de gel, pour dater le diff", () => {
    const diff = snapshotDiff(
      gel([entree("S1")], "2026-01-01T00:00:00.000Z"),
      gel([entree("S1")], GEL_LE),
    );
    expect(diff.frozenAtBefore).toBe("2026-01-01T00:00:00.000Z");
    expect(diff.frozenAtAfter).toBe(GEL_LE);
  });

  it("refuse un gel archivé contenant deux fois la même clé, au lieu d'en perdre une", () => {
    // Un gel écrit par un code plus ancien peut porter un doublon : indexer sans regarder
    // garderait le dernier en silence, et le diff raterait le changement.
    const doublon: PromptSnapshotContent = {
      frozenAt: GEL_LE,
      prompts: [
        { templateKey: "S1", templateVersion: 1, model: "opus", content: "a", editedByUser: false },
        { templateKey: "S1", templateVersion: 2, model: "opus", content: "b", editedByUser: false },
      ],
    };
    expect(() => snapshotDiff(doublon, gel([entree("S1")]))).toThrowError(
      /« S1 » figure deux fois/,
    );
  });

  it("refuse un gel illisible plutôt que de rendre un diff vide", () => {
    const cassé = { frozenAt: GEL_LE, prompts: [] } as unknown as PromptSnapshotContent;
    expect(() => snapshotDiff(cassé, gel([entree("S1")]))).toThrowError(/Gel « avant »/);
  });
});

describe("verifySnapshot — le gel est-il encore rejouable ?", () => {
  const catalogue = (entries: readonly VersionedTemplate[]): VersionedTemplate[] => [...entries];

  it("déclare rejouable un gel que le catalogue actuel reproduit à l'identique", () => {
    const verification = verifySnapshot(
      gel([entree("S1", { version: 2 }), entree("E3", { model: "sonnet" })]),
      catalogue([
        { template: gabarit("S1"), version: 2 },
        { template: gabarit("E3", "sonnet"), version: 1 },
      ]),
    );

    expect(verification.replayable).toBe(true);
    expect(verification.divergences).toEqual([]);
    expect(verification.matched).toEqual(["E3", "S1"]);
  });

  it("nomme le gabarit disparu au lieu de rendre un simple « non »", () => {
    const verification = verifySnapshot(
      gel([entree("S1"), entree("Z9")]),
      catalogue([{ template: gabarit("S1"), version: 1 }]),
    );

    expect(verification.replayable).toBe(false);
    expect(verification.divergences).toEqual([
      {
        templateKey: "Z9",
        code: "GABARIT_DISPARU",
        message: "Le gabarit « Z9 » (version 1 au gel) n'existe plus au catalogue.",
        blocking: true,
      },
    ]);
    expect(verification.matched).toEqual(["S1"]);
  });

  it("dit les DEUX versions quand elles divergent", () => {
    const verification = verifySnapshot(
      gel([entree("S1", { version: 2 })]),
      catalogue([{ template: gabarit("S1"), version: 5 }]),
    );

    expect(verification.replayable).toBe(false);
    expect(verification.divergences[0]).toMatchObject({
      templateKey: "S1",
      code: "VERSION_DIFFERENTE",
    });
    expect(verification.divergences[0]?.message).toContain("version 2");
    expect(verification.divergences[0]?.message).toContain("version 5");
    expect(verification.matched).toEqual([]);
  });

  it("repère une intention de modèle changée à version égale", () => {
    const verification = verifySnapshot(
      gel([entree("E3", { model: "opus" })]),
      catalogue([{ template: gabarit("E3", "sonnet"), version: 1 }]),
    );

    expect(verification.replayable).toBe(false);
    expect(verification.divergences[0]?.code).toBe("MODELE_DIFFERENT");
  });

  it("ne rend JAMAIS « tout va bien » face à un catalogue vide", () => {
    // Le piège exact : une vérification qui n'a rien pu lire et qui conclut au succès.
    const verification = verifySnapshot(gel([entree("S1"), entree("E3")]), []);

    expect(verification.replayable).toBe(false);
    expect(verification.divergences.map((écart) => écart.templateKey)).toEqual(["E3", "S1"]);
    expect(verification.divergences.every((écart) => écart.code === "GABARIT_DISPARU")).toBe(true);
    expect(verification.matched).toEqual([]);
  });

  it("signale un gabarit neuf hors du gel sans le rendre non rejouable", () => {
    const verification = verifySnapshot(
      gel([entree("S1")]),
      catalogue([
        { template: gabarit("S1"), version: 1 },
        { template: gabarit("E10"), version: 1 },
      ]),
    );

    expect(verification.replayable).toBe(true);
    expect(verification.divergences).toEqual([
      {
        templateKey: "E10",
        code: "GABARIT_HORS_GEL",
        message:
          "Le gabarit « E10 » (version 1) existe au catalogue mais n'était pas figé : il n'a pas servi à ce livre.",
        blocking: false,
      },
    ]);
  });

  it("cumule les écarts au lieu de s'arrêter au premier", () => {
    const verification = verifySnapshot(
      gel([entree("S1", { version: 1 }), entree("E3", { version: 2 }), entree("Z1")]),
      catalogue([
        { template: gabarit("S1"), version: 4 },
        { template: gabarit("E3", "sonnet"), version: 2 },
      ]),
    );

    expect(verification.divergences.map((écart) => [écart.templateKey, écart.code])).toEqual([
      ["E3", "MODELE_DIFFERENT"],
      ["S1", "VERSION_DIFFERENTE"],
      ["Z1", "GABARIT_DISPARU"],
    ]);
    expect(verification.replayable).toBe(false);
  });

  it("refuse un catalogue portant deux fois la même clé", () => {
    expect(() =>
      verifySnapshot(
        gel([entree("S1")]),
        catalogue([
          { template: gabarit("S1"), version: 1 },
          { template: gabarit("S1"), version: 2 },
        ]),
      ),
    ).toThrowError(/« S1 » y figure deux fois/);
  });

  it("refuse une version de catalogue invalide plutôt que de comparer à n'importe quoi", () => {
    expect(() =>
      verifySnapshot(gel([entree("S1")]), catalogue([{ template: gabarit("S1"), version: 0 }])),
    ).toThrowError(/Catalogue actuel invalide/);
  });
});

describe("parseSnapshotContent — la frontière zod du gel", () => {
  it("accepte un gel conforme et rend la valeur validée", () => {
    const content = parseSnapshotContent({
      frozenAt: GEL_LE,
      prompts: [{ templateKey: "S1", templateVersion: 1, model: "opus", content: "texte" }],
    });
    expect(content.prompts[0]?.editedByUser).toBe(false);
  });

  it("refuse un champ inconnu — le gel est `.strict()`, pas un fourre-tout", () => {
    expect(() =>
      parseSnapshotContent({
        frozenAt: GEL_LE,
        prompts: [
          {
            templateKey: "S1",
            templateVersion: 1,
            model: "opus",
            content: "texte",
            inconnu: true,
          },
        ],
      }),
    ).toThrowError(BookForgeError);
  });

  it("cite le chemin du champ fautif, pour que le diagnostic soit possible", () => {
    expect(() =>
      parseSnapshotContent(
        { frozenAt: "hier", prompts: [] },
        "Gel relu depuis PromptSnapshot.content",
      ),
    ).toThrowError(/Gel relu depuis PromptSnapshot\.content .*frozenAt/s);
  });
});
