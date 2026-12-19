/**
 * Tests des miroirs zod du livre et du manuscrit (`packages/shared/src/schemas/book.ts`),
 * plus le contrat d'édition ajouté par D-014/D-015/D-017 : code de campagne, URL courte
 * `/r/<code>?f=…&d=…` (docs/09 §6 et §6 bis) et retour de publication (docs/15 §2 bis).
 *
 * docs/16 §1 : « schémas zod […] (fixtures valides ET invalides) ». Chaque `describe`
 * porte donc au moins une fixture valide RÉALISTE — celle qu'un vrai livre produirait —
 * et la série des entrées qui doivent être refusées.
 *
 * Les zones D-014 touchent l'argent (une fiche produit sans ASIN est une vente perdue,
 * docs/15 §2 bis) et l'irrévocable (un QR imprimé ne se corrige pas, docs/09 §6) : elles
 * sont testées borne par borne.
 */

import { describe, expect, it } from "vitest";
import {
  amazonUrlSchema,
  asinSchema,
  bibleTermSchema,
  bookBibleSchema,
  campaignCodeSchema,
  campaignUrl,
  CAMPAIGN_CODE_ALPHABET,
  CAMPAIGN_CODE_LENGTH,
  CAMPAIGN_DESTINATIONS,
  CAMPAIGN_FORMATS,
  chapterBriefSchema,
  factSourceSchema,
  factUsedInSchema,
  identityCardSchema,
  isValidIsbn13,
  isWebPackageComplete,
  printIsbnSchema,
  publicationFeedbackSchema,
  recurringExampleSchema,
  sharedBibleSchema,
  slidersSchema,
} from "./book";

/**
 * Les casts ci-dessous existent pour prouver la défense À L'EXÉCUTION : les signatures
 * de `campaignUrl` interdisent déjà ces valeurs à la compilation, mais la valeur arrive
 * en vrai d'un JSON de base de données, où le typage TypeScript ne protège plus rien.
 */
function asFormat(value: string): (typeof CAMPAIGN_FORMATS)[number] {
  return value as (typeof CAMPAIGN_FORMATS)[number];
}
function asDestination(value: string): (typeof CAMPAIGN_DESTINATIONS)[number] {
  return value as (typeof CAMPAIGN_DESTINATIONS)[number];
}

/**
 * ISBN-13 réel, dont la clé de contrôle est recalculée À LA MAIN ici (ISO 2108 : poids
 * 1 et 3 alternés en partant du premier chiffre, somme multiple de 10) :
 *
 *   chiffre :  9   7   8   2   0   2   0   4   9   3   7   2   7
 *   poids   : ×1  ×3  ×1  ×3  ×1  ×3  ×1  ×3  ×1  ×3  ×1  ×3  ×1
 *   produit :  9  21   8   6   0   6   0  12   9   9   7   6   7
 *   somme   : 9+21+8+6+0+6+0+12+9+9+7+6+7 = 100 → 100 % 10 === 0 ✔ valide
 *
 * Sa variante à tirets normalisée est `978-2-02-049372-7`, et `9782020493728` (dernier
 * chiffre modifié) donne 101, donc invalide — c'est la fixture de rejet.
 */
const ISBN_BROCHE = "9782020493727";

// =============================================================================
// 1. Champs `Json` du livre et du manuscrit (docs/04)
// =============================================================================

describe("slidersSchema — `Book.sliders` (docs/04, docs/10 §1)", () => {
  const VALIDE = { technicite: 40, ton: 65, densite: 55, humour: 20 };

  it("accepte les quatre curseurs du wizard", () => {
    expect(slidersSchema.parse(VALIDE)).toEqual(VALIDE);
  });

  it("accepte les deux bornes 0 et 100", () => {
    expect(slidersSchema.safeParse({ technicite: 0, ton: 0, densite: 0, humour: 0 }).success).toBe(
      true,
    );
    expect(
      slidersSchema.safeParse({ technicite: 100, ton: 100, densite: 100, humour: 100 }).success,
    ).toBe(true);
  });

  it("refuse -1 et 101, juste au-delà des bornes", () => {
    expect(slidersSchema.safeParse({ ...VALIDE, technicite: -1 }).success).toBe(false);
    expect(slidersSchema.safeParse({ ...VALIDE, humour: 101 }).success).toBe(false);
  });

  it("refuse une valeur non entière : un curseur est un cran, pas une mesure", () => {
    expect(slidersSchema.safeParse({ ...VALIDE, densite: 55.5 }).success).toBe(false);
  });

  it("refuse un curseur manquant et un curseur en chaîne", () => {
    expect(slidersSchema.safeParse({ technicite: 40, ton: 65, densite: 55 }).success).toBe(false);
    expect(slidersSchema.safeParse({ ...VALIDE, ton: "65" }).success).toBe(false);
  });

  it("est `.strict()` : une clé inconnue est rejetée, pas silencieusement supprimée", () => {
    expect(slidersSchema.safeParse({ ...VALIDE, suspense: 30 }).success).toBe(false);
  });
});

