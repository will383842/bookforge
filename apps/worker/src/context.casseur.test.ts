/**
 * RELECTURE ADVERSARIALE — LA TABLE DES VARIABLES (docs/17 §5, rôle « casseur »).
 *
 * `context.ts` pose sa propre règle en tête de fichier : « une variable sans source connue
 * LÈVE. Elle ne vaut jamais la chaîne vide. […] un prompt compilé avec un contexte manquant
 * part au modèle avec un trou silencieux, et ce qu'il rend est plausible — donc
 * indétectable. » Ce fichier vérifie que la règle tient DANS LES ANGLES : sortie d'étape de
 * forme inattendue, chapitre manquant, briefs renvoyés dans le désordre, clé d'étape hors
 * gabarit. Partout où le contexte se contente d'un `as`, l'absence peut redevenir une valeur.
 *
 * Tout est PUR : le contexte est construit à la main, aucune base n'est nécessaire.
 */

import { describe, expect, it } from "vitest";
import {
  buildRunPlan,
  launchOptionsSchema,
  moldConfigSchema,
  moldStructureSchema,
  subPlanThrough,
  type MoldConfig,
  type RunPlan,
  type RunPlanStep,
} from "@bookforge/shared";
import { loadTemplates } from "@bookforge/prompts";
import { buildJudgePrompt, compilePrompt } from "@bookforge/prompts";
import {
  exigencesDuLivre,
  knownVariables,
  narrationPourPrompt,
  resolveVariables,
  type PieceEcrite,
  type RunContext,
} from "./context";
import { contexteDuJuge } from "./tribunal";

/* ------------------------------------------------------------------ fixtures */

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
  title: "Livre du casseur",
  forcedChapters: 3,
  locales: ["fr"],
});
const PLAN: RunPlan = buildRunPlan({ options: OPTIONS, mold: moule });

function etape(key: string, extra: Partial<RunPlanStep> = {}): RunPlanStep {
  const trouvee = PLAN.steps.find((step) => step.key === key);
  const base: RunPlanStep = trouvee ?? {
    key,
    dependsOn: [],
    cost: 1,
    queue: "llm",
    mechanical: false,
    humanGate: false,
  };
  return { ...base, ...extra };
}

function piece(overrides: Partial<PieceEcrite> = {}): PieceEcrite {
  return {
    position: 2,
    kind: "chapitre",
    title: "Chapitre",
    content: "Du texte.",
    wordCount: 2,
    summary: null,
    ...overrides,
  };
}

