import { describe, expect, expectTypeOf, it } from "vitest";
import { narrationMechanicsSchema, sampleTextsSchema, styleGuideSchema } from "./persona";
import type { NarrationMechanics, SampleTexts, StyleGuide } from "./persona";

/**
 * Tests unitaires des miroirs zod des champs `Json` de docs/04 (`AuthorPersona.styleGuide`,
 * `AuthorPersona.sampleTexts`, `NarrationProfile.mechanics`) — fixtures VALIDES ET
 * INVALIDES exigées par docs/16 §1.
 *
 * Enjeu : ces champs sont stockés en `Json` par Prisma, donc la base n'oppose AUCUN
 * garde-fou. Le schéma zod est le seul rempart entre une faute de frappe et un persona
 * silencieusement amputé de son ton ou de ses interdits.
 */

/** Persona maison réaliste : l'essayiste « dirigeants » du catalogue Axion-IA. */
const styleGuideValide = {
  tone: "chaleureux mais direct, jamais professoral",
  sentence: { averageWords: 14, maxWords: 28 },
  person: "vous",
  signatures: [
    "ouvrir le chapitre par une scène de terrain avant toute idée",
    "reformuler l'idée clé en une phrase de moins de dix mots",
  ],
  forbidden: [
    "il est important de noter que",
    "dans un monde en constante évolution",
    "plonger dans / explorer ensemble",
    "tout chiffre sans source datée",
  ],
  examples: [
    "Vous avez déjà signé ce devis. La question n'est plus le prix, c'est le délai.",
    "Une IA qui se trompe vite vous coûte moins cher qu'un comité qui hésite six mois.",
  ],
  analogyDomains: ["cuisine de restaurant", "navigation à voile", "chantier de bâtiment"],
};