describe("identityCardSchema — Carte d'Identité du Livre, S1 (annexe 99 B.1)", () => {
  function carteValide(): Record<string, unknown> {
    return {
      subject: "Déployer l'IA générative dans une PME sans casser les équipes",
      subGenre: "essai pratique de management",
      reader: {
        audience: "dirigeants",
        level: "aucune compétence technique, usage bureautique quotidien",
        description: "Dirigeant de TPE/PME de 10 à 200 personnes, pressé, sceptique et curieux",
      },
      implicitPromise: "Vous saurez par où commencer lundi matin, et ce qu'il ne faut pas faire",
      expectedTone: "direct, chaleureux, jamais jargonnant",
      differentiatingAngle: "partir des refus des équipes plutôt que des capacités des modèles",
      dangers: {
        cliches: ["« l'IA va remplacer les emplois »", "« il suffit d'un bon prompt »"],
        frequentFactualErrors: [
          "confondre modèle et produit",
          "citer des chiffres d'adoption 2023",
        ],
        sensitiveTopics: ["suppressions de postes", "surveillance des salariés"],
      },
    };
  }

  it("accepte une carte complète", () => {
    expect(identityCardSchema.safeParse(carteValide()).success).toBe(true);
  });

  it("remplit `dangers` avec trois listes vides quand la section est absente", () => {
    const sansDangers = carteValide();
    delete sansDangers.dangers;
    const carte = identityCardSchema.parse(sansDangers);
    expect(carte.dangers).toEqual({
      cliches: [],
      frequentFactualErrors: [],
      sensitiveTopics: [],
    });
  });

  it("refuse une chaîne vide : les huit rubriques de l'annexe 99 B.1 sont obligatoires", () => {
    expect(identityCardSchema.safeParse({ ...carteValide(), subject: "" }).success).toBe(false);
    expect(identityCardSchema.safeParse({ ...carteValide(), expectedTone: "" }).success).toBe(
      false,
    );
  });

  it("refuse un public hors de la liste `AUDIENCES` (annexe 99 L.2bis)", () => {
    const carte = carteValide();
    expect(
      identityCardSchema.safeParse({
        ...carte,
        reader: { audience: "adolescents", level: "n", description: "d" },
      }).success,
    ).toBe(false);
  });

  it("refuse une rubrique manquante (`differentiatingAngle`)", () => {
    const carte = carteValide();
    delete carte.differentiatingAngle;
    expect(identityCardSchema.safeParse(carte).success).toBe(false);
  });

  it("est `.strict()` à la racine, dans `reader` et dans `dangers`", () => {
    expect(identityCardSchema.safeParse({ ...carteValide(), motsCles: [] }).success).toBe(false);
    expect(
      identityCardSchema.safeParse({
        ...carteValide(),
        reader: {
          audience: "dirigeants",
          level: "n",
          description: "d",
          age: 45,
        },
      }).success,
    ).toBe(false);
    expect(
      identityCardSchema.safeParse({
        ...carteValide(),
        dangers: { cliches: [], frequentFactualErrors: [], sensitiveTopics: [], pieges: [] },
      }).success,
    ).toBe(false);
  });
});

describe("bibleTermSchema — glossaire imposé (A3, J4)", () => {
  const VALIDE = {
    term: "agent",
    definition: "Programme qui décide seul de l'outil à utiliser pour atteindre un but donné.",
    forbiddenSynonyms: ["assistant", "bot", "copilote"],
  };

  it("accepte un terme du glossaire avec ses synonymes interdits", () => {
    expect(bibleTermSchema.parse(VALIDE)).toEqual(VALIDE);
  });

  it("laisse `forbiddenSynonyms` à `[]` quand aucun synonyme n'est interdit", () => {
    const terme = bibleTermSchema.parse({ term: "prompt", definition: "Consigne donnée." });
    expect(terme.forbiddenSynonyms).toEqual([]);
  });

  it("refuse un terme ou une définition vide", () => {
    expect(bibleTermSchema.safeParse({ ...VALIDE, term: "" }).success).toBe(false);
    expect(bibleTermSchema.safeParse({ ...VALIDE, definition: "" }).success).toBe(false);
  });

  it("refuse une liste de synonymes contenant autre chose qu'une chaîne", () => {
    expect(bibleTermSchema.safeParse({ ...VALIDE, forbiddenSynonyms: [42] }).success).toBe(false);
  });

  it("est `.strict()`", () => {
    expect(bibleTermSchema.safeParse({ ...VALIDE, chapitre: 3 }).success).toBe(false);
  });
});

describe("recurringExampleSchema — personnage fil rouge (A3)", () => {
  const VALIDE = {
    name: "Nadia",
    role: "directrice d'une PME de 40 salariés dans l'agroalimentaire",
    description: "Sceptique de départ ; sert de témoin dans chaque chapitre.",
  };

  it("accepte un fil rouge complet", () => {
    expect(recurringExampleSchema.parse(VALIDE)).toEqual(VALIDE);
  });

  it("refuse un champ vide et un champ manquant", () => {
    expect(recurringExampleSchema.safeParse({ ...VALIDE, name: "" }).success).toBe(false);
    expect(recurringExampleSchema.safeParse({ name: "Nadia", role: "directrice" }).success).toBe(
      false,
    );
  });

  it("est `.strict()`", () => {
    expect(recurringExampleSchema.safeParse({ ...VALIDE, age: 44 }).success).toBe(false);
  });
});

