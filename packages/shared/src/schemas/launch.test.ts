/**
 * Les options de lancement — docs/10 §1, « le formulaire de lancement : champs
 * CONTRACTUELS ».
 *
 * Ce fichier vérifie le CONTRAT du document, ligne du tableau par ligne du tableau. C'est
 * la seule façon de tenir la promesse centrale de docs/10 §1 — « tout sauf le titre a un
 * défaut : je colle un titre, je clique Générer reste le parcours minimal » — autrement
 * qu'en la répétant : un défaut oublié ne casse rien de visible, il fait juste générer un
 * livre avec un réglage que personne n'a choisi.
 */

import { describe, expect, it } from "vitest";
import {
  LONG_FORMAT_THRESHOLD,
  MAX_QUALITY_LOOPS_DEFAULT,
  SHORT_FORMAT_THRESHOLD,
  TARGET_WORDS_DEFAULT,
  TARGET_WORDS_MAX,
  TARGET_WORDS_MIN,
  launchOptionsSchema,
  lengthWarnings,
  runCapsSchema,
} from "./launch";

const minimal = { title: "Guide de test" };

describe("le parcours minimal de docs/10 §1", () => {
  it("accepte un titre seul et remplit TOUT le reste", () => {
    const options = launchOptionsSchema.parse(minimal);
    // Chaque valeur est celle de la colonne « Défaut » du tableau de docs/10 §1.
    expect(options).toEqual({
      title: "Guide de test",
      mold: "essai",
      targetWords: TARGET_WORDS_DEFAULT,
      audience: "grand-public",
      sliders: { technicite: 50, ton: 50, densite: 50, humour: 30 },
      locales: ["fr"],
      formats: ["ebook", "print"],
      brand: "aucune",
      checkpointToc: false,
      caps: { maxQualityLoops: MAX_QUALITY_LOOPS_DEFAULT },
    });
  });

  it("refuse un livre sans titre — la seule saisie obligatoire", () => {
    expect(launchOptionsSchema.safeParse({}).success).toBe(false);
    expect(launchOptionsSchema.safeParse({ title: "" }).success).toBe(false);
    expect(launchOptionsSchema.safeParse({ title: "   " }).success).toBe(true);
  });

  it("laisse le sous-titre absent plutôt que vide", () => {
    // Un sous-titre vide s'imprimerait comme une ligne blanche sous le titre : l'absence
    // et la chaîne vide ne décrivent pas la même couverture.
    expect(launchOptionsSchema.safeParse({ ...minimal, subtitle: "" }).success).toBe(false);
    expect(launchOptionsSchema.parse(minimal).subtitle).toBeUndefined();
  });

  it("refuse une clé inconnue — un réglage que le pipeline ignorerait", () => {
    // C'est le cas « le wizard a ajouté un champ que personne n'a branché ». Le silence
    // ferait générer le livre comme si le réglage n'avait jamais été demandé.
    const resultat = launchOptionsSchema.safeParse({ ...minimal, tonalite: "chaleureuse" });
    expect(resultat.success).toBe(false);
  });
});

describe("les bornes du slider de longueur (docs/06 §3, docs/10 §1)", () => {
  it("accepte exactement 5 000 à 50 000 mots", () => {
    expect(
      launchOptionsSchema.parse({ ...minimal, targetWords: TARGET_WORDS_MIN }).targetWords,
    ).toBe(TARGET_WORDS_MIN);
    expect(
      launchOptionsSchema.parse({ ...minimal, targetWords: TARGET_WORDS_MAX }).targetWords,
    ).toBe(TARGET_WORDS_MAX);
    expect(
      launchOptionsSchema.safeParse({ ...minimal, targetWords: TARGET_WORDS_MIN - 1 }).success,
    ).toBe(false);
    expect(
      launchOptionsSchema.safeParse({ ...minimal, targetWords: TARGET_WORDS_MAX + 1 }).success,
    ).toBe(false);
  });

  it("refuse un nombre de mots fractionnaire ou infini", () => {
    // `Infinity` traverse `z.number().min().max()` sans `.int()` : il faut le dire.
    expect(launchOptionsSchema.safeParse({ ...minimal, targetWords: 12_345.6 }).success).toBe(
      false,
    );
    expect(
      launchOptionsSchema.safeParse({ ...minimal, targetWords: Number.POSITIVE_INFINITY }).success,
    ).toBe(false);
  });

  it("avertit sur les formats courts et longs, sans jamais bloquer (docs/06 §3)", () => {
    expect(lengthWarnings(TARGET_WORDS_DEFAULT)).toEqual([]);
    expect(lengthWarnings(SHORT_FORMAT_THRESHOLD - 1)).toHaveLength(1);
    expect(lengthWarnings(SHORT_FORMAT_THRESHOLD)).toEqual([]);
    expect(lengthWarnings(LONG_FORMAT_THRESHOLD + 1)).toHaveLength(1);
    expect(lengthWarnings(LONG_FORMAT_THRESHOLD)).toEqual([]);
    // Un livre de 6 000 mots reste parfaitement légitime : l'avertissement décrit une
    // présentation, il n'interdit rien.
    expect(launchOptionsSchema.safeParse({ ...minimal, targetWords: 6_000 }).success).toBe(true);
  });
});