describe("styleGuideSchema — `AuthorPersona.styleGuide` (docs/04)", () => {
  it("accepte un guide de style complet et réaliste", () => {
    const result = styleGuideSchema.safeParse(styleGuideValide);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.tone).toBe("chaleureux mais direct, jamais professoral");
    expect(result.data.sentence).toEqual({ averageWords: 14, maxWords: 28 });
    expect(result.data.forbidden).toHaveLength(4);
  });

  it("complète un objet minimal avec TOUS les défauts (docs/03 §4 : jamais de champ manquant en aval)", () => {
    // Le formulaire guidé (docs/10 §2) n'exige que le ton : le reste doit sortir
    // du schéma déjà peuplé, sinon le compilateur de prompts lirait `undefined`.
    const parsed: StyleGuide = styleGuideSchema.parse({ tone: "sobre et factuel" });
    expect(parsed).toEqual({
      tone: "sobre et factuel",
      // Le standard « enfant de 10 ans » (annexe 99 D.3) est le défaut, pas une option.
      sentence: { averageWords: 12, maxWords: 25 },
      person: "vous",
      signatures: [],
      forbidden: [],
      examples: [],
      analogyDomains: [],
    });
  });

  it("expose un type `StyleGuide` dont les champs à défaut ne sont PAS optionnels", () => {
    // `z.output` doit contenir les défauts : le code aval ne doit jamais avoir à
    // écrire `styleGuide.forbidden ?? []`.
    const parsed = styleGuideSchema.parse(styleGuideValide);
    expectTypeOf(parsed).toEqualTypeOf<StyleGuide>();
    expectTypeOf(parsed.forbidden).toEqualTypeOf<string[]>();
    expectTypeOf(parsed.sentence).toEqualTypeOf<{ averageWords: number; maxWords: number }>();
    expectTypeOf(parsed.person).toEqualTypeOf<"je" | "nous" | "tu" | "vous" | "il-elle">();
    expect(parsed.forbidden).toBeInstanceOf(Array);
  });

  it("rejette une clé inconnue à la racine (garde-fou anti-typo du champ Json)", () => {
    // `.strict()` : `tonalite` au lieu de `tone` doit exploser ici, pas produire un
    // persona sans ton en base.
    const result = styleGuideSchema.safeParse({ ...styleGuideValide, tonalite: "ironique" });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.code).toBe("unrecognized_keys");
  });

  it("rejette un ton absent, vide ou trop court", () => {
    const { tone: _tone, ...sansTon } = styleGuideValide;
    expect(styleGuideSchema.safeParse(sansTon).success).toBe(false);
    expect(styleGuideSchema.safeParse({ ...styleGuideValide, tone: "" }).success).toBe(false);
    // `.min(3)` : « ok » n'est pas un ton actionnable.
    expect(styleGuideSchema.safeParse({ ...styleGuideValide, tone: "ok" }).success).toBe(false);
  });

  it("rejette un ton qui n'est pas une chaîne (nombre, null, tableau)", () => {
    expect(styleGuideSchema.safeParse({ ...styleGuideValide, tone: 3 }).success).toBe(false);
    expect(styleGuideSchema.safeParse({ ...styleGuideValide, tone: null }).success).toBe(false);
    expect(styleGuideSchema.safeParse({ ...styleGuideValide, tone: ["a", "b"] }).success).toBe(
      false,
    );
  });

  it("rejette une personne grammaticale hors énumération", () => {
    expect(styleGuideSchema.safeParse({ ...styleGuideValide, person: "on" }).success).toBe(false);
    expect(styleGuideSchema.safeParse({ ...styleGuideValide, person: "Vous" }).success).toBe(false);
  });

  it("borne la longueur de phrase de part et d'autre des seuils (docs/16 §1)", () => {
    const avec = (sentence: unknown) => styleGuideSchema.safeParse({ tone: "sobre", sentence });
    expect(avec({ averageWords: 6, maxWords: 10 }).success).toBe(true);
    expect(avec({ averageWords: 30, maxWords: 60 }).success).toBe(true);
    expect(avec({ averageWords: 5 }).success).toBe(false);
    expect(avec({ averageWords: 31 }).success).toBe(false);
    expect(avec({ maxWords: 9 }).success).toBe(false);
    expect(avec({ maxWords: 61 }).success).toBe(false);
    // `.int()` : un nombre de mots moyen fractionnaire n'a pas de sens ici.
    expect(avec({ averageWords: 12.5 }).success).toBe(false);
    expect(avec({ averageWords: "14" }).success).toBe(false);
  });

  it("rejette un tableau là où un objet est attendu, et une chaîne là où un tableau est attendu", () => {
    // Un champ Json relu depuis la base peut être n'importe quoi : la racine aussi se prouve.
    expect(styleGuideSchema.safeParse([]).success).toBe(false);
    expect(styleGuideSchema.safeParse("chaleureux").success).toBe(false);
    expect(styleGuideSchema.safeParse(null).success).toBe(false);
    expect(
      styleGuideSchema.safeParse({ ...styleGuideValide, forbidden: "aucun tic IA" }).success,
    ).toBe(false);
    expect(styleGuideSchema.safeParse({ ...styleGuideValide, sentence: [14, 28] }).success).toBe(
      false,
    );
  });

  it("rejette une entrée VIDE dans les listes (`.min(1)`) — un interdit vide n'interdit rien", () => {
    expect(styleGuideSchema.safeParse({ ...styleGuideValide, forbidden: [""] }).success).toBe(
      false,
    );
    expect(
      styleGuideSchema.safeParse({ ...styleGuideValide, signatures: ["une image", ""] }).success,
    ).toBe(false);
    expect(styleGuideSchema.safeParse({ ...styleGuideValide, examples: [null] }).success).toBe(
      false,
    );
    expect(
      styleGuideSchema.safeParse({ ...styleGuideValide, analogyDomains: [{ nom: "cuisine" }] })
        .success,
    ).toBe(false);
  });

  it("rejette une typo DANS `sentence` — la consigne de longueur ne se perd pas en silence", () => {
    // Défaut trouvé par l'escouade de test et corrigé dans la foulée (lot 1) : `sentence`
    // était un `z.object({...})` SANS `.strict()`, contrairement à la racine et à tous les
    // sous-objets de `config.ts`. `averageWord` (sans « s ») était donc silencieusement
    // supprimé et la valeur saisie par l'utilisateur remplacée par le défaut 12, sans le
    // moindre message — la consigne de longueur de phrase disparaissait sans trace.
    const result = styleGuideSchema.safeParse({ tone: "sobre", sentence: { averageWord: 22 } });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.code).toBe("unrecognized_keys");

    // La graphie correcte, elle, est bien conservée : la correction n'a rien cassé.
    const bon = styleGuideSchema.parse({ tone: "sobre", sentence: { averageWords: 22 } });
    expect(bon.sentence.averageWords).toBe(22);
  });
});

/** Extraits d'étalonnage ÉCRITS pour le persona — jamais l'extrait d'un auteur réel (N.7). */
const extraitFr = {
  label: "ouverture de chapitre — scène de terrain",
  locale: "fr",
  text:
    "Le comité de direction dure depuis deux heures. Personne n'a encore ouvert " +
    "le fichier. C'est là que tout se joue.",
  original: true,
};
const extraitEn = {
  label: "transition pédagogique — analogie cuisine",
  locale: "en",
  text: "A kitchen without a prep list is not creative. It is simply late.",
  original: true,
};
const sampleTextsValides = { samples: [extraitFr, extraitEn] };