describe("bookBibleSchema — `Book.bible` (A3, annexe 99 C.3 et M.1)", () => {
  it("produit quatre listes vides à partir d'une bible minimale (défauts)", () => {
    const bible = bookBibleSchema.parse({});
    expect(bible.glossary).toEqual([]);
    expect(bible.recurringExamples).toEqual([]);
    expect(bible.arcs).toEqual([]);
    expect(bible.styleRules).toEqual([]);
    // Les champs facultatifs restent absents : aucun défaut inventé.
    expect(bible.mantra).toBeUndefined();
    expect(bible.signatureConcept).toBeUndefined();
    expect(bible.characters).toBeUndefined();
    expect(bible.world).toBeUndefined();
  });

  it("accepte une bible non-fiction complète, mantra et concept-signature compris", () => {
    const resultat = bookBibleSchema.safeParse({
      glossary: [
        { term: "agent", definition: "Programme qui décide seul.", forbiddenSynonyms: [] },
      ],
      recurringExamples: [
        { name: "Nadia", role: "directrice d'une PME", description: "Le témoin du livre." },
      ],
      arcs: ["du refus à l'usage quotidien", "de l'outil isolé au processus"],
      styleRules: ["jamais de futur prophétique", "un exemple chiffré par chapitre"],
      mantra: "Commencez par le travail, pas par l'outil.",
      signatureConcept: "la dette d'attention",
    });
    expect(resultat.success).toBe(true);
  });

  it("accepte la bible narrative du moule fiction (annexe 99 M.1)", () => {
    const resultat = bookBibleSchema.safeParse({
      characters: [
        {
          name: "Iris",
          want: "prouver sa théorie",
          need: "être crue",
          arc: "de l'orgueil au lien",
        },
      ],
      world: "Marseille, 2043, après la panne longue.",
    });
    expect(resultat.success).toBe(true);
  });

  it("refuse un personnage incomplet (`need` manquant) et un `arc` non textuel", () => {
    expect(
      bookBibleSchema.safeParse({
        characters: [{ name: "Iris", want: "prouver", arc: "de l'orgueil au lien" }],
      }).success,
    ).toBe(false);
    expect(bookBibleSchema.safeParse({ arcs: [{ titre: "arc 1" }] }).success).toBe(false);
  });

  it("refuse une entrée de glossaire invalide en profondeur", () => {
    expect(bookBibleSchema.safeParse({ glossary: [{ term: "agent" }] }).success).toBe(false);
  });

  it("est `.strict()`, à la racine comme dans `characters`", () => {
    expect(bookBibleSchema.safeParse({ tonGeneral: "chaleureux" }).success).toBe(false);
    expect(
      bookBibleSchema.safeParse({
        characters: [{ name: "Iris", want: "w", need: "n", arc: "a", age: 30 }],
      }).success,
    ).toBe(false);
  });
});

describe("sharedBibleSchema — `Series.sharedBible` (docs/04, J5 inter-livres)", () => {
  it("produit trois listes vides à partir d'une bible partagée minimale", () => {
    const partagee = sharedBibleSchema.parse({});
    expect(partagee.glossary).toEqual([]);
    expect(partagee.styleRules).toEqual([]);
    expect(partagee.coveredTopics).toEqual([]);
    expect(partagee.positioning).toBeUndefined();
  });

  it("accepte une bible de collection réaliste", () => {
    const resultat = sharedBibleSchema.safeParse({
      glossary: [
        { term: "agent", definition: "Programme qui décide seul.", forbiddenSynonyms: ["bot"] },
      ],
      styleRules: ["vouvoiement", "pas de superlatifs"],
      coveredTopics: ["tome 1 : le premier déploiement", "tome 2 : la formation des équipes"],
      positioning: "La collection de référence du déploiement de l'IA en TPE/PME.",
    });
    expect(resultat.success).toBe(true);
  });

  it("refuse un sujet déjà couvert exprimé autrement qu'en chaîne", () => {
    expect(sharedBibleSchema.safeParse({ coveredTopics: [{ tome: 1 }] }).success).toBe(false);
  });

  it("est `.strict()`", () => {
    expect(sharedBibleSchema.safeParse({ auteur: "Will" }).success).toBe(false);
  });
});

describe("chapterBriefSchema — brief A4 (annexe 99 C.3)", () => {
  function briefValide(): Record<string, unknown> {
    return {
      objective: "Faire choisir au lecteur son premier cas d'usage",
      promise: "Sortir du chapitre avec un cas d'usage écrit sur une feuille",
      factIds: ["fact_a1b2", "fact_c3d4"],
      openingStory: "Le lundi où Nadia a interdit l'IA, puis l'a réautorisée le jeudi.",
      plannedVisuals: [
        { figKey: "fig:matrice-cas-usage", type: "schema", message: "Effort faible / gain fort" },
        { figKey: "fig:adoption", type: "chart", message: "Adoption réelle mois après mois" },
      ],
      transition: "Reste à savoir qui, dans l'équipe, portera ce cas d'usage.",
      targetWords: 2_400,
      transformation: "Le lecteur sait classer trois cas d'usage par effort et par gain.",
    };
  }

  it("accepte un brief complet", () => {
    expect(chapterBriefSchema.safeParse(briefValide()).success).toBe(true);
  });

  it("accepte un brief minimal et remplit `factIds` et `plannedVisuals`", () => {
    const brief = chapterBriefSchema.parse({
      objective: "Poser le vocabulaire",
      promise: "Cinq mots suffisent",
      targetWords: 900,
    });
    expect(brief.factIds).toEqual([]);
    expect(brief.plannedVisuals).toEqual([]);
    expect(brief.openingStory).toBeUndefined();
  });

  it("exige un `targetWords` entier POSITIF : 0 et -100 sont refusés", () => {
    const brief = briefValide();
    expect(chapterBriefSchema.safeParse({ ...brief, targetWords: 0 }).success).toBe(false);
    expect(chapterBriefSchema.safeParse({ ...brief, targetWords: -100 }).success).toBe(false);
    expect(chapterBriefSchema.safeParse({ ...brief, targetWords: 1 }).success).toBe(true);
    expect(chapterBriefSchema.safeParse({ ...brief, targetWords: 1_200.5 }).success).toBe(false);
    expect(chapterBriefSchema.safeParse({ ...brief, targetWords: "2400" }).success).toBe(false);
  });

  it("refuse `objective`/`promise` vides ou absents", () => {
    expect(chapterBriefSchema.safeParse({ ...briefValide(), objective: "" }).success).toBe(false);
    const sansPromesse = briefValide();
    delete sansPromesse.promise;
    expect(chapterBriefSchema.safeParse(sansPromesse).success).toBe(false);
  });

  it("refuse un type de visuel hors des trois autorisés (docs/09 §2)", () => {
    expect(
      chapterBriefSchema.safeParse({
        ...briefValide(),
        plannedVisuals: [{ figKey: "fig:x", type: "photo", message: "m" }],
      }).success,
    ).toBe(false);
  });

  it("refuse un visuel sans clé `{{fig:…}}`", () => {
    expect(
      chapterBriefSchema.safeParse({
        ...briefValide(),
        plannedVisuals: [{ figKey: "", type: "schema", message: "m" }],
      }).success,
    ).toBe(false);
  });

  it("est `.strict()`, à la racine comme dans `plannedVisuals`", () => {
    expect(chapterBriefSchema.safeParse({ ...briefValide(), duree: 12 }).success).toBe(false);
    expect(
      chapterBriefSchema.safeParse({
        ...briefValide(),
        plannedVisuals: [{ figKey: "fig:x", type: "schema", message: "m", legende: "l" }],
      }).success,
    ).toBe(false);
  });
});

