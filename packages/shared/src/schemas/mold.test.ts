/**
 * Tests du miroir zod de `Mold.config` (docs/10 §4, docs/16 §1 « fixtures valides ET
 * invalides »). Les fixtures valides reprennent la forme des moules réellement seedés
 * (`packages/db/src/seed/molds.ts`) : un schéma qui ne valide pas les seeds ne vaut rien.
 */

import { describe, expect, it } from "vitest";
import {
  judgeOverrideSchema,
  moldConfigSchema,
  moldStructureSchema,
  moldTemplateSchema,
  structureItemSchema,
  wordsPerChapterSchema,
} from "./mold";

/** Les 9 moules éditoriaux (docs/04 `Mold.key`, annexe 99 L.2) — contrat épinglé ici. */
const MOLD_KEYS_ATTENDUES = [
  "essai",
  "guide",
  "marque",
  "technique",
  "prompts",
  "skills",
  "automatisations",
  "workbook",
  "fiction",
];

/** Structure non-fiction canonique de docs/09 §1, partagée par 8 moules sur 9. */
function structureNonFiction(): Record<string, unknown> {
  return {
    items: [
      { kind: "preambule", presence: "required", targetWords: 500 },
      { kind: "introduction", presence: "required", targetWords: 900 },
      { kind: "chapitre", presence: "required" },
      { kind: "conclusion", presence: "required", targetWords: 800 },
      { kind: "essentiel", presence: "required", targetWords: 1_200 },
      { kind: "lexique", presence: "optional" },
    ],
  };
}

/** Le moule `workbook` tel que le seed le déclare — fixture valide de référence. */
function moduleWorkbook(): Record<string, unknown> {
  return {
    key: "workbook",
    structure: { ...structureNonFiction(), requiresAction: true },
    wordsPerChapter: { min: 900, max: 1_600 },
    visualsPerWords: 900,
    templates: [
      { key: "X1-exercice", phase: "moule", description: "Énoncé d'exercice progressif" },
      { key: "X2-corrige", phase: "moule", description: "Corrigé commenté" },
    ],
    fabrication: { artifactCards: false, exerciseBoxes: true },
  };
}

/** Le moule `essai` du seed : le moule par défaut, réduit aux trois champs requis. */
function moduleEssaiMinimal(): Record<string, unknown> {
  return {
    key: "essai",
    structure: structureNonFiction(),
    wordsPerChapter: { min: 2_200, max: 3_000 },
  };
}

// ============================================================ structureItemSchema

describe("structureItemSchema — une pièce du gabarit (docs/09 §1)", () => {
  it("valide une pièce du gabarit non-fiction et impose `required` par défaut", () => {
    const result = structureItemSchema.parse({ kind: "chapitre" });
    expect(result).toEqual({ kind: "chapitre", presence: "required" });
  });

  it("accepte les trois présences : imposée, optionnelle, retirée par le moule", () => {
    for (const presence of ["required", "optional", "removed"]) {
      expect(structureItemSchema.safeParse({ kind: "lexique", presence }).success).toBe(true);
    }
  });

  it("accepte les sept types de pièces du manuscrit (docs/04 `Chapter.kind`)", () => {
    const kinds = [
      "preambule",
      "introduction",
      "chapitre",
      "conclusion",
      "essentiel",
      "lexique",
      "annexe",
    ];
    for (const kind of kinds) {
      expect(structureItemSchema.safeParse({ kind }).success).toBe(true);
    }
  });

  it("INVALIDE — refuse un `kind` hors des sept types (structure de chapitres incohérente)", () => {
    expect(structureItemSchema.safeParse({ kind: "chapitres" }).success).toBe(false);
    expect(structureItemSchema.safeParse({ kind: "prologue" }).success).toBe(false);
  });

  it("INVALIDE — refuse une présence inconnue (`obligatoire` au lieu de `required`)", () => {
    expect(
      structureItemSchema.safeParse({ kind: "chapitre", presence: "obligatoire" }).success,
    ).toBe(false);
  });

  it("INVALIDE — refuse un `targetWords` nul, négatif ou fractionnaire", () => {
    expect(structureItemSchema.safeParse({ kind: "preambule", targetWords: 0 }).success).toBe(
      false,
    );
    expect(structureItemSchema.safeParse({ kind: "preambule", targetWords: -500 }).success).toBe(
      false,
    );
    expect(structureItemSchema.safeParse({ kind: "preambule", targetWords: 500.5 }).success).toBe(
      false,
    );
  });

  it("INVALIDE — refuse le champ requis manquant (`kind`)", () => {
    expect(structureItemSchema.safeParse({ presence: "required" }).success).toBe(false);
  });

  it("INVALIDE — refuse une clé inconnue (`.strict()`), pas de silence sur une typo", () => {
    const result = structureItemSchema.safeParse({ kind: "chapitre", target_words: 900 });
    expect(result.success).toBe(false);
  });
});

