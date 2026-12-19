import { afterAll, describe, expect, it } from "vitest";
import { LIMITES_MODELE, schemaModeleSchema } from "@bookforge/shared";
import { fermerControle } from "@bookforge/visuals";
import {
  consigneDuSchema,
  contexteDuJugeSchema,
  rendreSchema,
  schemaVisuelSchema,
  sortieSchemaSchema,
} from "./schemas.js";

const t = (id: string, texte: string) => ({ id, texte });
const tete = (titre = "Préparer un rendez-vous") => ({
  titre: t("titre", titre),
  message: t("message", "Une seule idée à retenir."),
  altText: t("alt", "Description de la figure."),
  legende: t("legende", "Figure 1."),
});

const brut = {
  comparaison: {
    modele: "comparaison",
    ...tete(),
    colonnes: [t("c1", "Seul"), t("c2", "Avec l'IA")],
    lignes: [
      { cellules: [t("a0", "Page blanche"), t("b0", "Premier essai")] },
      { cellules: [t("a1", "Tes mots"), t("b1", "Des formules")] },
    ],
  },
  etapes: {
    modele: "etapes",
    ...tete(),
    etapes: [
      { titre: t("e0", "Écris ton but"), detail: t("d0", "En une phrase.") },
      { titre: t("e1", "Pense à l'autre"), detail: t("d1", "Ses craintes.") },
      { titre: t("e2", "Prépare"), detail: t("d2", "Trois questions.") },
    ],
  },
  arbre: {
    modele: "arbre",
    ...tete(),
    libelleOui: t("oui", "Oui"),
    libelleNon: t("non", "Non"),
    reponseQuiContinue: "non",
    questions: [{ question: t("q0", "Erreur grave ?"), issue: t("i0", "Garde la main.") }],
    issueFinale: t("fin", "Confie-la"),
  },
  liste: {
    modele: "liste",
    ...tete(),
    cases: [
      t("k0", "Les dates sont justes."),
      t("k1", "Les chiffres ont une source."),
      t("k2", "Rien de privé."),
    ],
  },
};
const modeles = {
  comparaison: schemaModeleSchema.parse(brut.comparaison),
  etapes: schemaModeleSchema.parse(brut.etapes),
  arbre: schemaModeleSchema.parse(brut.arbre),
  liste: schemaModeleSchema.parse(brut.liste),
};

const NOMS_INSPIRATION = [
  "Père riche père pauvre",
  "L'autoroute du millionnaire",
  "Comment se faire des amis",
  "Le Second",
  "Kiyosaki",
  "Carnegie",
  "DeMarco",
];

const FORMAT = { largeurMm: 110, hauteurMaxMm: 110, mode: "imprime" } as const;

afterAll(async () => {
  await fermerControle();
});

describe("schemaVisuelSchema", () => {
  it("accepte figKey + schéma de 6.2-A", () => {
    expect(
      schemaVisuelSchema.safeParse({ figKey: "schema-etapes", schema: modeles.etapes }).success,
    ).toBe(true);
  });
  it("refuse une figKey invalide, un schéma sans figKey, une clé en trop", () => {
    expect(
      schemaVisuelSchema.safeParse({ figKey: "Pas Valide", schema: modeles.etapes }).success,
    ).toBe(false);
    expect(schemaVisuelSchema.safeParse(modeles.etapes).success).toBe(false);
    expect(
      schemaVisuelSchema.safeParse({ figKey: "a", schema: modeles.etapes, en: "trop" }).success,
    ).toBe(false);
  });
});

describe("sortieSchemaSchema (schéma ou refus)", () => {
  it("accepte un schéma", () => {
    expect(
      sortieSchemaSchema.safeParse({ figKey: "schema-etapes", schema: modeles.etapes }).success,
    ).toBe(true);
  });
  it("accepte un refus avec une raison courte", () => {
    const r = sortieSchemaSchema.safeParse({
      figKey: "schema-etapes",
      refus: "Le passage est un récit : un schéma n'aiderait pas.",
    });
    expect(r.success).toBe(true);
  });
  it("rejette une sortie ni schéma ni refus", () => {
    expect(sortieSchemaSchema.safeParse({ figKey: "schema-etapes" }).success).toBe(false);
    expect(sortieSchemaSchema.safeParse({}).success).toBe(false);
  });
  it("rejette un refus vide, trop long, sans clé valide, ou mêlé à un schéma", () => {
    expect(sortieSchemaSchema.safeParse({ figKey: "a", refus: "  " }).success).toBe(false);
    expect(sortieSchemaSchema.safeParse({ figKey: "a", refus: "x".repeat(201) }).success).toBe(
      false,
    );
    expect(sortieSchemaSchema.safeParse({ figKey: "Pas Valide", refus: "non" }).success).toBe(
      false,
    );
    expect(
      sortieSchemaSchema.safeParse({ figKey: "a", refus: "non", schema: modeles.etapes }).success,
    ).toBe(false);
  });
});