describe("factUsedInSchema — `Fact.usedIn` (docs/04)", () => {
  it("accepte des positions de chapitres et une langue", () => {
    expect(factUsedInSchema.parse({ chapterPositions: [0, 3, 7], locale: "fr" })).toEqual({
      chapterPositions: [0, 3, 7],
      locale: "fr",
    });
  });

  it("laisse `chapterPositions` à `[]` quand le fait n'est encore utilisé nulle part", () => {
    const usage = factUsedInSchema.parse({});
    expect(usage.chapterPositions).toEqual([]);
    expect(usage.locale).toBeUndefined();
  });

  it("refuse une position négative ou non entière", () => {
    expect(factUsedInSchema.safeParse({ chapterPositions: [-1] }).success).toBe(false);
    expect(factUsedInSchema.safeParse({ chapterPositions: [2.5] }).success).toBe(false);
  });

  it("refuse une langue hors de `LOCALES` (fr, en)", () => {
    expect(factUsedInSchema.safeParse({ locale: "de" }).success).toBe(false);
  });

  it("est `.strict()`", () => {
    expect(factUsedInSchema.safeParse({ chapterIds: ["c1"] }).success).toBe(false);
  });
});

describe("factSourceSchema — une source telle que la FactBase la stocke (N.1)", () => {
  const VALIDE = {
    url: "https://www.insee.fr/fr/statistiques/8280974",
    title: "Insee — Usages de l'intelligence artificielle par les entreprises",
    quote: "En 2024, 10 % des sociétés d'au moins 10 personnes utilisent une IA.",
    date: "2024-11-28",
    reliability: 5,
  };

  it("accepte une source complète", () => {
    expect(factSourceSchema.parse(VALIDE)).toEqual(VALIDE);
  });

  it("accepte une source réduite à son URL, son titre et sa fiabilité", () => {
    const source = factSourceSchema.parse({
      url: "https://example.org/a",
      title: "A",
      reliability: 3,
    });
    expect(source.quote).toBeUndefined();
  });

  it("refuse une source sans URL : « une source sans URL n'est pas une source » (N.1)", () => {
    expect(factSourceSchema.safeParse({ title: "A", reliability: 3 }).success).toBe(false);
    expect(
      factSourceSchema.safeParse({ url: "pas-une-url", title: "A", reliability: 3 }).success,
    ).toBe(false);
  });

  it("refuse une fiabilité hors de 1-5 ou non entière, et un titre vide", () => {
    expect(factSourceSchema.safeParse({ ...VALIDE, reliability: 0 }).success).toBe(false);
    expect(factSourceSchema.safeParse({ ...VALIDE, reliability: 6 }).success).toBe(false);
    expect(factSourceSchema.safeParse({ ...VALIDE, reliability: 3.5 }).success).toBe(false);
    expect(factSourceSchema.safeParse({ ...VALIDE, title: "" }).success).toBe(false);
  });

  it("DÉFAUT CONNU — n'est PAS `.strict()` : une clé inconnue est supprimée en silence", () => {
    // `factSourceSchema` réexporte `sourceRefSchema` (common.ts:71), le SEUL schéma de
    // cette famille déclaré sans `.strict()`. Tous les autres schémas de `book.ts`
    // rejettent une clé inconnue ; celui-ci la « nettoie » (mode `strip` par défaut de
    // zod). Une source annotée `{ ..., consulteLe: "..." }` par un prompt perd donc son
    // champ sans le moindre signal, exactement le défaut relevé par le test CASSEUR de
    // `config.test.ts` sur les objets imbriqués.
    // À INVERSER (`success` → `false`) dès que `.strict()` sera ajouté dans common.ts.
    const resultat = factSourceSchema.safeParse({ ...VALIDE, consulteLe: "2026-08-03" });
    expect(resultat.success).toBe(true);
    expect(resultat.success && "consulteLe" in resultat.data).toBe(false);
  });
});

// =============================================================================
// 2. Édition : code de campagne et retour de publication (D-014, D-015 §2, D-017)
// =============================================================================

