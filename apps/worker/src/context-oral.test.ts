/**
 * Les sources de contexte de l'adaptation orale (U1, U5) — branchées le 2026-08-09, après
 * que le premier livre complet du produit réel est mort sur « variables sans source
 * connue ». Ces variables n'avaient JAMAIS été résolues : le Livre d'Or lançait un plan
 * tronqué qui s'arrêtait avant U1.
 *
 * La couverture de ces résolveurs vit ICI, dans la suite vitest — le Livre d'Or les
 * traverse aussi, mais sa couverture ne compte pas dans le seuil du gate, et un résolveur
 * couvert seulement par l'e2e maître redeviendrait invisible au premier `until`.
 */

import { describe, expect, it } from "vitest";
import {
  launchOptionsSchema,
  moldConfigSchema,
  moldStructureSchema,
  buildRunPlan,
  type MoldConfig,
  type RunPlan,
} from "@bookforge/shared";
import { resolveVariables, type PieceEcrite, type RunContext } from "./context";

const moule: MoldConfig = moldConfigSchema.parse({
  key: "essai",
  structure: moldStructureSchema.parse({
    items: [
      { kind: "preambule", presence: "required", targetWords: 500 },
      { kind: "introduction", presence: "required", targetWords: 900 },
      { kind: "chapitre", presence: "required" },
      { kind: "conclusion", presence: "required", targetWords: 800 },
      { kind: "essentiel", presence: "required", targetWords: 1_200 },
    ],
  }),
  wordsPerChapter: { min: 2_200, max: 3_000 },
});

const OPTIONS = launchOptionsSchema.parse({
  title: "Livre oral",
  forcedChapters: 3,
  locales: ["fr"],
  // Le format `audio` est demandé : sans lui, U2, U3 et U4 ne sont même pas au plan — c'est
  // exactement ce qui les a laissées mortes dix lots durant, personne ne les ayant jamais
  // exécutées (docs/10 §1 : le format audio est optionnel, docs/01 §2 : la synthèse est
  // différée, mais le TEXTE audio-ready, lui, se produit dès la V1).
  formats: ["ebook", "audio"],
});
const PLAN: RunPlan = buildRunPlan({ options: OPTIONS, mold: moule });

function piece(overrides: Partial<PieceEcrite>): PieceEcrite {
  return {
    position: 4,
    kind: "chapitre",
    title: "Chapitre deux",
    content: "Le texte du chapitre, avec un NAS et le graphique-causes-de-perte.",
    wordCount: 10,
    summary: null,
    ...overrides,
  };
}

function contexte(stepKey: string, overrides: Partial<RunContext> = {}): RunContext {
  const step = PLAN.steps.find((candidate) => candidate.key === stepKey);
  if (step === undefined) throw new Error(`étape absente du plan de test : ${stepKey}`);
  return {
    step,
    bookId: "livre-oral",
    plan: PLAN,
    options: OPTIONS,
    mold: moule,
    runDate: new Date("2026-08-09T09:00:00.000Z"),
    persona: { penName: "Plume", bio: null, styleGuide: {}, sampleTexts: [] },
    narration: null,
    sharedBible: null,
    outputs: new Map<string, unknown>(),
    pieces: [],
    glossary: [],
    approvedGlossary: [],
    glossaryEntries: [],
    piecesSource: [],
    ...overrides,
  };
}

/**
 * Les pièces écrites d'un manuscrit de 3 chapitres. Le chapitre 1 vit à la position
 * `POSITION_CHAPITRE_1` (= 2) — c'est le contrat du pivot, et le premier jet de ce test
 * l'avait faux : le résolveur a servi le chapitre « Un » là où le test attendait « Deux »,
 * exactement l'erreur d'off-by-one contre laquelle il protège.
 */
function manuscrit(): PieceEcrite[] {
  return [
    piece({ position: 0, kind: "preambule", title: "Préambule", content: "Avant tout." }),
    piece({ position: 2, kind: "chapitre", title: "Un", content: "Texte du chapitre un." }),
    piece({ position: 3, kind: "chapitre", title: "Deux" }),
    piece({ position: 4, kind: "chapitre", title: "Trois", content: "Texte du chapitre trois." }),
    piece({ position: 9, kind: "conclusion", title: "Conclusion", content: "Pour finir." }),
  ];
}