describe("consigneDuSchema", () => {
  const base = {
    figKey: "schema-etapes",
    message: "Trois étapes suffisent pour préparer un rendez-vous.",
    passage: "Pour préparer un rendez-vous, écris ton but, pense à l'autre, prépare tes questions.",
    motsDuPassage: ["rendez-vous", "but", "questions"],
  };
  const consigne = consigneDuSchema(base);

  it("nomme les quatre modèles et l'arbre de choix", () => {
    for (const m of ["comparaison", "etapes", "arbre", "liste"]) expect(consigne).toContain(m);
    expect(consigne).toMatch(/arbre de choix|choisis/i);
  });
  it("porte le message unique, les mots et la clé", () => {
    expect(consigne).toContain(base.message);
    expect(consigne).toContain("rendez-vous");
    expect(consigne).toContain("schema-etapes");
  });
  it("autorise le refus et dit exactement quelle sortie le porte", () => {
    expect(consigne).toMatch(/refuse/i);
    expect(consigne).toContain('{"figKey":"schema-etapes","refus":');
  });
  it("donne chaque limite avec son nom", () => {
    const L = LIMITES_MODELE;
    const attendu: Array<[string, number]> = [
      ["titre", L.titre],
      ["message", L.message],
      ["texte alternatif", L.altText],
      ["légende", L.legende],
      ["en-tête de colonne", L.enTeteColonne],
      ["cellule", L.cellule],
      ["titre d'étape", L.etapeTitre],
      ["détail d'étape", L.etapeDetail],
      ["question", L.question],
      ["issue", L.issue],
      ["réponse", L.libelleReponse],
      ["case", L.caseAcocher],
    ];
    for (const [nom, valeur] of attendu) {
      expect(consigne, nom).toContain(`${nom} ${valeur}`);
    }
  });
  it("dit que les identifiants générés partagent l'espace des identifiants", () => {
    expect(consigne).toContain("num-<id>");
    expect(consigne).toMatch(/<id de oui>-<n>/);
    expect(consigne).toMatch(/même espace/);
  });
  it("est déterministe", () => {
    expect(consigneDuSchema(base)).toBe(consigne);
  });
  it("ne cite aucun nom d'inspiration (consigne et contexte du juge)", () => {
    const tout = [
      consigne,
      consigneDuSchema({ ...base, aRaccourcir: "Raccourcis." }),
      contexteDuJugeSchema({
        passage: "P.",
        schema: { figKey: "a", schema: modeles.liste },
        autres: [],
      }),
    ]
      .join("\n")
      .toLowerCase();
    for (const nom of NOMS_INSPIRATION) expect(tout, nom).not.toContain(nom.toLowerCase());
  });
  it("ajoute la consigne de raccourcir quand elle est demandée", () => {
    expect(consigneDuSchema({ ...base, aRaccourcir: "Le texte « e0 » ne tient pas." })).toContain(
      "Le texte « e0 » ne tient pas.",
    );
  });
  it("refuse un message vide", () => {
    expect(() => consigneDuSchema({ ...base, message: " " })).toThrow();
  });
});