describe("campaignCodeSchema — code de campagne d'une `Edition` (docs/09 §6, D-014)", () => {
  const CODE = "k7m2pq9wxt"; // 10 caractères, tous dans l'alphabet.

  it("épingle la longueur et l'alphabet du contrat", () => {
    expect(CAMPAIGN_CODE_LENGTH).toBe(10);
    expect(CODE).toHaveLength(CAMPAIGN_CODE_LENGTH);
    expect(campaignCodeSchema.parse(CODE)).toBe(CODE);
  });

  it("accepte chaque caractère de `CAMPAIGN_CODE_ALPHABET`", () => {
    for (const caractere of CAMPAIGN_CODE_ALPHABET) {
      expect(campaignCodeSchema.safeParse(caractere.repeat(CAMPAIGN_CODE_LENGTH)).success).toBe(
        true,
      );
    }
  });

  it("exclut les caractères ambigus à la recopie : i, l, o, u, 0, 1", () => {
    // Un code est recopié À LA MAIN par le lecteur qui n'arrive pas à scanner :
    // `1`/`l` et `0`/`o` se confondent, `u`/`v` aussi dans certaines fontes.
    for (const ambigu of ["i", "l", "o", "u", "0", "1"]) {
      expect(CAMPAIGN_CODE_ALPHABET).not.toContain(ambigu);
      expect(campaignCodeSchema.safeParse(`k7m2pq9wx${ambigu}`).success).toBe(false);
    }
  });

  it("refuse 9 et 11 caractères — la longueur est exacte, jamais « au moins »", () => {
    expect(campaignCodeSchema.safeParse("k7m2pq9wx").success).toBe(false);
    expect(campaignCodeSchema.safeParse("k7m2pq9wxtz").success).toBe(false);
    expect(campaignCodeSchema.safeParse("").success).toBe(false);
  });

  it("refuse les majuscules : le code vit en minuscules dans l'URL imprimée", () => {
    expect(campaignCodeSchema.safeParse(CODE.toUpperCase()).success).toBe(false);
    expect(campaignCodeSchema.safeParse("K7m2pq9wxt").success).toBe(false);
  });

  it("refuse un tiret, un espace et un caractère accentué", () => {
    expect(campaignCodeSchema.safeParse("k7m2-q9wxt").success).toBe(false);
    expect(campaignCodeSchema.safeParse("k7m2 q9wxt").success).toBe(false);
    expect(campaignCodeSchema.safeParse("k7m2pq9wxé").success).toBe(false);
  });

  it("refuse un code qui n'est pas une chaîne", () => {
    expect(campaignCodeSchema.safeParse(1_234_567_890).success).toBe(false);
    expect(campaignCodeSchema.safeParse(null).success).toBe(false);
  });
});

describe("CAMPAIGN_FORMATS / CAMPAIGN_DESTINATIONS — axes portés par l'URL (D-015 §2, D-017)", () => {
  it("le format vaut exactement `p` ou `e` — et rien d'autre", () => {
    // D-015 §2 : le format N'EST PAS dans le code. `Edition` n'a pas d'axe format, donc
    // son `@unique` ne pourrait pas le porter ; c'est un suffixe d'URL posé à la
    // fabrication (`?f=p` / `?f=e`).
    expect([...CAMPAIGN_FORMATS]).toEqual(["p", "e"]);
  });

  it("la destination vaut exactement `news`, `appel` ou `contact` (docs/09 §6 et §6 bis)", () => {
    expect([...CAMPAIGN_DESTINATIONS]).toEqual(["news", "appel", "contact"]);
  });
});

describe("campaignUrl — l'URL courte imprimée `<base>/r/<code>?f=…&d=…` (docs/09 §6)", () => {
  const CODE = "k7m2pq9wxt";

  it("compose exactement l'URL attendue, ordre des paramètres compris", () => {
    // L'ordre est FIXE : le QR est relu par un décodeur à la fabrication (docs/13 §2 bis)
    // et la comparaison se fait sur la chaîne exacte.
    expect(
      campaignUrl({
        baseUrl: "https://axion-ia.com",
        code: CODE,
        format: "p",
        destination: "appel",
      }),
    ).toBe("https://axion-ia.com/r/k7m2pq9wxt?f=p&d=appel");
  });

  it("ne produit jamais de double slash, quelle que soit la base fournie", () => {
    for (const base of [
      "https://axion-ia.com/",
      "https://axion-ia.com//",
      "https://axion-ia.com",
    ]) {
      const url = campaignUrl({ baseUrl: base, code: CODE, format: "e", destination: "news" });
      expect(url).toBe("https://axion-ia.com/r/k7m2pq9wxt?f=e&d=news");
      expect(url.slice("https://".length)).not.toContain("//");
    }
  });

  it("couvre les six combinaisons format × destination", () => {
    const attendues = new Set<string>();
    for (const format of CAMPAIGN_FORMATS) {
      for (const destination of CAMPAIGN_DESTINATIONS) {
        const url = campaignUrl({
          baseUrl: "https://axion-ia.com",
          code: CODE,
          format,
          destination,
        });
        expect(url).toBe(`https://axion-ia.com/r/${CODE}?f=${format}&d=${destination}`);
        attendues.add(url);
      }
    }
    // Six URL DISTINCTES : le suivi doit séparer print/ebook et news/appel/contact.
    expect(attendues.size).toBe(CAMPAIGN_FORMATS.length * CAMPAIGN_DESTINATIONS.length);
  });

  it("n'imprime jamais d'URL finale : seule l'indirection `/r/` sort de la fonction", () => {
    const url = campaignUrl({
      baseUrl: "https://axion-ia.com",
      code: CODE,
      format: "p",
      destination: "appel",
    });
    // Un QR imprimé ne se corrige pas : ni Amazon, ni `/fr/appel` ne doivent y figurer.
    expect(url).toContain("/r/");
    expect(url).not.toContain("amazon");
    expect(url).not.toContain("/fr/appel");
  });

  it("LÈVE sur un code invalide — un QR faux part à l'impression, il est irrévocable", () => {
    expect(() =>
      campaignUrl({
        baseUrl: "https://axion-ia.com",
        code: "K7M2PQ9WXT",
        format: "p",
        destination: "appel",
      }),
    ).toThrow();
    expect(() =>
      campaignUrl({
        baseUrl: "https://axion-ia.com",
        code: "k7m2pq9wx",
        format: "p",
        destination: "appel",
      }),
    ).toThrow();
    expect(() =>
      campaignUrl({
        baseUrl: "https://axion-ia.com",
        code: "k7m2pq9wxo",
        format: "p",
        destination: "appel",
      }),
    ).toThrow();
  });

  it("LÈVE sur un format invalide", () => {
    expect(() =>
      campaignUrl({
        baseUrl: "https://axion-ia.com",
        code: CODE,
        format: asFormat("print"),
        destination: "appel",
      }),
    ).toThrow();
    expect(() =>
      campaignUrl({
        baseUrl: "https://axion-ia.com",
        code: CODE,
        format: asFormat("P"),
        destination: "appel",
      }),
    ).toThrow();
  });

  it("LÈVE sur une destination invalide", () => {
    expect(() =>
      campaignUrl({
        baseUrl: "https://axion-ia.com",
        code: CODE,
        format: "p",
        destination: asDestination("newsletter"),
      }),
    ).toThrow();
    expect(() =>
      campaignUrl({
        baseUrl: "https://axion-ia.com",
        code: CODE,
        format: "p",
        destination: asDestination(""),
      }),
    ).toThrow();
  });
});