describe("sampleTextsSchema — `AuthorPersona.sampleTexts` (docs/04, N.7)", () => {
  it("accepte deux extraits réalistes, un par langue du produit (docs/12)", () => {
    const result = sampleTextsSchema.safeParse(sampleTextsValides);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.samples).toHaveLength(2);
    expect(result.data.samples.map((sample) => sample.locale)).toEqual(["fr", "en"]);
  });

  it("part d'une liste vide et applique la langue par défaut `fr`", () => {
    const vide: SampleTexts = sampleTextsSchema.parse({});
    expect(vide).toEqual({ samples: [] });
    const sansLangue = sampleTextsSchema.parse({
      samples: [
        { label: "ton de base", text: "Une phrase courte. Puis une autre.", original: true },
      ],
    });
    expect(sansLangue.samples[0]?.locale).toBe("fr");
    expectTypeOf(vide.samples).toEqualTypeOf<SampleTexts["samples"]>();
  });

  it("rejette une clé inconnue, à la racine comme DANS un extrait", () => {
    expect(sampleTextsSchema.safeParse({ ...sampleTextsValides, extraits: [] }).success).toBe(
      false,
    );
    // Cas réel : on croit noter la source de l'extrait, on crée en fait un champ fantôme.
    const result = sampleTextsSchema.safeParse({
      samples: [{ ...extraitFr, source: "blog de l'auteur" }],
    });
    expect(result.success).toBe(false);
  });

  it("EXIGE la confirmation d'originalité `original: true` (N.7)", () => {
    // `z.literal(true)` : ni `false`, ni absent, ni « true » en chaîne. C'est la garantie
    // juridique que l'extrait n'est pas la citation d'un auteur réel.
    const { original: _original, ...sansConfirmation } = extraitFr;
    expect(sampleTextsSchema.safeParse({ samples: [sansConfirmation] }).success).toBe(false);
    expect(
      sampleTextsSchema.safeParse({ samples: [{ ...extraitFr, original: false }] }).success,
    ).toBe(false);
    expect(
      sampleTextsSchema.safeParse({ samples: [{ ...extraitFr, original: "true" }] }).success,
    ).toBe(false);
  });

  it("rejette un libellé ou un texte vide, et un texte qui n'est pas une chaîne", () => {
    expect(sampleTextsSchema.safeParse({ samples: [{ ...extraitFr, label: "" }] }).success).toBe(
      false,
    );
    expect(sampleTextsSchema.safeParse({ samples: [{ ...extraitFr, text: "" }] }).success).toBe(
      false,
    );
    expect(sampleTextsSchema.safeParse({ samples: [{ ...extraitFr, text: 42 }] }).success).toBe(
      false,
    );
  });

  it("rejette une langue hors LOCALES (la langue est une dimension fermée, docs/04 §2)", () => {
    expect(sampleTextsSchema.safeParse({ samples: [{ ...extraitFr, locale: "de" }] }).success).toBe(
      false,
    );
    expect(sampleTextsSchema.safeParse({ samples: [{ ...extraitEn, locale: "FR" }] }).success).toBe(
      false,
    );
  });

  it("rejette `samples` mal typé : objet au lieu de tableau, chaîne au lieu d'objet", () => {
    expect(sampleTextsSchema.safeParse({ samples: extraitFr }).success).toBe(false);
    expect(sampleTextsSchema.safeParse({ samples: ["un extrait libre"] }).success).toBe(false);
    expect(sampleTextsSchema.safeParse(sampleTextsValides.samples).success).toBe(false);
    expect(sampleTextsSchema.safeParse(null).success).toBe(false);
  });
});

/** Profil « inspiré de » : mécaniques DÉCRITES, aucun extrait reproduit (N.7, docs/10 §3). */
const narrationValide = {
  structure:
    "fable à deux mentors : un praticien pressé, une chercheuse patiente, " +
    "qui se contredisent puis convergent",
  rhythm:
    "alternance scène courte / analyse longue, une respiration d'une page tous les trois blocs",
  readerRelation: "adresse directe au lecteur, complicité sans familiarité, jamais de leçon",
  devices: [
    "question rhétorique en fin de section, résolue au début de la suivante",
    "chiffre unique répété comme refrain du chapitre",
  ],
  avoids: ["citation d'autorité non sourcée", "cliffhanger artificiel entre chapitres"],
  analysisSources: [
    "analyses universitaires publiques sur la structure du récit d'idées",
    "critiques de presse consultées en ligne",
  ],
};