// =========================================================== moldStructureSchema

describe("moldStructureSchema — surcharge du gabarit docs/09", () => {
  it("valide la structure non-fiction canonique et applique ses trois défauts", () => {
    const result = moldStructureSchema.parse(structureNonFiction());
    // docs/09 §1 : « À retenir » par défaut, action réservée aux moules pratiques,
    // lexique à partir de 6 termes.
    expect(result.requiresARetenir).toBe(true);
    expect(result.requiresAction).toBe(false);
    expect(result.glossaryMinTerms).toBe(6);
    expect(result.items).toHaveLength(6);
    expect(result.items[0]).toEqual({ kind: "preambule", presence: "required", targetWords: 500 });
  });

  it("valide la structure fiction : ni « À retenir » ni lexique (docs/09 §4)", () => {
    const result = moldStructureSchema.parse({
      items: [
        { kind: "preambule", presence: "optional", notes: "prologue optionnel (docs/09 §4)" },
        { kind: "chapitre", presence: "required" },
        { kind: "annexe", presence: "optional", notes: "note d'auteur finale" },
      ],
      requiresARetenir: false,
      requiresAction: false,
      glossaryMinTerms: 0,
    });
    expect(result.requiresARetenir).toBe(false);
    expect(result.glossaryMinTerms).toBe(0);
  });

  it("INVALIDE — refuse un tableau `items` vide (docs/10 §4 : au moins une pièce)", () => {
    const result = moldStructureSchema.safeParse({ items: [] });
    expect(result.success).toBe(false);
  });

  it("INVALIDE — refuse `items` manquant (champ requis)", () => {
    expect(moldStructureSchema.safeParse({ requiresARetenir: true }).success).toBe(false);
  });

  it("INVALIDE — refuse une pièce incohérente à l'intérieur du tableau, avec son chemin", () => {
    const result = moldStructureSchema.safeParse({
      items: [{ kind: "chapitre" }, { kind: "encadre" }],
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.path).toEqual(["items", 1, "kind"]);
  });

  it("INVALIDE — refuse un seuil de lexique négatif", () => {
    const result = moldStructureSchema.safeParse({
      items: [{ kind: "chapitre" }],
      glossaryMinTerms: -1,
    });
    expect(result.success).toBe(false);
  });

  it("INVALIDE — refuse une clé inconnue (`.strict()`)", () => {
    const result = moldStructureSchema.safeParse({
      items: [{ kind: "chapitre" }],
      requiresLexique: true,
    });
    expect(result.success).toBe(false);
  });
});

// ========================================================== wordsPerChapterSchema

describe("wordsPerChapterSchema — fourchette mots/chapitre (docs/06 §3)", () => {
  it("valide les fourchettes réellement seedées", () => {
    expect(wordsPerChapterSchema.parse({ min: 2_200, max: 3_000 })).toEqual({
      min: 2_200,
      max: 3_000,
    });
    expect(wordsPerChapterSchema.safeParse({ min: 900, max: 1_600 }).success).toBe(true);
  });

  it("accepte une fourchette dégénérée min = max (chapitres calibrés au mot)", () => {
    expect(wordsPerChapterSchema.safeParse({ min: 2_000, max: 2_000 }).success).toBe(true);
  });

  it("INVALIDE — refuse une fourchette inversée (min > max) avec un message explicite", () => {
    const result = wordsPerChapterSchema.safeParse({ min: 3_000, max: 2_200 });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.message).toContain("borne basse");
  });

  it("INVALIDE — refuse des bornes sous le plancher de 200 mots, de part et d'autre", () => {
    expect(wordsPerChapterSchema.safeParse({ min: 199, max: 2_000 }).success).toBe(false);
    expect(wordsPerChapterSchema.safeParse({ min: 200, max: 199 }).success).toBe(false);
    expect(wordsPerChapterSchema.safeParse({ min: 200, max: 200 }).success).toBe(true);
  });

  it("INVALIDE — refuse une borne fractionnaire et une borne manquante", () => {
    expect(wordsPerChapterSchema.safeParse({ min: 900.5, max: 1_600 }).success).toBe(false);
    expect(wordsPerChapterSchema.safeParse({ min: 900 }).success).toBe(false);
  });

  it("INVALIDE — refuse une clé inconnue (`.strict()`)", () => {
    expect(wordsPerChapterSchema.safeParse({ min: 900, max: 1_600, cible: 1_200 }).success).toBe(
      false,
    );
  });
});