describe("asinSchema — identifiant Amazon, inconnu à la fabrication (D-014)", () => {
  it("accepte un ASIN de dix caractères alphanumériques majuscules", () => {
    expect(asinSchema.parse("B0ABCD1234")).toBe("B0ABCD1234");
    expect(asinSchema.safeParse("B0CZ9Y8X7W").success).toBe(true);
    expect(asinSchema.safeParse("0123456789").success).toBe(true);
  });

  it("refuse 9 et 11 caractères", () => {
    expect(asinSchema.safeParse("B0ABCD123").success).toBe(false);
    expect(asinSchema.safeParse("B0ABCD12345").success).toBe(false);
    expect(asinSchema.safeParse("").success).toBe(false);
  });

  it("refuse les minuscules — l'ASIN est recopié depuis KDP, casse comprise", () => {
    expect(asinSchema.safeParse("b0abcd1234").success).toBe(false);
    expect(asinSchema.safeParse("B0abcd1234").success).toBe(false);
  });

  it("refuse un tiret, un espace et un caractère de ponctuation", () => {
    expect(asinSchema.safeParse("B0-ABCD123").success).toBe(false);
    expect(asinSchema.safeParse("B0ABCD 234").success).toBe(false);
    expect(asinSchema.safeParse("B0ABCD123.").success).toBe(false);
  });
});

describe("isValidIsbn13 / printIsbnSchema — ISBN broché, clé de contrôle vérifiée", () => {
  /** Voir le calcul de la clé de contrôle en tête de fichier (`ISBN_BROCHE`). */
  const ISBN = ISBN_BROCHE;

  it("valide l'ISBN vérifié à la main, avec et sans tirets, avec espaces", () => {
    expect(isValidIsbn13(ISBN)).toBe(true);
    expect(isValidIsbn13("978-2-02-049372-7")).toBe(true);
    expect(isValidIsbn13("978 2 02 049372 7")).toBe(true);
  });

  it("NORMALISE la forme à tirets : les tirets disparaissent de la sortie du parse", () => {
    // Une seule forme en base : sinon deux lignes désignent le même livre sans le savoir.
    expect(printIsbnSchema.parse("978-2-02-049372-7")).toBe(ISBN);
    expect(printIsbnSchema.parse("978 2 02 049372 7")).toBe(ISBN);
    expect(printIsbnSchema.parse(ISBN)).toBe(ISBN);
  });

  it("REFUSE un ISBN dont un seul chiffre a changé (clé de contrôle fausse)", () => {
    // C'est tout l'intérêt de la clé : un ISBN mal recopié désigne un AUTRE livre.
    expect(isValidIsbn13("9782020493728")).toBe(false); // dernier chiffre
    expect(isValidIsbn13("9782020493717")).toBe(false); // avant-dernier chiffre
    expect(isValidIsbn13("9781020493727")).toBe(false); // quatrième chiffre
    expect(printIsbnSchema.safeParse("9782020493728").success).toBe(false);
    expect(printIsbnSchema.safeParse("978-2-02-049372-8").success).toBe(false);
  });

  it("refuse un ISBN-10 : la base ne stocke que de l'ISBN-13", () => {
    expect(isValidIsbn13("2020493721")).toBe(false);
    expect(printIsbnSchema.safeParse("2020493721").success).toBe(false);
    expect(printIsbnSchema.safeParse("2-02-049372-1").success).toBe(false);
  });

  it("refuse treize lettres, une chaîne vide et douze/quatorze chiffres", () => {
    expect(isValidIsbn13("abcdefghijklm")).toBe(false);
    expect(printIsbnSchema.safeParse("abcdefghijklm").success).toBe(false);
    expect(printIsbnSchema.safeParse("").success).toBe(false);
    expect(printIsbnSchema.safeParse("978202049372").success).toBe(false);
    expect(printIsbnSchema.safeParse("97820204937270").success).toBe(false);
  });

  it("refuse un ISBN mêlant chiffres et lettres, même de bonne longueur", () => {
    expect(isValidIsbn13("978202049372X")).toBe(false);
    expect(printIsbnSchema.safeParse("978202049372X").success).toBe(false);
  });
});