describe("les combinaisons que le pipeline ne saurait pas exécuter", () => {
  it("refuse l'anglais sans le français (docs/12 : la traduction part du FR)", () => {
    expect(launchOptionsSchema.safeParse({ ...minimal, locales: ["en"] }).success).toBe(false);
    // L'ordre ne doit rien changer : c'est la présence de `fr` qui compte, pas sa position.
    expect(launchOptionsSchema.safeParse({ ...minimal, locales: ["en", "fr"] }).success).toBe(true);
  });

  it("refuse les grands caractères sans tirage papier", () => {
    expect(
      launchOptionsSchema.safeParse({ ...minimal, formats: ["ebook", "grands-caracteres"] })
        .success,
    ).toBe(false);
    expect(
      launchOptionsSchema.safeParse({
        ...minimal,
        formats: ["ebook", "print", "grands-caracteres"],
      }).success,
    ).toBe(true);
  });

  it("refuse une langue ou un format demandé deux fois", () => {
    // Un doublon produirait deux branches de fabrication identiques dans le plan, donc des
    // clés d'étape en double — que `validatePlan` refuserait, mais en parlant de DAG à
    // quelqu'un qui vient de remplir un formulaire.
    expect(launchOptionsSchema.safeParse({ ...minimal, locales: ["fr", "fr"] }).success).toBe(
      false,
    );
    expect(launchOptionsSchema.safeParse({ ...minimal, formats: ["ebook", "ebook"] }).success).toBe(
      false,
    );
  });

  it("refuse un livre sans aucune langue ni aucun format", () => {
    expect(launchOptionsSchema.safeParse({ ...minimal, locales: [] }).success).toBe(false);
    expect(launchOptionsSchema.safeParse({ ...minimal, formats: [] }).success).toBe(false);
  });

  it("exige l'ebook : les autres formats S'AJOUTENT (docs/10 §1)", () => {
    // Correction d'une lecture trop littérale de ma part : docs/10 §1 écrit « ebook / +print /
    // +grands caractères / +audio », et le `+` dit que les trois derniers sont des
    // suppléments. Un livre en audio seul, ou en papier seul, n'aurait aucune sortie lisible
    // alors que tout le pipeline fabrique un manuscrit.
    expect(launchOptionsSchema.safeParse({ ...minimal, formats: ["audio"] }).success).toBe(false);
    expect(launchOptionsSchema.safeParse({ ...minimal, formats: ["print"] }).success).toBe(false);
    expect(launchOptionsSchema.safeParse({ ...minimal, formats: ["ebook", "audio"] }).success).toBe(
      true,
    );
  });

  it("accepte un moule seedé que le code ne connaissait pas d'avance (docs/10 §4)", () => {
    // « Ajouter un moule = ajouter un fichier de config + ses gabarits + seeds, AUCUN code
    // nouveau. » Une énumération figée dans le schéma aurait fait mentir ce critère au
    // premier dixième moule : le wizard aurait refusé un moule pourtant présent en base.
    expect(launchOptionsSchema.safeParse({ ...minimal, mold: "polar-historique" }).success).toBe(
      true,
    );
    expect(launchOptionsSchema.safeParse({ ...minimal, mold: "" }).success).toBe(false);
  });
});