// ============================================================ judgeOverrideSchema

describe("judgeOverrideSchema — surcharge d'un juge par le moule (docs/08 §1)", () => {
  it("valide le durcissement d'exactitude du moule technique et active le juge par défaut", () => {
    expect(judgeOverrideSchema.parse({ judgeKey: "J2-anti-jargon", threshold: 7.5 })).toEqual({
      judgeKey: "J2-anti-jargon",
      active: true,
      threshold: 7.5,
    });
    expect(
      judgeOverrideSchema.parse({
        judgeKey: "J3-exactitude",
        active: true,
        threshold: 9.5,
        blocking: true,
      }),
    ).toEqual({ judgeKey: "J3-exactitude", active: true, threshold: 9.5, blocking: true });
  });

  it("valide la désactivation d'un juge sans seuil (moule fiction : J1, J3, J14)", () => {
    const result = judgeOverrideSchema.parse({ judgeKey: "J14-transformation", active: false });
    expect(result.active).toBe(false);
    expect(result.threshold).toBeUndefined();
  });

  it("accepte les bornes exactes de la note sur 10 (0 et 10)", () => {
    expect(judgeOverrideSchema.safeParse({ judgeKey: "J1-enfant", threshold: 0 }).success).toBe(
      true,
    );
    expect(judgeOverrideSchema.safeParse({ judgeKey: "J1-enfant", threshold: 10 }).success).toBe(
      true,
    );
  });

  it("INVALIDE — refuse un seuil hors bornes (au-dessus de 10, en dessous de 0)", () => {
    expect(
      judgeOverrideSchema.safeParse({ judgeKey: "J3-exactitude", threshold: 10.5 }).success,
    ).toBe(false);
    expect(
      judgeOverrideSchema.safeParse({ judgeKey: "J3-exactitude", threshold: 95 }).success,
    ).toBe(false);
    expect(
      judgeOverrideSchema.safeParse({ judgeKey: "J3-exactitude", threshold: -1 }).success,
    ).toBe(false);
  });

  it("INVALIDE — refuse une clé de juge vide ou manquante", () => {
    expect(judgeOverrideSchema.safeParse({ judgeKey: "" }).success).toBe(false);
    expect(judgeOverrideSchema.safeParse({ active: false }).success).toBe(false);
  });

  it("INVALIDE — refuse une clé inconnue (`.strict()`) et un `blocking` non booléen", () => {
    expect(
      judgeOverrideSchema.safeParse({ judgeKey: "J16-banc-essai", bloquant: true }).success,
    ).toBe(false);
    expect(
      judgeOverrideSchema.safeParse({ judgeKey: "J16-banc-essai", blocking: "oui" }).success,
    ).toBe(false);
  });
});