describe("U1 — la pièce à adapter est désignée par la clé, dans le manuscrit de SA langue", () => {
  it("sert le chapitre exact, par position et par kind", () => {
    const ctx = contexte("U1:chapitre:2", { pieces: manuscrit() });
    const valeurs = resolveVariables(["pieceTitle", "sourceText"], ctx);
    expect(valeurs.pieceTitle).toContain("Deux");
    expect(valeurs.sourceText).toContain("chapitre");
  });

  it("sert une pièce hors chapitres par son kind", () => {
    const ctx = contexte("U1:piece:conclusion", { pieces: manuscrit() });
    expect(resolveVariables(["pieceTitle"], ctx).pieceTitle).toContain("Conclusion");
  });

  it("REFUSE un chapitre non écrit plutôt que d'en adapter un autre", () => {
    // `ctx.pieces`, pas `ctx.piecesSource` : la source-pour-traduction est VIDE pour une
    // étape française, et c'est ce vide qui a fait échouer les sept U1 du premier passage.
    const ctx = contexte("U1:chapitre:2", { pieces: [] });
    expect(() => resolveVariables(["sourceText"], ctx)).toThrow(/n'est pas écrit/);
  });

  it("décrit les visuels de la pièce depuis le plan A5, et DIT quand il n'y en a pas", () => {
    const sansVisuel = contexte("U1:chapitre:1", {
      pieces: manuscrit(),
      outputs: new Map([["A5", { visuals: [] }]]),
    });
    expect(resolveVariables(["figDescriptions"], sansVisuel).figDescriptions).toContain("AUCUN");

    const avecVisuel = contexte("U1:chapitre:2", {
      pieces: manuscrit(),
      outputs: new Map([
        [
          "A5",
          {
            visuals: [
              { figKey: "graphique-causes-de-perte", message: "Les causes silencieuses pèsent." },
              { figKey: "schema-du-chapitre-trois", message: "Ailleurs." },
            ],
          },
        ],
      ]),
    });
    const rendu = resolveVariables(["figDescriptions"], avecVisuel).figDescriptions;
    // Seuls les visuels PRÉSENTS dans le texte de la pièce : décrire ceux d'un autre
    // chapitre ferait parler le narrateur d'un schéma que l'auditeur n'attend pas.
    expect(rendu).toContain("graphique-causes-de-perte");
    expect(rendu).not.toContain("schema-du-chapitre-trois");
  });
});

describe("U5 — le lexique lit le texte AUDIO-READY, pas le manuscrit écrit", () => {
  function sortiesU1(): Map<string, unknown> {
    return new Map<string, unknown>([
      ["U1:chapitre:1", { content: "Un NAS se dit nasse.", termsForPronunciation: ["NAS"] }],
      ["U1:chapitre:2", { content: "Le RAID cinq protège.", termsForPronunciation: ["RAID"] }],
    ]);
  }

  it("assemble les textes des U1 dans l'ordre du plan", () => {
    const ctx = contexte("U5", { outputs: sortiesU1() });
    const texte = resolveVariables(["sourceText"], ctx).sourceText;
    expect(texte).toContain("nasse");
    expect(texte).toContain("RAID");
  });

  it("REFUSE de bâtir un lexique sans aucun texte audio-ready", () => {
    const ctx = contexte("U5", { outputs: new Map() });
    expect(() => resolveVariables(["sourceText"], ctx)).toThrow(/audio-ready/);
  });

  it("unit les termes signalés par U1 et les sigles repérés mécaniquement, triés, dédupliqués", () => {
    const ctx = contexte("U5", { outputs: sortiesU1() });
    const termes = JSON.parse(
      resolveVariables(["candidateTerms"], ctx).candidateTerms ?? "[]",
    ) as string[];
    expect(termes).toContain("NAS");
    expect(termes).toContain("RAID");
    expect(new Set(termes).size).toBe(termes.length);
    expect([...termes].sort((a, b) => a.localeCompare(b, "fr"))).toEqual(termes);
  });

  it("dit qu'aucune règle maison n'existe, plutôt que de rendre une chaîne vide", () => {
    const ctx = contexte("U5", { outputs: sortiesU1() });
    expect(resolveVariables(["houseRules"], ctx).houseRules).toContain("AUCUNE");
  });
});

describe("promptCatalogue — S2 spécialise des GABARITS, pas des exécutions", () => {
  it("ne présente chaque gabarit qu'UNE fois, quel que soit le nombre d'étapes", () => {
    // Le plan d'un livre de 3 chapitres exécute `E3-redacteur-chapitre` trois fois. Lister
    // le gabarit à chaque exécution demandait à S2 de spécialiser trois fois la même chose
    // — ce que son propre contrôle interdit (« chaque clé apparaît une fois et une seule »)
    // — et gonflait son prompt jusqu'à lui faire dépasser sa borne dès que le plan a grandi.
    const ctx = contexte("U5", { outputs: new Map() });
    const catalogue = JSON.parse(
      resolveVariables(["promptCatalogue"], ctx).promptCatalogue ?? "[]",
    ) as string[];

    expect(catalogue.length).toBeGreaterThan(0);
    expect(new Set(catalogue).size, "le catalogue porte des doublons").toBe(catalogue.length);
    // Et il reste FIDÈLE : tout gabarit du plan y figure.
    const attendus = new Set(
      PLAN.steps.map((etape) => etape.promptKey).filter((cle): cle is string => cle !== undefined),
    );
    expect(new Set(catalogue)).toEqual(attendus);
  });
});

/* ================================================= U2, U3, U4 — la chaîne d'écoute */

/**
 * Ces trois étapes portaient la MÊME panne que U1 — « variables sans source connue » — et
 * elle n'a jamais été réparée le 2026-08-09 : le test de couverture exemptait la phase
 * `audio` en entier. Chacune de leurs variables se câble ici, et la résolution est vérifiée
 * pour de vrai : la seule présence d'une ligne dans la table ne prouve rien, c'est ce qu'elle
 * REND qui compte.
 */
function sortiesDeLaChaine(): Map<string, unknown> {
  return new Map<string, unknown>([
    ["U1:chapitre:1", { content: "Le premier chapitre, dit à voix haute." }],
    ["U1:chapitre:2", { content: "Le deuxième chapitre, dit à voix haute." }],
    ["U5", { entries: [{ term: "NAS", spoken: "nasse" }], uncertain: [], coverage: {} }],
  ]);
}

describe("U2 — les didascalies se posent sur le texte AUDIO-READY de LA pièce", () => {
  it("sert le texte du U1 de même suffixe, et non le manuscrit écrit", () => {
    const ctx = contexte("U2:chapitre:2", {
      pieces: manuscrit(),
      outputs: sortiesDeLaChaine(),
    });
    const valeurs = resolveVariables(
      ["pieceTitle", "oralText", "markupSpec", "voiceProfile", "pronunciationLexicon"],
      ctx,
    );
    expect(valeurs.pieceTitle).toContain("Deux");
    // Le texte ADAPTÉ, pas la pièce écrite : poser des pauses sur le texte du pivot
    // annoterait des balises et des renvois visuels que l'adaptation venait de supprimer.
    expect(valeurs.oralText).toContain("deuxième chapitre");
    expect(valeurs.oralText).not.toContain("NAS et le graphique");
    // La notation est FERMÉE et retirable mécaniquement : les quatre marques comptées par
    // `voiceMarkerCountsSchema`, et aucune autre.
    for (const marque of ["pause", "emphase", "ton", "epellation"]) {
      expect(valeurs.markupSpec, marque).toContain(marque);
    }
    expect(valeurs.voiceProfile).toContain("150 mots/minute");
    expect(valeurs.pronunciationLexicon).toContain("nasse");
  });

  it("REFUSE d'annoter une pièce dont l'adaptation orale n'a rien produit", () => {
    // Une sortie U1 présente mais vide passerait pour un texte : U2 rendrait un « texte
    // annoté » de zéro caractère, et le schéma le refuserait sans dire pourquoi.
    const vide = contexte("U2:chapitre:1", {
      pieces: manuscrit(),
      outputs: new Map<string, unknown>([["U1:chapitre:1", { content: "   " }]]),
    });
    expect(() => resolveVariables(["oralText"], vide)).toThrow(/audio-ready/);

    const absente = contexte("U2:chapitre:1", { pieces: manuscrit(), outputs: new Map() });
    expect(() => resolveVariables(["oralText"], absente)).toThrow(/U1:chapitre:1/);
  });
});

describe("U3 — le découpage en pistes calcule ses durées, il ne les estime pas", () => {
  it("sert le sommaire AVEC les comptes de mots, l'éditeur et le débit", () => {
    const ctx = contexte("U3", { pieces: manuscrit(), outputs: sortiesDeLaChaine() });
    const valeurs = resolveVariables(
      ["tableOfContents", "imprint", "channelRules", "wordsPerMinute"],
      ctx,
    );
    const sommaire = JSON.parse(valeurs.tableOfContents ?? "[]") as { words: number }[];
    // Les pièces dans l'ordre du livre, chacune avec son compte : sans lui, « mots ÷ débit »
    // devient une durée devinée présentée comme calculée.
    expect(sommaire).toHaveLength(manuscrit().length);
    expect(sommaire.every((piste) => typeof piste.words === "number")).toBe(true);
    expect(valeurs.imprint).toBe("SAS AXION-IA");
    expect(valeurs.wordsPerMinute).toBe("150");
    // Aucun canal n'est retenu : la mention de narration numérique n'est donc imposée par
    // personne, et le dire évite qu'une phrase maison passe pour une mention légale.
    expect(valeurs.channelRules).toContain("disclosureVerbatim: false");
  });

  it("REFUSE de découper un livre dont aucune pièce n'est écrite", () => {
    const ctx = contexte("U3", { pieces: [], outputs: sortiesDeLaChaine() });
    expect(() => resolveVariables(["tableOfContents"], ctx)).toThrow(/aucune pièce/);
  });
});

describe("U4 — le juge écoute ne prétend jamais avoir entendu", () => {
  it("dit explicitement qu'aucune transcription n'existe (docs/01 §2)", () => {
    const ctx = contexte("U4:chapitre:1", { pieces: manuscrit(), outputs: sortiesDeLaChaine() });
    const valeurs = resolveVariables(
      ["sttTranscript", "listeningContext", "rubric", "minCharges", "threshold"],
      ctx,
    );
    // Le vice que ce dépôt traque : une absence traitée comme une valeur. Une transcription
    // vide aurait laissé le juge reprocher des « mots écorchés » qu'il n'a pas entendus.
    expect(valeurs.sttTranscript).toContain("AUCUNE");
    expect(valeurs.sttTranscript).toContain("mot-ecorche");
    expect(valeurs.listeningContext).toContain("grand-public");
    // La grille et l'obligation de charge viennent de la MÊME source : docs/08 §2 fait de
    // `minCharges` un attribut du juge, deux constantes séparées auraient divergé.
    const grille = JSON.parse(valeurs.rubric ?? "{}") as { minCharges: number };
    expect(valeurs.minCharges).toBe(String(grille.minCharges));
    // 8,5 jusqu'à l'arbitrage de Will du 2026-08-12 (D-068), puis 7,5 jusqu'au second
    // abaissement du 2026-08-15 (D-125) : 230 verdicts de chapitre, ZÉRO passage à 7,5.
    // Ce test est le SECOND endroit qui fige le seuil ; D-125 n'avait mis à jour que le
    // premier, et la suite est restée rouge une journée entière (D-137).
    expect(valeurs.threshold).toBe("7");
  });

  it("REFUSE de servir une grille à un gabarit dont personne n'a écrit la grille", () => {
    // Une grille improvisée ferait noter sur des critères que le rapport qualité ignore, et
    // « 8,2/10 » sur une grille inventée est le genre de chiffre auquel on finit par croire.
    const ctx = contexte("U3", { pieces: manuscrit(), outputs: sortiesDeLaChaine() });
    expect(() => resolveVariables(["rubric"], ctx)).toThrow(/aucune grille n'est déclarée/);
  });
});