describe("rendreSchema", () => {
  for (const [nom, donnees] of Object.entries(modeles)) {
    it(`rend le modèle ${nom}`, async () => {
      const r = await rendreSchema(donnees, FORMAT);
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.svg).toContain("<svg");
        expect(r.controle.ok).toBe(true);
      }
    }, 60_000);
  }

  it("texte trop long : consigne de raccourcir, aucun SVG", async () => {
    const long = {
      ...modeles.etapes,
      etapes: [
        { titre: t("e0", "Mot".repeat(16)), detail: t("d0", "x") },
        brut.etapes.etapes[1],
        brut.etapes.etapes[2],
      ],
    };
    const r = await rendreSchema(long, { ...FORMAT, largeurMm: 40 });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.refus).toBe("texte-trop-long");
      expect(r.consigne).toMatch(/retire|raccourcis/i);
    }
  }, 60_000);

  it("données invalides : refus sans exception", async () => {
    const r = await rendreSchema({ modele: "inconnu" }, FORMAT);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.refus).toBe("invalide");
  });

  it("chevauchement : refus mécanique (le contrôle est appelé et son verdict respecté)", async () => {
    const r = await rendreSchema(modeles.liste, FORMAT, {
      controler: async () => ({
        ok: false,
        textesMesures: 3,
        problemes: [{ type: "chevauchement", detail: "« k0 » chevauche « k1 »" }],
      }),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.refus).toBe("defaut-mecanique");
      expect(r.consigne).toContain("chevauche");
    }
  });
});

describe("contexteDuJugeSchema", () => {
  const ctx = contexteDuJugeSchema({
    passage: "Écris ton but, pense à l'autre, prépare.",
    schema: { figKey: "schema-etapes", schema: modeles.etapes },
    autres: [{ figKey: "schema-liste", schema: modeles.liste }],
  });
  it("contient le passage, le schéma jugé et les autres schémas", () => {
    expect(ctx).toContain("Écris ton but, pense à l'autre");
    expect(ctx).toContain("Pense à l'autre");
    expect(ctx).toContain("schema-liste");
    expect(ctx).toContain("Les dates sont justes.");
  });
  it("étiquette les rôles : titre, message, texte alternatif, légende", () => {
    expect(ctx).toContain("Titre : Préparer un rendez-vous");
    expect(ctx).toContain("Message : Une seule idée à retenir.");
    expect(ctx).toContain("Texte alternatif : Description de la figure.");
    expect(ctx).toContain("Légende : Figure 1.");
  });
  it("comparaison : les colonnes, et chaque cellule rattachée à sa colonne", () => {
    const c = contexteDuJugeSchema({
      passage: "P.",
      schema: { figKey: "cmp", schema: modeles.comparaison },
      autres: [],
    });
    expect(c).toContain("Colonne 1 : Seul");
    expect(c).toContain("Colonne 2 : Avec l'IA");
    expect(c).toContain("Ligne 1, colonne « Seul » : Page blanche");
    expect(c).toContain("Ligne 1, colonne « Avec l'IA » : Premier essai");
    expect(c).toContain("Ligne 2, colonne « Avec l'IA » : Des formules");
  });
  it("étapes : l'ordre est numéroté, le détail suit son titre", () => {
    const i1 = ctx.indexOf("Étape 1 : Écris ton but — En une phrase.");
    const i2 = ctx.indexOf("Étape 2 : Pense à l'autre — Ses craintes.");
    const i3 = ctx.indexOf("Étape 3 : Prépare — Trois questions.");
    expect(i1).toBeGreaterThan(-1);
    expect(i2).toBeGreaterThan(i1);
    expect(i3).toBeGreaterThan(i2);
  });
  it("arbre : réponses, questions, issues et issue finale gardent leur place", () => {
    const c = contexteDuJugeSchema({
      passage: "P.",
      schema: { figKey: "arb", schema: modeles.arbre },
      autres: [],
    });
    expect(c).toContain("Question 1 : Erreur grave ?");
    expect(c).toContain("Question 1, si « Oui » : Garde la main.");
    expect(c).toContain("Après la dernière question, si « Non » : Confie-la");
  });
  it("liste : cases numérotées", () => {
    expect(ctx).toContain("Case 1 : Les dates sont justes.");
    expect(ctx).toContain("Case 3 : Rien de privé.");
  });
  it("sans autre schéma : le dit", () => {
    const c = contexteDuJugeSchema({
      passage: "P.",
      schema: { figKey: "a", schema: modeles.liste },
      autres: [],
    });
    expect(c).toMatch(/aucun autre schéma/i);
  });
  it("ne répète pas le schéma jugé parmi les autres", () => {
    const c = contexteDuJugeSchema({
      passage: "P.",
      schema: { figKey: "a", schema: modeles.liste },
      autres: [{ figKey: "a", schema: modeles.liste }],
    });
    expect(c).toMatch(/aucun autre schéma/i);
  });
});