function contexte(overrides: Partial<RunContext> = {}): RunContext {
  return {
    step: etape("E3:chapitre:1"),
    bookId: "livre-du-casseur",
    plan: PLAN,
    options: OPTIONS,
    mold: moule,
    runDate: new Date("2026-08-04T09:00:00.000Z"),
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

/** Message d'erreur d'une résolution qui doit lever — ou un échec parlant si elle ne lève pas. */
function messageDeRefus(names: readonly string[], ctx: RunContext): string {
  try {
    const valeurs = resolveVariables([...names], ctx);
    return `AUCUN REFUS — valeurs rendues : ${JSON.stringify(valeurs)}`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/* ================================================ ce que la table refuse déjà */

describe("une variable sans source ne vaut jamais la chaîne vide", () => {
  it("nomme la variable ET le fichier à corriger", () => {
    const message = messageDeRefus(["variableQuiNExistePas"], contexte());
    expect(message).toContain("variableQuiNExistePas");
    expect(message).toContain("context.ts");
    expect(message).toContain("E3:chapitre:1");
  });

  it("refuse une étape de chapitre qui ne porte pas son numéro", () => {
    // Une étape `E3` sans `chapterIndex` est un défaut du PLAN. Résoudre malgré tout —
    // « prends le premier chapitre » — écrirait le chapitre 1 trois fois.
    const orpheline = contexte({ step: etape("E3-sans-index", { chapterIndex: undefined }) });
    for (const variable of ["chapterBrief", "chapterContent", "previousSummaries"]) {
      expect(messageDeRefus([variable], orpheline), variable).toContain("numéro de chapitre");
    }
  });

  it("refuse un quatrième candidat d'architecture (docs/06 §2 : il y en a trois)", () => {
    // `A1:candidat:4` viendrait d'un plan trafiqué ou d'une future option « plus de
    // candidats ». Rendre `undefined` ferait compiler A1 avec la mention « undefined » en
    // guise de philosophie, et le juge A2 arbitrerait entre trois plans dont un sans angle.
    expect(messageDeRefus(["philosophie"], contexte({ step: etape("A1:candidat:4") }))).toContain(
      "aucun des 3 candidats",
    );
    expect(messageDeRefus(["philosophie"], contexte({ step: etape("A1:candidat:0") }))).toContain(
      "aucun des 3 candidats",
    );
    // Et la clé qui ne ressemble à rien ne doit pas s'en tirer non plus.
    expect(messageDeRefus(["philosophie"], contexte({ step: etape("A1") }))).toContain(
      "aucun des 3 candidats",
    );
  });

  it("refuse de faire travailler une passe globale sur un manuscrit vide", () => {
    // W4/W5/W6 « harmonisent le manuscrit COMPLET » (docs/06 §2). Sur zéro pièce, elles
    // rendraient un texte inventé de bout en bout, parfaitement plausible.
    expect(messageDeRefus(["manuscript"], contexte({ step: etape("W4") }))).toContain("vide");
  });

  it("refuse une sortie d'étape absente au lieu de la remplacer", () => {
    // Une sortie manquante signale une arête oubliée dans le plan : c'est une faute de
    // topologie, pas une donnée optionnelle.
    expect(messageDeRefus(["bible"], contexte({ step: etape("A4") }))).toContain("A3");
  });

  it("dit explicitement ce qui est ABSENT plutôt que de rendre du vide", () => {
    // Les non-valeurs légitimes sont rendues en toutes lettres, pour que le modèle lise une
    // information et non un trou : c'est la moitié constructive de la même règle.
    const ctx = contexte({ step: etape("E3:chapitre:1"), pieces: [] });
    const valeurs = resolveVariables(["brandCorpus", "previousSummaries", "sharedBible"], ctx);
    expect(valeurs.brandCorpus).toContain("AUCUN");
    expect(valeurs.previousSummaries).toContain("premier chapitre");
    expect(valeurs.sharedBible).toContain("AUCUNE");
  });
});

/* ======================================= sorties présentes, mais de forme inattendue */

describe("une sortie d'étape de forme inattendue (le modèle a rendu autre chose)", () => {
  it("ne fabrique pas une architecture à partir d'une sortie A2 qui n'est pas un objet", () => {
    // DÉFAUT TROUVÉ (mineur, mais c'est le vice exact que le fichier prétend traquer) :
    // `architectureRetenue` fait `const { evaluations, ...retenue } = a2 as Record<…>`. Sur
    // `null`, la déstructuration rend `{}` ; sur une chaîne, elle rend un objet indexé
    // lettre par lettre ; sur un tableau, un objet à clés numériques. Dans les trois cas,
    // A3 (la bible) et A4 (les briefs) reçoivent un `{{chosenArchitecture}}` qui a l'air
    // d'une donnée et n'en est pas — puis écrivent le sommaire qui leur plaît. La sortie
    // d'A2 est validée par son schéma zod à l'exécution, mais `StepState.output` est une
    // colonne `Json` relue plus tard : la relecture est justement l'endroit où l'on ne
    // contrôle plus rien.
    for (const sortie of [null, "une phrase", [1, 2, 3]]) {
      const ctx = contexte({
        step: etape("A3"),
        outputs: new Map<string, unknown>([["A2", sortie]]),
      });
      expect(
        messageDeRefus(["chosenArchitecture"], ctx),
        `A2 = ${JSON.stringify(sortie)}`,
      ).not.toContain("AUCUN REFUS");
    }
  });

  it("ne rend pas une liste d'angles de recherche VIDE quand R1 a rendu autre chose", () => {
    // Constaté, non échoué : `anglesDeRecherche` rend `[]` dès que `queries` n'est pas un
    // tableau. R2 reçoit alors « [] » comme intention de recherche et part chercher ce qu'il
    // veut. Un `[]` légitime (aucune requête) et un `[]` de repli sont indiscernables — c'est
    // le même vice que ci-dessus, en plus discret.
    const ctx = contexte({
      step: etape("R2"),
      outputs: new Map<string, unknown>([["R1", { requetes: ["angle A"] }]]),
    });
    expect(resolveVariables(["concepts"], ctx).concepts).toBe("[]");
  });
});

/* ===================================== index de chapitre contre position en base */

describe("le chapitre courant est désigné par son NUMÉRO, pas par son rang dans une liste", () => {
  it("donne au rédacteur le brief de SON chapitre, même si A4 les a rendus dans le désordre", () => {
    // DÉFAUT TROUVÉ (important) : `briefDuChapitre` prend `liste[index - 1]` — le rang dans
    // le tableau — alors que chaque brief porte sa `position`. `chapterBriefsSchema` TRIE les
    // positions avant de vérifier qu'elles sont consécutives : un modèle qui rend ses briefs
    // dans l'ordre 3, 1, 2 passe donc la validation. Le rédacteur du chapitre 1 reçoit alors
    // le brief du chapitre 3, tandis que `persist.ts` a correctement rangé le titre du
    // chapitre 3 à la position 4 : le texte et le sommaire du livre parlent de deux livres
    // différents, et rien n'échoue.
    const briefs = {
      briefs: [
        { position: 3, workingTitle: "Troisième", brief: { promesse: "trois" } },
        { position: 1, workingTitle: "Premier", brief: { promesse: "un" } },
        { position: 2, workingTitle: "Deuxième", brief: { promesse: "deux" } },
      ],
    };
    const ctx = contexte({
      step: etape("E3:chapitre:1"),
      outputs: new Map<string, unknown>([["A4", briefs]]),
    });
    expect(resolveVariables(["chapterBrief"], ctx).chapterBrief).toContain("Premier");
  });

  it("ne sert pas le texte d'un autre chapitre quand une pièce manque à l'appel", () => {
    // DÉFAUT TROUVÉ (mineur, latent) : `pieceDuChapitre` prend `chapitres(ctx)[index - 1]`.
    // `persist.ts` centralise pourtant l'arithmétique inverse (`positionDuChapitre`) en
    // disant pourquoi : « disséminée, elle finirait par diverger entre le rédacteur et
    // l'assembleur, et le livre sortirait dans le désordre sans que rien n'échoue ». Elle a
    // divergé ici. Dès qu'une pièce manque à la liste — chapitre non encore écrit lors d'un
    // run partiel (docs/15), version supprimée — le rang glisse et le contexte sert
    // SILENCIEUSEMENT le texte du chapitre suivant.
    const ctx = contexte({
      step: etape("E3:chapitre:2", { chapterIndex: 2 }),
      pieces: [
        piece({ position: 2, title: "Chapitre 1", content: "texte du chapitre 1" }),
        piece({ position: 4, title: "Chapitre 3", content: "texte du chapitre 3" }),
      ],
    });
    const rendu = messageDeRefus(["chapterContent"], ctx);
    expect(rendu, "le chapitre 3 a été servi à la place du chapitre 2").not.toContain(
      "texte du chapitre 3",
    );
  });
});

/* ================================================== seuils de juges du moule */

describe("le seuil injecté dans les prompts (docs/08 §1)", () => {
  it("garde le seuil PAR DÉFAUT tant qu'aucun juge n'est désigné", () => {
    // DÉFAUT TROUVÉ (important) : `threshold` rend le seuil du PREMIER juge du moule qui en
    // déclare un, quel qu'il soit. docs/08 §1 pose 8,5 par défaut, « surchargé juge par
    // juge » — et le commentaire du code le répète. Un moule qui abaisse le seul J7 à 6
    // abaisse en réalité le seuil de TOUS les prompts qui demandent `{{threshold}}` : le
    // Tribunal du lot 4 acceptera à 6 ce qu'il devait refuser à 8,5, et l'arbitrage humain
    // de docs/08 §2 (« aucun abaissement de seuil ») aura été contourné par une ligne de
    // config de moule.
    const indulgent = moldConfigSchema.parse({
      ...moule,
      judges: [
        { judgeKey: "J7-densite", active: true, threshold: 6 },
        { judgeKey: "J3-exactitude", active: true, threshold: 9.5 },
      ],
    });
    const ctx = contexte({ step: etape("E8"), mold: indulgent });
    // 8,5 jusqu'à l'arbitrage du 2026-08-12 (D-068), puis 7,5 jusqu'à celui du 2026-08-15
    // (D-125). La chaîne rend « 7 » et non « 7.0 » : c'est la sérialisation d'un nombre en
    // JavaScript, et c'est bien ce qui part dans le prompt.
    expect(resolveVariables(["threshold"], ctx).threshold).toBe("7");
  });
});

/* ============================== couverture des variables du catalogue */

describe("chaque variable demandée par un gabarit a une source (docs/07 §2)", () => {
  const gabarits = loadTemplates();
  const connues = new Set(knownVariables());

  it("résout les gabarits du chemin du manuscrit POUR LES TROIS niveaux de marque", () => {
    // DÉFAUT TROUVÉ (important) : le Livre d'Or est lancé avec `brand: "aucune"`, le défaut
    // du wizard — donc SANS l'étape R6. Or `R6-corpus-marque` demande `{{brandLevel}}`, qui
    // n'a aucune source dans la table. Tout livre lancé avec le toggle « mention discrète »
    // ou « livre de marque » (docs/10 §1) plante donc à R6, sur la recherche, après S1..S5 —
    // avec un message qui accuse le développeur d'avoir oublié une ligne, ce qui est
    // exactement le cas. La valeur existe pourtant déjà dans le contexte : `options.brand`,
    // que `interdits()` lit trois lignes plus haut.
    const parCle = new Map(gabarits.map((gabarit) => [gabarit.key, gabarit]));
    const manquantes: string[] = [];
    for (const brand of ["aucune", "mention-discrete", "livre-de-marque"] as const) {
      const plan = buildRunPlan({
        options: launchOptionsSchema.parse({ title: "Livre du casseur", brand }),
        mold: moule,
      });
      for (const step of subPlanThrough(plan.steps, [plan.manuscriptCompleteKey])) {
        if (step.promptKey === undefined) continue;
        for (const variable of parCle.get(step.promptKey)?.variables ?? []) {
          if (!connues.has(variable)) manquantes.push(`${brand} — ${step.promptKey}.${variable}`);
        }
      }
    }
    expect(manquantes, "variables sans source sur le chemin du manuscrit").toEqual([]);
  });

  it("ne laisse sans source que des gabarits dont le lot n'est pas arrivé", () => {
    // 55 variables sur 132 n'ont aujourd'hui aucune source : visuels (lot 5), audio et
    // traduction (lots 6-7), réécritures du Tribunal (lot 4) et gabarits de moule. C'est
    // légitime — mais le jour où un gabarit de stratégie, de recherche, d'architecture,
    // d'écriture ou de buzz oubliera une variable, ce test le dira AU LANCEMENT plutôt qu'à
    // la centième étape d'un run. Voir le rapport : rien ne contrôle aujourd'hui, au
    // lancement, que les gabarits du plan sont résolubles.
    const enRetard = new Set(["images", "audio", "traduction", "reecriture", "moule"]);
    const impardonnables: string[] = [];
    for (const gabarit of gabarits) {
      if (enRetard.has(gabarit.phase)) continue;
      for (const variable of gabarit.variables) {
        if (!connues.has(variable)) impardonnables.push(`${gabarit.key}.${variable}`);
      }
    }
    expect(impardonnables, "variables sans source dans un gabarit du lot 3").toEqual([]);
  });
});

/* ============================ plan de clarté 1.3 / 1.4 : histoires, limite, fuite des noms */

const NOM = "NOM-TEMOIN";
const SOURCE = "SOURCE-TEMOIN";

function histoire(id: string, titre: string) {
  return {
    id,
    title: titre,
    summary:
      "Une histoire vraie, racontée en un paragraphe assez long pour passer le seuil de quatre-vingts caractères.",
    protagonist: "Une personne",
    illustrates: "un concept",
    hook: "Accroche.",
    emotion: "curiosite",
  };
}

function contexteDeChapitre(
  index: number,
  extra: Partial<RunContext> = {},
): RunContext & { outputs: Map<string, unknown> } {
  const sorties = new Map<string, unknown>([
    [
      "R4",
      {
        stories: [histoire("hist-2", "Le lundi de Nadia"), histoire("hist-3", "Le jeudi de Paul")],
      },
    ],
    [
      "A4",
      {
        briefs: [
          {
            position: 2,
            workingTitle: "Un",
            brief: { objective: "o", openingStory: "[hist-2] Nadia." },
          },
          {
            position: 3,
            workingTitle: "Deux",
            brief: { objective: "o", openingStory: "[hist-3] Paul." },
          },
        ],
      },
    ],
    ["S6", { storyRule: { maxWordsWithoutStory: 450, rationale: "r" } }],
  ]);
  return contexte({
    step: etape(`E3:chapitre:${index}`, { chapterIndex: index }),
    outputs: sorties,
    ...extra,
  }) as RunContext & { outputs: Map<string, unknown> };
}

describe("E3 et E2 reçoivent les histoires de LEUR chapitre", () => {
  it("le chapitre 2 reçoit ses histoires et pas celles du chapitre 3", () => {
    const valeurs = resolveVariables(["chapterStories"], contexteDeChapitre(2));
    expect(valeurs.chapterStories).toContain("hist-2");
    expect(valeurs.chapterStories).not.toContain("hist-3");
    expect(valeurs.chapterStories).not.toContain("Le jeudi de Paul");
  });

  it("un chapitre sans histoire réservée le dit clairement", () => {
    const ctx = contexteDeChapitre(2);
    ctx.outputs.set("A4", {
      briefs: [{ position: 2, workingTitle: "Un", brief: { objective: "o" } }],
    });
    expect(resolveVariables(["chapterStories"], ctx).chapterStories).toContain("AUCUNE histoire");
  });

  it("une scène composée, quand un autre chapitre cite sa réserve : aucune histoire, journal vide", () => {
    const evenements: string[] = [];
    const ctx = contexteDeChapitre(2, { journal: (evenement) => evenements.push(evenement) });
    ctx.outputs.set("A4", {
      briefs: [
        {
          position: 2,
          workingTitle: "Un",
          brief: { objective: "o", openingStory: "Scène composée : Imaginez un lundi matin." },
        },
        {
          position: 3,
          workingTitle: "Deux",
          brief: { objective: "o", openingStory: "[hist-3] Paul." },
        },
      ],
    });
    const texte = resolveVariables(["chapterStories"], ctx).chapterStories as string;
    expect(texte).toContain("AUCUNE histoire");
    expect(texte).not.toContain("hist-");
    expect(texte).not.toContain("Le jeudi de Paul");
    expect(evenements).toEqual([]);
  });

  it("un ancien run sans identifiant : la réserve entière, avec la consigne, et un journal sans texte", () => {
    const evenements: { evenement: string; details: Record<string, unknown> }[] = [];
    const ctx = contexteDeChapitre(2, {
      journal: (evenement, details) => evenements.push({ evenement, details }),
    });
    ctx.outputs.set("A4", {
      briefs: [
        {
          position: 2,
          workingTitle: "Un",
          brief: { objective: "o", openingStory: "Une scène du lundi matin, sans repère." },
        },
      ],
    });
    const texte = resolveVariables(["chapterStories"], ctx).chapterStories as string;
    expect(texte).toContain("hist-2");
    expect(texte).toContain("hist-3");
    expect(texte).toContain("n'utiliser que celle que décrit le brief, sinon aucune");
    expect(texte).not.toContain("AUCUNE histoire");
    expect(evenements).toHaveLength(1);
    expect(JSON.stringify(evenements)).not.toContain("lundi matin");
    expect(JSON.stringify(evenements)).not.toContain("Nadia");
  });

  it("le titre est reconnu malgré guillemets, casse et accents, dans openingStory seulement", () => {
    const ctx = contexteDeChapitre(2);
    ctx.outputs.set("A4", {
      briefs: [
        {
          position: 2,
          workingTitle: "Le jeudi de Paul",
          brief: { objective: "Le jeudi de Paul", openingStory: "« LE LUNDI DE NADIA »" },
        },
      ],
    });
    const texte = resolveVariables(["chapterStories"], ctx).chapterStories as string;
    expect(texte).toContain("hist-2");
    expect(texte).not.toContain("hist-3");
    ctx.outputs.set("R4", { stories: [histoire("hist-9", "Élève à l'écoute")] });
    ctx.outputs.set("A4", {
      briefs: [
        {
          position: 2,
          workingTitle: "x",
          brief: { objective: "o", openingStory: "eleve a l'ecoute" },
        },
      ],
    });
    expect(resolveVariables(["chapterStories"], ctx).chapterStories).toContain("hist-9");
  });

  it("un titre ambigu (deux histoires) ne choisit pas : réserve entière et consigne", () => {
    const ctx = contexteDeChapitre(2);
    ctx.outputs.set("R4", {
      stories: [histoire("a-1", "Le lundi"), histoire("a-2", "Le lundi de Nadia")],
    });
    ctx.outputs.set("A4", {
      briefs: [
        {
          position: 2,
          workingTitle: "x",
          brief: { objective: "o", openingStory: "Le lundi de Nadia, à la maison." },
        },
      ],
    });
    const texte = resolveVariables(["chapterStories"], ctx).chapterStories as string;
    expect(texte).toContain("a-1");
    expect(texte).toContain("a-2");
    expect(texte).toContain("sinon aucune");
  });

  it("R4 absent lève l'erreur de fromStep", () => {
    const ctx = contexteDeChapitre(2);
    ctx.outputs.delete("R4");
    expect(() => resolveVariables(["chapterStories"], ctx)).toThrow(/R4/);
  });

  it("la limite fournie à E3 est égale à celle fournie à J6", () => {
    const ctx = contexteDeChapitre(2);
    const limiteE3 = resolveVariables(["storyWordLimit"], ctx).storyWordLimit;
    expect(limiteE3).toContain("450");
    const pourJ6 = contexteDuJuge("J6-ennui", ctx);
    expect(pourJ6).toBeDefined();
    expect(pourJ6).toContain(limiteE3);
  });

  it("sans S6, la limite est déclarée absente et aucun seuil n'est inventé", () => {
    const ctx = contexteDeChapitre(2);
    ctx.outputs.delete("S6");
    const limite = resolveVariables(["storyWordLimit"], ctx).storyWordLimit;
    expect(limite).toContain("S6 absent");
    expect(limite).not.toMatch(/\b\d{3}\b/);
    expect(contexteDuJuge("J6-ennui", ctx)).toContain(limite);
  });

  it("le juge ne dit plus que le mantra doit revenir d'une unité à l'autre", () => {
    const pourJ5 = contexteDuJuge("J5-anti-redondance", contexteDeChapitre(2)) ?? "";
    expect(pourJ5).not.toContain("DOIT revenir d'une unité à l'autre");
    expect(pourJ5).toContain("revient environ trois fois");
  });
});

describe("les rédacteurs ne reçoivent que les analogies retenues", () => {
  it("rejected (images signature, noms d'auteurs) ne part jamais", () => {
    const ctx = contexteDeChapitre(2);
    ctx.outputs.set("R5", {
      analogies: [{ concept: "c", analogy: "La boîte à chaussures", mapping: "m", limit: "l" }],
      rejected: [{ concept: "c", analogy: "IMAGE-SIGNATURE-TEMOIN de AUTEUR-TEMOIN", reason: "r" }],
      sources: [],
    });
    const texte = JSON.stringify(resolveVariables(["analogies"], ctx).analogies);
    expect(texte).toContain("La boîte à chaussures");
    expect(texte).not.toContain("IMAGE-SIGNATURE-TEMOIN");
    expect(texte).not.toContain("AUTEUR-TEMOIN");
  });
});

describe("aucun nom de profil ni source d'inspiration ne part dans une consigne", () => {
  const profil = {
    name: NOM,
    mechanics: {
      structure: "Une histoire puis une règle.",
      rhythm: "Court.",
      readerRelation: "Vous.",
      devices: ["Un cas"],
      avoids: ["Le jargon"],
      analysisSources: [SOURCE],
      inspiredBy: SOURCE,
    },
  };

  it("narrationPourPrompt ne rend que les procédés", () => {
    const propre = narrationPourPrompt(profil);
    expect(JSON.stringify(propre)).not.toContain(NOM);
    expect(JSON.stringify(propre)).not.toContain(SOURCE);
    expect(Object.keys(propre ?? {}).sort()).toEqual(
      ["avoids", "devices", "readerRelation", "rhythm", "structure"].sort(),
    );
  });

  it("les deux résolveurs et tout le catalogue compilé en sont exempts", () => {
    const ctx = contexte({ narration: profil });
    const { narration, narrationProfile } = resolveVariables(
      ["narration", "narrationProfile"],
      ctx,
    );
    expect(narration).not.toContain(NOM);
    expect(narration).not.toContain(SOURCE);
    expect(narrationProfile).not.toContain(SOURCE);
    for (const gabarit of loadTemplates()) {
      // Une valeur DISTINCTE par variable : si un autre résolveur laissait fuir le nom du
      // profil, il serait vu ici (une valeur « x » partout ne montrerait rien).
      const values = Object.fromEntries(
        gabarit.variables.map((v) => {
          try {
            const resolue = resolveVariables([v], ctx)[v];
            if (typeof resolue === "string") return [v, resolue];
          } catch {
            // variable qui exige une étape absente du contexte d'essai : valeur factice
          }
          return [v, `VALEUR-FACTICE-${v}`];
        }),
      );
      const { content } = compilePrompt(gabarit, { values });
      expect(content, gabarit.key).not.toContain(NOM);
      expect(content, gabarit.key).not.toContain(SOURCE);
    }
  });

  it("l'appel au juge des consignes n'en contient pas non plus", () => {
    const ctx = contexte({ narration: profil });
    const exigences = exigencesDuLivre(ctx);
    expect(exigences.join("\n")).toContain("fourni à E1");
    const appel = buildJudgePrompt({
      prompts: [{ key: "E1-voix-auteur", content: "x" }],
      identityCard: "{}",
      requirements: exigences,
    });
    expect(appel).not.toContain(NOM);
    expect(appel).not.toContain(SOURCE);
  });

  it("sans profil, le juge lit « aucun profil imposé »", () => {
    expect(exigencesDuLivre(contexte()).join("\n")).toContain("aucun profil imposé");
  });
});