describe("narrationMechanicsSchema — `NarrationProfile.mechanics` (docs/04)", () => {
  it("accepte une description analytique complète (aucun extrait reproduit)", () => {
    const result = narrationMechanicsSchema.safeParse(narrationValide);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.devices).toHaveLength(2);
    expect(result.data.analysisSources).toHaveLength(2);
  });

  it("complète un profil minimal avec des listes vides plutôt qu'`undefined`", () => {
    const parsed: NarrationMechanics = narrationMechanicsSchema.parse({
      structure: "récit en spirale : le même cas revu à trois niveaux de détail",
      rhythm: "montée régulière, pas de rupture",
      readerRelation: "vouvoiement, ton de pair à pair",
    });
    expect(parsed.devices).toEqual([]);
    expect(parsed.avoids).toEqual([]);
    expect(parsed.analysisSources).toEqual([]);
    expectTypeOf(parsed.analysisSources).toEqualTypeOf<string[]>();
  });

  it("rejette une clé inconnue — ici le mot du doc (`tics`) qui n'est pas le nom du champ", () => {
    // docs/04 parle de « tics » ; le champ s'appelle `devices`. Sans `.strict()`, la
    // description des procédés serait perdue en silence.
    const result = narrationMechanicsSchema.safeParse({ ...narrationValide, tics: ["refrain"] });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0]?.code).toBe("unrecognized_keys");
  });

  it("rejette l'absence d'un des trois champs requis", () => {
    const { structure: _s, ...sansStructure } = narrationValide;
    const { rhythm: _r, ...sansRythme } = narrationValide;
    const { readerRelation: _rr, ...sansRelation } = narrationValide;
    expect(narrationMechanicsSchema.safeParse(sansStructure).success).toBe(false);
    expect(narrationMechanicsSchema.safeParse(sansRythme).success).toBe(false);
    expect(narrationMechanicsSchema.safeParse(sansRelation).success).toBe(false);
    expect(narrationMechanicsSchema.safeParse({}).success).toBe(false);
  });

  it("rejette une description vide ou trop courte (`.min(3)`)", () => {
    expect(narrationMechanicsSchema.safeParse({ ...narrationValide, structure: "" }).success).toBe(
      false,
    );
    expect(narrationMechanicsSchema.safeParse({ ...narrationValide, rhythm: "ok" }).success).toBe(
      false,
    );
    expect(
      narrationMechanicsSchema.safeParse({ ...narrationValide, readerRelation: "  " }).success,
    ).toBe(false);
  });

  it("rejette un mauvais type : nombre au lieu de chaîne, chaîne au lieu de tableau", () => {
    expect(narrationMechanicsSchema.safeParse({ ...narrationValide, rhythm: 120 }).success).toBe(
      false,
    );
    expect(
      narrationMechanicsSchema.safeParse({ ...narrationValide, devices: "refrain chiffré" })
        .success,
    ).toBe(false);
    expect(
      narrationMechanicsSchema.safeParse({ ...narrationValide, avoids: [["cliffhanger"]] }).success,
    ).toBe(false);
    expect(narrationMechanicsSchema.safeParse([narrationValide]).success).toBe(false);
  });

  it("rejette une source d'analyse vide — une source vide ne prouve rien (docs/10 §3)", () => {
    expect(
      narrationMechanicsSchema.safeParse({ ...narrationValide, analysisSources: [""] }).success,
    ).toBe(false);
    expect(
      narrationMechanicsSchema.safeParse({ ...narrationValide, devices: ["valide", ""] }).success,
    ).toBe(false);
  });
});

describe("narrationMechanicsSchema : recette (4a.3-A)", () => {
  const base = { structure: "abc", rhythm: "abc", readerRelation: "abc" };
  const recette = {
    ouverture: "Une scène courte qui pose la question.",
    moteur: "Un contraste entre deux choix.",
    histoiresParChapitre: { min: 1, max: 2 },
    placeDuPrincipe: "Nommé dans les premières lignes.",
    fin: "Une action à faire dès aujourd'hui.",
  };

  it("reste facultative : un ancien profil sans recette passe", () => {
    expect(narrationMechanicsSchema.parse(base).recette).toBeUndefined();
  });

  it("accepte une recette complète", () => {
    expect(narrationMechanicsSchema.parse({ ...base, recette }).recette).toEqual(recette);
  });

  it("refuse une recette incomplète, une clé inconnue ou min > max", () => {
    expect(
      narrationMechanicsSchema.safeParse({ ...base, recette: { ouverture: "x" } }).success,
    ).toBe(false);
    expect(
      narrationMechanicsSchema.safeParse({ ...base, recette: { ...recette, extra: 1 } }).success,
    ).toBe(false);
    expect(
      narrationMechanicsSchema.safeParse({
        ...base,
        recette: { ...recette, histoiresParChapitre: { min: 3, max: 1 } },
      }).success,
    ).toBe(false);
  });
});