describe("amazonUrlSchema — URL de fiche produit (D-014)", () => {
  it("accepte une fiche `.fr` et une fiche `.com`", () => {
    expect(amazonUrlSchema.parse("https://www.amazon.fr/dp/B0ABCD1234")).toBe(
      "https://www.amazon.fr/dp/B0ABCD1234",
    );
    expect(amazonUrlSchema.safeParse("https://amazon.com/dp/X").success).toBe(true);
    expect(amazonUrlSchema.safeParse("https://www.amazon.co.uk/dp/B0ABCD1234").success).toBe(true);
  });

  it("REFUSE le HTTP non chiffré — une fiche produit se sert en HTTPS", () => {
    expect(amazonUrlSchema.safeParse("http://www.amazon.fr/dp/B0ABCD1234").success).toBe(false);
  });

  it("REFUSE un domaine qui ressemble sans en être un (`notamazon.fr`)", () => {
    expect(amazonUrlSchema.safeParse("https://notamazon.fr/dp/B0ABCD1234").success).toBe(false);
    expect(amazonUrlSchema.safeParse("https://monamazon.com/dp/X").success).toBe(false);
  });

  it("refuse ce qui n'est pas une URL du tout", () => {
    expect(amazonUrlSchema.safeParse("amazon.fr/dp/B0ABCD1234").success).toBe(false);
    expect(amazonUrlSchema.safeParse("B0ABCD1234").success).toBe(false);
    expect(amazonUrlSchema.safeParse("").success).toBe(false);
    expect(amazonUrlSchema.safeParse(42).success).toBe(false);
  });

  it("REFUSE un domaine contrefait qui se fait passer pour Amazon", () => {
    // Régression. L'ancien contrôle était `/(^|\.)amazon\.[a-z.]{2,}$/i` : la classe
    // `[a-z.]` CONTIENT le point, donc « amazon. » suivi de n'importe quelle suite de
    // lettres et de points satisfaisait l'ancre `$`. Cette URL devient le BOUTON D'ACHAT
    // de la page produit (docs/15 §2 bis) : une adresse contrefaite y enverrait les
    // lecteurs du livre. La liste des domaines est désormais CLOSE (`AMAZON_HOSTS`).
    for (const contrefait of [
      "https://amazon.evil.com/dp/B0ABCD1234",
      "https://www.amazon.fr.evil.com/dp/X",
      "https://AMAZON.FR.evil.com/dp/X",
      "https://amazon.fr.attaquant.tk/x",
      "https://notamazon.fr/dp/X",
      "https://amazon.fr.co/dp/X",
    ]) {
      expect(amazonUrlSchema.safeParse(contrefait).success, `${contrefait} accepté`).toBe(false);
    }
  });

  it("accepte les vrais domaines Amazon, avec ou sans `www.`", () => {
    for (const legitime of [
      "https://www.amazon.fr/dp/B0ABCD1234",
      "https://amazon.com/dp/B0ABCD1234",
      "https://www.amazon.co.uk/dp/B0ABCD1234",
      "https://amazon.de/dp/B0ABCD1234",
      "https://www.amazon.com.br/dp/B0ABCD1234",
    ]) {
      expect(amazonUrlSchema.safeParse(legitime).success, `${legitime} refusé`).toBe(true);
    }
    // HTTP reste refusé : la fiche produit est servie en HTTPS.
    expect(amazonUrlSchema.safeParse("http://www.amazon.fr/dp/X").success).toBe(false);
  });
});

describe("publicationFeedbackSchema — retour de publication (docs/15 §2 bis, D-014)", () => {
  it("accepte un objet VIDE : à la fabrication, aucun de ces champs n'est connu", () => {
    // C'est tout l'enjeu de D-014 : « l'ASIN n'existe pas à la fabrication », Amazon
    // l'attribue à la publication. Un schéma qui exigerait l'ASIN rendrait l'édition
    // impossible à enregistrer avant sa mise en ligne.
    const vide = publicationFeedbackSchema.parse({});
    expect(vide).toEqual({});
    expect(vide.asin).toBeUndefined();
    expect(vide.amazonUrl).toBeUndefined();
    expect(vide.printIsbn).toBeUndefined();
    expect(vide.webPublishedAt).toBeUndefined();
  });

  it("accepte un retour complet et normalise l'ISBN au passage", () => {
    const retour = publicationFeedbackSchema.parse({
      asin: "B0ABCD1234",
      amazonUrl: "https://www.amazon.fr/dp/B0ABCD1234",
      printIsbn: "978-2-02-049372-7",
      webPublishedAt: "2026-08-03T09:30:00.000Z",
    });
    expect(retour.asin).toBe("B0ABCD1234");
    expect(retour.printIsbn).toBe("9782020493727");
    expect(retour.webPublishedAt).toBeInstanceOf(Date);
  });

  it("accepte les retours PARTIELS, dans l'ordre où ils arrivent réellement", () => {
    // L'ASIN arrive à la mise en ligne ebook, l'ISBN broché seulement si le papier sort.
    expect(publicationFeedbackSchema.safeParse({ asin: "B0ABCD1234" }).success).toBe(true);
    expect(
      publicationFeedbackSchema.safeParse({
        asin: "B0ABCD1234",
        amazonUrl: "https://www.amazon.fr/dp/B0ABCD1234",
      }).success,
    ).toBe(true);
    expect(publicationFeedbackSchema.safeParse({ printIsbn: ISBN_BROCHE }).success).toBe(true);
  });

  it("convertit `webPublishedAt` d'une chaîne ISO ou d'une date seule vers un `Date`", () => {
    const retour = publicationFeedbackSchema.parse({ webPublishedAt: "2026-08-03T09:30:00.000Z" });
    expect(retour.webPublishedAt).toBeInstanceOf(Date);
    expect(retour.webPublishedAt?.toISOString()).toBe("2026-08-03T09:30:00.000Z");
    // Une date seule est acceptée elle aussi — la coche de l'écran « Publication ».
    expect(
      publicationFeedbackSchema.parse({ webPublishedAt: "2026-08-03" }).webPublishedAt,
    ).toEqual(new Date("2026-08-03"));
  });

  it("NE LÈVE JAMAIS sur `webPublishedAt`, quelle que soit l'entrée (contrat de frontière)", () => {
    // Régression : `z.coerce.date()` appelait `Number(value)` et laissait remonter une
    // `TypeError` non capturée sur BigInt, Symbol et objet sans prototype, et une
    // `RangeError` sur un tableau très imbriqué. `safeParse` cessait alors d'être sûr.
    // Les étiquettes sont écrites à la main : `String(Object.create(null))` lève lui-même
    // (« Cannot convert object to primitive value »), et un message de test qui plante
    // masquerait le résultat qu'il est censé décrire.
    const cas: { label: string; valeur: unknown }[] = [
      { label: "BigInt", valeur: 10n },
      { label: "Symbol", valeur: Symbol("x") },
      { label: "objet sans prototype", valeur: Object.create(null) as unknown },
      { label: "tableau de 100 000 entrées", valeur: Array.from({ length: 100_000 }, () => 0) },
      { label: "fonction", valeur: () => undefined },
      { label: "Map", valeur: new Map() },
    ];

    for (const { label, valeur } of cas) {
      let resultat: { success: boolean } | undefined;
      expect(() => {
        resultat = publicationFeedbackSchema.safeParse({ webPublishedAt: valeur });
      }, `safeParse a levé sur ${label}`).not.toThrow();
      expect(resultat?.success, `${label} accepté comme date`).toBe(false);
    }
  });

  it("REFUSE les valeurs que la coercition transformait silencieusement en dates", () => {
    // `z.coerce.date()` rendait `null`, `false` et `0` → 1970-01-01, `true` → +1 ms,
    // `[2020]` → 1er janvier 2020. Un formulaire envoyant `null` pour « pas encore
    // publié » enregistrait donc une publication en 1970, et c'est ce champ qui
    // conditionne l'affichage du paquet web (docs/15 §2 bis).
    for (const valeur of [null, false, true, 0, 1, [2020], 8_640_000_000_000_000]) {
      expect(
        publicationFeedbackSchema.safeParse({ webPublishedAt: valeur }).success,
        `${JSON.stringify(valeur)} accepté comme date`,
      ).toBe(false);
    }
  });

  it("refuse une date impossible à interpréter", () => {
    expect(publicationFeedbackSchema.safeParse({ webPublishedAt: "hier" }).success).toBe(false);
    expect(publicationFeedbackSchema.safeParse({ webPublishedAt: {} }).success).toBe(false);
  });

  it("propage les refus de chaque champ : ASIN, URL et ISBN invalides", () => {
    expect(publicationFeedbackSchema.safeParse({ asin: "b0abcd1234" }).success).toBe(false);
    expect(
      publicationFeedbackSchema.safeParse({ amazonUrl: "http://www.amazon.fr/dp/X" }).success,
    ).toBe(false);
    expect(publicationFeedbackSchema.safeParse({ printIsbn: "9782020493728" }).success).toBe(false);
  });

  it("est `.strict()` : une clé inconnue est rejetée", () => {
    expect(publicationFeedbackSchema.safeParse({ kdpId: "123" }).success).toBe(false);
    expect(publicationFeedbackSchema.safeParse({ asin: "B0ABCD1234", prix: 19.9 }).success).toBe(
      false,
    );
  });

  it("REFUSE `campaignCode` : le code naît avec l'édition, il n'est jamais ressaisi", () => {
    // docs/15 §2 bis : « les `campaignCode` ne sont jamais réutilisés ni retirés » — des
    // exemplaires papier circulent avec le leur. Le remettre dans l'écran de saisie
    // ouvrirait la porte à sa mutation, donc à des QR imprimés devenus muets.
    expect(
      publicationFeedbackSchema.safeParse({ asin: "B0ABCD1234", campaignCode: "k7m2pq9wxt" })
        .success,
    ).toBe(false);
  });
});