// ============================================================= moldTemplateSchema

describe("moldTemplateSchema — gabarits additionnels du moule (docs/10 §4, D-011)", () => {
  it("place un gabarit de moule en phase `moule` par défaut (D-011)", () => {
    // Sans cette phase, les gabarits propres au moule seraient indiscernables des 57
    // gabarits cœur et le comptage « 57 + somme des gabarits des moules » serait faux.
    const result = moldTemplateSchema.parse({
      key: "P1-fiche-artefact",
      description: "Fiche complète d'un prompt",
    });
    expect(result.phase).toBe("moule");
  });

  it("valide les gabarits réellement seedés, tous en phase `moule`", () => {
    const seeds = [
      { key: "M1-cas-client", phase: "moule", description: "Fiche de cas client anonymisé" },
      { key: "P2-cas-de-test", phase: "moule", description: "Cas d'entrée pour le banc d'essai" },
      { key: "X1-exercice", phase: "moule", description: "Énoncé d'exercice progressif" },
      { key: "N2-verif-faisabilite", phase: "moule", description: "Vérification de faisabilité" },
    ];
    for (const seed of seeds) {
      const result = moldTemplateSchema.parse(seed);
      expect(result.phase).toBe("moule");
    }
  });

  it("INVALIDE — refuse une phase hors du catalogue de phases (docs/04)", () => {
    expect(
      moldTemplateSchema.safeParse({ key: "X1", phase: "exercices", description: "…" }).success,
    ).toBe(false);
  });

  it("INVALIDE — refuse une clé ou une description vide, et une description manquante", () => {
    expect(moldTemplateSchema.safeParse({ key: "", description: "Fiche" }).success).toBe(false);
    expect(moldTemplateSchema.safeParse({ key: "X1-exercice", description: "" }).success).toBe(
      false,
    );
    expect(moldTemplateSchema.safeParse({ key: "X1-exercice" }).success).toBe(false);
  });

  it("INVALIDE — refuse une clé inconnue (`.strict()`)", () => {
    expect(
      moldTemplateSchema.safeParse({ key: "X1-exercice", description: "Énoncé", ordre: 1 }).success,
    ).toBe(false);
  });
});

// =============================================================== moldConfigSchema