describe("le nombre de chapitres forcé (mode avancé, docs/10 §1)", () => {
  it("est absent par défaut — l'architecte calcule", () => {
    expect(launchOptionsSchema.parse(minimal).forcedChapters).toBeUndefined();
  });

  it("refuse zéro, un nombre négatif ou fractionnaire", () => {
    for (const valeur of [0, -3, 2.5]) {
      expect(
        launchOptionsSchema.safeParse({ ...minimal, forcedChapters: valeur }).success,
        String(valeur),
      ).toBe(false);
    }
    expect(launchOptionsSchema.safeParse({ ...minimal, forcedChapters: 1 }).success).toBe(true);
  });
});

describe("les curseurs et les plafonds", () => {
  it("borne les curseurs à 0-100 et les exige entiers (docs/10 §1)", () => {
    const sliders = { technicite: 0, ton: 100, densite: 50, humour: 50 };
    expect(launchOptionsSchema.parse({ ...minimal, sliders }).sliders).toEqual(sliders);
    expect(
      launchOptionsSchema.safeParse({ ...minimal, sliders: { ...sliders, ton: 101 } }).success,
    ).toBe(false);
    expect(
      launchOptionsSchema.safeParse({ ...minimal, sliders: { ...sliders, ton: 50.5 } }).success,
    ).toBe(false);
  });

  it("refuse un jeu de curseurs incomplet", () => {
    // Trois curseurs sur quatre : le quatrième partirait non résolu à la compilation.
    expect(
      launchOptionsSchema.safeParse({
        ...minimal,
        sliders: { technicite: 50, ton: 50, densite: 50 },
      }).success,
    ).toBe(false);
  });

  it("distingue « aucun plafond de durée » de « zéro minute »", () => {
    // Un sentinelle numérique confondrait les deux intentions à la première relecture.
    expect(runCapsSchema.parse({}).maxDurationMinutes).toBeUndefined();
    expect(runCapsSchema.safeParse({ maxDurationMinutes: 0 }).success).toBe(false);
    expect(runCapsSchema.parse({ maxDurationMinutes: 90 }).maxDurationMinutes).toBe(90);
  });

  it("borne les boucles qualité, défaut 3 (docs/06 §2)", () => {
    expect(runCapsSchema.parse({}).maxQualityLoops).toBe(MAX_QUALITY_LOOPS_DEFAULT);
    expect(runCapsSchema.safeParse({ maxQualityLoops: 0 }).success).toBe(false);
    expect(runCapsSchema.safeParse({ maxQualityLoops: 11 }).success).toBe(false);
  });
});

describe("le toggle de marque et le mode de couverture", () => {
  it("n'accepte que les trois niveaux de docs/10 §1", () => {
    for (const niveau of ["aucune", "mention-discrete", "livre-de-marque"]) {
      expect(launchOptionsSchema.safeParse({ ...minimal, brand: niveau }).success, niveau).toBe(
        true,
      );
    }
    // Les valeurs d'un vocabulaire concurrent doivent être REFUSÉES : c'est exactement la
    // divergence qui a coûté un défaut (`mention` contre `mention-discrete`).
    expect(launchOptionsSchema.safeParse({ ...minimal, brand: "mention" }).success).toBe(false);
    expect(launchOptionsSchema.safeParse({ ...minimal, brand: "marque" }).success).toBe(false);
  });

  it("laisse le mode de couverture indéterminé par défaut — « selon config »", () => {
    expect(launchOptionsSchema.parse(minimal).cover).toBeUndefined();
    for (const mode of ["svg", "import", "ia"]) {
      expect(launchOptionsSchema.safeParse({ ...minimal, cover: mode }).success, mode).toBe(true);
    }
    expect(launchOptionsSchema.safeParse({ ...minimal, cover: "photo" }).success).toBe(false);
  });
});

describe("launchOptionsSchema : option `chaine`", () => {
  it("est absente par défaut : aucun défaut, l'ancienne chaîne reste l'ancienne chaîne", () => {
    const r = launchOptionsSchema.parse(minimal);
    expect("chaine" in r).toBe(false);
  });

  it("accepte seulement `clarte-1`", () => {
    expect(launchOptionsSchema.parse({ ...minimal, chaine: "clarte-1" }).chaine).toBe("clarte-1");
    expect(launchOptionsSchema.safeParse({ ...minimal, chaine: "clarte-2" }).success).toBe(false);
    expect(launchOptionsSchema.safeParse({ ...minimal, chaine: null }).success).toBe(false);
  });
});