describe("isWebPackageComplete — le paquet web sans ASIN est incomplet (docs/15 §2 bis)", () => {
  it("est FAUX sans ASIN : le bouton d'achat n'a alors aucune destination", () => {
    expect(isWebPackageComplete({})).toBe(false);
    expect(isWebPackageComplete({ asin: undefined })).toBe(false);
  });

  it("est FAUX sur un ASIN vide — une chaîne vide n'est pas un identifiant", () => {
    expect(isWebPackageComplete({ asin: "" })).toBe(false);
  });

  it("est VRAI dès que l'ASIN est présent", () => {
    expect(isWebPackageComplete({ asin: "B0ABCD1234" })).toBe(true);
    expect(isWebPackageComplete(publicationFeedbackSchema.parse({ asin: "B0ABCD1234" }))).toBe(
      true,
    );
  });
});

describe("ficheClarteSchema — fiche de chapitre `clarte` (4a.4-A)", () => {
  function ficheValide(): Record<string, unknown> {
    return {
      principe: "Un budget est une décision prise à l'avance.",
      questionLecteur: "Pourquoi mon argent disparaît-il avant la fin du mois ?",
      reponse: "Parce qu'aucune décision n'a été prise avant de dépenser.",
      reprend: "Le chapitre précédent montrait où part l'argent.",
      prepare: "Le suivant apprend à fixer trois enveloppes.",
      histoiresReservees: ["histoire-1"],
      motsExpliques: [
        { mot: "enveloppe", explication: "une somme mise de côté", exempleLocal: true },
      ],
    };
  }
  const brief = (clarte?: unknown): Record<string, unknown> => ({
    objective: "o",
    promise: "p",
    targetWords: 2000,
    ...(clarte === undefined ? {} : { clarte }),
  });

  it("accepte une fiche complète, avec les clés facultatives", () => {
    const fiche = {
      ...ficheValide(),
      personnagesDebut: ["Nadia"],
      personnagesFin: ["Nadia", "Karim"],
      ideeRecue: "Il faut gagner plus pour épargner.",
      limite: "Ne vaut pas en cas de dette lourde.",
      geste: "Écris trois enveloppes sur une feuille.",
    };
    expect(chapterBriefSchema.safeParse(brief(fiche)).success).toBe(true);
  });

  it("reste facultative : un brief sans `clarte` est valide", () => {
    expect(chapterBriefSchema.safeParse(brief()).success).toBe(true);
  });

  it("refuse une clé inconnue et une phrase vide", () => {
    expect(chapterBriefSchema.safeParse(brief({ ...ficheValide(), autre: 1 })).success).toBe(false);
    expect(chapterBriefSchema.safeParse(brief({ ...ficheValide(), principe: "" })).success).toBe(
      false,
    );
  });

  it("exige exempleLocal sur chaque mot expliqué", () => {
    const sans = { ...ficheValide(), motsExpliques: [{ mot: "a", explication: "b" }] };
    expect(chapterBriefSchema.safeParse(brief(sans)).success).toBe(false);
  });
});