describe("moldConfigSchema — le contrat complet d'un moule (docs/10 §4)", () => {
  it("valide le moule `workbook` du seed en conservant chacune de ses surcharges", () => {
    const result = moldConfigSchema.parse(moduleWorkbook());
    expect(result.key).toBe("workbook");
    expect(result.wordsPerChapter).toEqual({ min: 900, max: 1_600 });
    expect(result.visualsPerWords).toBe(900);
    expect(result.structure.requiresAction).toBe(true);
    expect(result.structure.requiresARetenir).toBe(true);
    expect(result.templates.map((template) => template.key)).toEqual(["X1-exercice", "X2-corrige"]);
    expect(result.fabrication).toEqual({ artifactCards: false, exerciseBoxes: true });
  });

  it("valide le moule `fiction` du seed : branche écriture/juges remplacée (docs/06 §2)", () => {
    const result = moldConfigSchema.parse({
      key: "fiction",
      fiction: true,
      wordsPerChapter: { min: 1_800, max: 3_500 },
      visualsPerWords: 100_000,
      maxVisuals: 2,
      structure: {
        items: [
          { kind: "preambule", presence: "optional", notes: "prologue optionnel (docs/09 §4)" },
          { kind: "chapitre", presence: "required" },
          { kind: "annexe", presence: "optional", notes: "note d'auteur finale" },
        ],
        requiresARetenir: false,
        requiresAction: false,
        glossaryMinTerms: 0,
      },
      judges: [
        { judgeKey: "J1-enfant", active: false },
        { judgeKey: "J-F1-intrigue", active: true, blocking: true },
      ],
    });
    expect(result.fiction).toBe(true);
    expect(result.maxVisuals).toBe(2);
    expect(result.judges[0]?.active).toBe(false);
  });

  it("DÉFAUTS — un moule minimal produit la configuration complète attendue", () => {
    // docs/10 §4 : « Ajouter un moule = ajouter un fichier de config + ses gabarits +
    // seeds, AUCUN code nouveau. » Trois champs suffisent donc à décrire un moule.
    const result = moldConfigSchema.parse(moduleEssaiMinimal());
    expect(result).toEqual({
      key: "essai",
      structure: {
        items: [
          { kind: "preambule", presence: "required", targetWords: 500 },
          { kind: "introduction", presence: "required", targetWords: 900 },
          { kind: "chapitre", presence: "required" },
          { kind: "conclusion", presence: "required", targetWords: 800 },
          { kind: "essentiel", presence: "required", targetWords: 1_200 },
          { kind: "lexique", presence: "optional" },
        ],
        requiresARetenir: true,
        requiresAction: false,
        glossaryMinTerms: 6,
        // Le défaut est « ce livre se lit dans l'ordre » : c'est le cas de l'essai, du roman
        // et du livre technique. Seuls les moules RÉPERTOIRES le mettent à false, et ils le
        // font explicitement dans leur seed — un moule qu'on ajoute sans y penser hérite du
        // comportement le plus courant, pas d'un silence.
        allowsCrossChapterTension: true,
      },
      wordsPerChapter: { min: 2_200, max: 3_000 },
      // docs/06 §3 : ~1 visuel pour 1 200 mots, borné par moule.
      visualsPerWords: 1_200,
      maxVisuals: 40,
      templates: [],
      judges: [],
      fabrication: { artifactCards: false, exerciseBoxes: false },
      buzz: { keywordFocus: [] },
      artifactBench: false,
      fiction: false,
    });
  });

  it("accepte les neuf clés seedées ET une clé nouvelle (docs/10 §4)", () => {
    for (const key of MOLD_KEYS_ATTENDUES) {
      const result = moldConfigSchema.safeParse({ ...moduleEssaiMinimal(), key });
      expect(result.success).toBe(true);
    }
    // ARBITRAGE (relecture adversariale du lot 3) : la clé était une énumération fermée des
    // neuf moules seedés. docs/10 §4 pose qu'« ajouter un moule = ajouter un fichier de
    // config + ses gabarits + seeds, AUCUN code nouveau » — or le schéma censé valider cette
    // config refusait le dixième moule. Le critère d'acceptation se retournait contre
    // lui-même. `MOLD_KEYS` reste le référentiel de ce que le dépôt seede, et un test de
    // seeds vérifie ce compte ; le schéma, lui, valide une CONFIG, pas un catalogue.
    expect(moldConfigSchema.safeParse({ ...moduleEssaiMinimal(), key: "roman" }).success).toBe(
      true,
    );
    // Une clé vide reste refusée : elle ne désigne aucun moule.
    expect(moldConfigSchema.safeParse({ ...moduleEssaiMinimal(), key: "" }).success).toBe(false);
  });

  it("INVALIDE — refuse une clé inconnue à la racine (`.strict()`) : la typo ne passe pas", () => {
    const typo = { ...moduleEssaiMinimal(), wordPerChapter: { min: 900, max: 1_600 } };
    expect(moldConfigSchema.safeParse(typo).success).toBe(false);
    expect(moldConfigSchema.safeParse({ ...moduleEssaiMinimal(), personas: [] }).success).toBe(
      false,
    );
  });

  it("INVALIDE — refuse chacun des trois champs requis manquants", () => {
    const complet = moduleEssaiMinimal();
    for (const champ of ["key", "structure", "wordsPerChapter"]) {
      const partiel: Record<string, unknown> = { ...complet };
      delete partiel[champ];
      expect(moldConfigSchema.safeParse(partiel).success).toBe(false);
    }
  });

  it("INVALIDE — refuse une structure de chapitres incohérente, avec le chemin fautif", () => {
    const result = moldConfigSchema.safeParse({
      ...moduleEssaiMinimal(),
      structure: {
        items: [
          { kind: "chapitre", presence: "required" },
          { kind: "chapitre", presence: "supprime" },
        ],
      },
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.path).toEqual(["structure", "items", 1, "presence"]);
  });

  it("INVALIDE — refuse une structure sans aucune pièce (tableau vide)", () => {
    const result = moldConfigSchema.safeParse({
      ...moduleEssaiMinimal(),
      structure: { items: [] },
    });
    expect(result.success).toBe(false);
  });

  it("INVALIDE — refuse un seuil de juge hors bornes, avec le chemin fautif", () => {
    const result = moldConfigSchema.safeParse({
      ...moduleEssaiMinimal(),
      judges: [{ judgeKey: "J3-exactitude", threshold: 12 }],
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.path).toEqual(["judges", 0, "threshold"]);
  });

  it("INVALIDE — refuse un gabarit de moule mal formé dans le tableau `templates`", () => {
    const result = moldConfigSchema.safeParse({
      ...moduleEssaiMinimal(),
      templates: [
        { key: "X1-exercice", phase: "moule", description: "Énoncé" },
        { key: "X2-corrige", phase: "moule" },
      ],
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.path).toEqual(["templates", 1, "description"]);
  });

  it("INVALIDE — refuse un ratio de visuels ou un plafond aberrant", () => {
    expect(
      moldConfigSchema.safeParse({ ...moduleEssaiMinimal(), visualsPerWords: 199 }).success,
    ).toBe(false);
    expect(
      moldConfigSchema.safeParse({ ...moduleEssaiMinimal(), visualsPerWords: 1_200.5 }).success,
    ).toBe(false);
    expect(moldConfigSchema.safeParse({ ...moduleEssaiMinimal(), maxVisuals: -1 }).success).toBe(
      false,
    );
    expect(moldConfigSchema.safeParse({ ...moduleEssaiMinimal(), maxVisuals: 0 }).success).toBe(
      true,
    );
  });

  it("INVALIDE — refuse une clé inconnue dans `fabrication` et dans `buzz` (`.strict()`)", () => {
    expect(
      moldConfigSchema.safeParse({
        ...moduleEssaiMinimal(),
        fabrication: { artifactCards: true, ficheBoxes: true },
      }).success,
    ).toBe(false);
    expect(
      moldConfigSchema.safeParse({
        ...moduleEssaiMinimal(),
        buzz: { descriptionAngle: "bénéfice concret", motsCles: ["guide"] },
      }).success,
    ).toBe(false);
  });

  it("valide les règles buzz propres au moule (docs/10 §4)", () => {
    const result = moldConfigSchema.parse({
      ...moduleEssaiMinimal(),
      key: "guide",
      buzz: {
        descriptionAngle: "bénéfice concret et pas-à-pas",
        keywordFocus: ["méthode", "guide"],
      },
    });
    expect(result.buzz.descriptionAngle).toBe("bénéfice concret et pas-à-pas");
    expect(result.buzz.keywordFocus).toEqual(["méthode", "guide"]);
  });

  it("INVALIDE — refuse une racine qui n'est pas un objet (null, tableau, nombre)", () => {
    expect(moldConfigSchema.safeParse(null).success).toBe(false);
    expect(moldConfigSchema.safeParse([]).success).toBe(false);
    expect(moldConfigSchema.safeParse(42).success).toBe(false);
    expect(moldConfigSchema.safeParse({}).success).toBe(false);
  });
});
