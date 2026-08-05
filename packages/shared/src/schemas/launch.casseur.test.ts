/**
 * RELECTURE ADVERSARIALE — LES OPTIONS DE LANCEMENT (docs/17 §5, rôle « casseur »).
 *
 * Le formulaire de lancement est la SEULE frontière entre ce qu'un humain clique et un DAG
 * de cent-cinquante étapes payantes (docs/10 §1). Deux fautes symétriques s'y logent, et ce
 * fichier ne cherche qu'elles :
 *
 * - une combinaison REFUSÉE à tort : le parcours minimal de docs/10 §1 (« je colle un titre,
 *   je clique Générer ») s'arrête sur un message que rien ne justifie ;
 * - une combinaison ACCEPTÉE à tort : le pipeline part sur une demande qu'il ne sait pas
 *   honorer, et l'utilisateur ne l'apprend qu'à la fabrication, après avoir tout payé.
 *
 * C'est la seconde qui coûte, et c'est donc elle qui est traquée ici en priorité.
 */

import { describe, expect, it } from "vitest";
import { launchOptionsSchema, lengthWarnings, TARGET_WORDS_MAX, TARGET_WORDS_MIN } from "./launch";
import { moldConfigSchema, moldStructureSchema } from "./mold";
import type { MoldConfig } from "./mold";
import { buildRunPlan } from "../pipeline/plan";
import { BookForgeError } from "../errors";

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

/** Le formulaire minimal de docs/10 §1, plus les écarts que le test veut éprouver. */
function saisie(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { title: "Livre du casseur", ...overrides };
}

const accepte = (overrides: Record<string, unknown> = {}): boolean =>
  launchOptionsSchema.safeParse(saisie(overrides)).success;

/* ============================================ combinaisons refusées à raison */

describe("ce que le formulaire refuse, et qu'il a raison de refuser", () => {
  it("refuse un livre sans aucune langue, et une langue demandée deux fois", () => {
    expect(accepte({ locales: [] })).toBe(false);
    expect(accepte({ locales: ["fr", "fr"] })).toBe(false);
    expect(accepte({ formats: [] })).toBe(false);
    expect(accepte({ formats: ["ebook", "ebook"] })).toBe(false);
  });

  it("refuse `en` sans `fr` — la traduction part du manuscrit FR (docs/12)", () => {
    expect(accepte({ locales: ["en"] })).toBe(false);
  });

  it("accepte `en` AVANT `fr` : l'ordre de saisie n'est pas une intention", () => {
    // L'UI rend une liste de cases à cocher : l'ordre dépend du sens des clics. Le refuser
    // serait un refus incompréhensible pour l'utilisateur — et le plan, lui, s'en moque.
    expect(accepte({ locales: ["en", "fr"] })).toBe(true);
    const avant = buildRunPlan({
      options: launchOptionsSchema.parse(saisie({ locales: ["fr", "en"] })),
      mold: moule,
    });
    const apres = buildRunPlan({
      options: launchOptionsSchema.parse(saisie({ locales: ["en", "fr"] })),
      mold: moule,
    });
    expect(apres.steps.map((step) => step.key)).toEqual(avant.steps.map((step) => step.key));
  });

  it("refuse les grands caractères sans tirage papier (docs/10 §1)", () => {
    expect(accepte({ formats: ["ebook", "grands-caracteres"] })).toBe(false);
    // ARBITRAGE : `["print", "grands-caracteres"]` est refusé lui aussi, pour une AUTRE
    // raison — docs/10 §1 écrit « ebook / +print / +grands caractères / +audio », et le `+`
    // dit que les trois derniers s'ajoutent à l'ebook. Un livre papier seul n'a aucune
    // sortie numérique alors que tout le pipeline fabrique un manuscrit. Les deux règles
    // coexistent : l'ebook est la base, les grands caractères une variante du tirage.
    expect(accepte({ formats: ["print", "grands-caracteres"] })).toBe(false);
    expect(accepte({ formats: ["ebook", "print", "grands-caracteres"] })).toBe(true);
  });

  it("refuse une clé inconnue plutôt que de l'ignorer", () => {
    // Un réglage ajouté par l'UI et ignoré par le pipeline produit un livre généré comme si
    // personne ne l'avait demandé, sans trace nulle part.
    expect(accepte({ tonalite: "chaleureuse" })).toBe(false);
    expect(launchOptionsSchema.safeParse(saisie({ caps: { maxLoops: 5 } })).success).toBe(false);
  });

  it("tient les bornes de longueur, y compris à un mot près et sur les non-entiers", () => {
    expect(accepte({ targetWords: TARGET_WORDS_MIN })).toBe(true);
    expect(accepte({ targetWords: TARGET_WORDS_MIN - 1 })).toBe(false);
    expect(accepte({ targetWords: TARGET_WORDS_MAX })).toBe(true);
    expect(accepte({ targetWords: TARGET_WORDS_MAX + 1 })).toBe(false);
    expect(accepte({ targetWords: 25_000.5 })).toBe(false);
    expect(accepte({ targetWords: Number.NaN })).toBe(false);
    expect(accepte({ targetWords: Number.POSITIVE_INFINITY })).toBe(false);
  });

  it("refuse un jeu de curseurs incomplet plutôt que de compléter tout seul", () => {
    // Un curseur absent complété en douce vaut « valeur par défaut choisie par personne » :
    // le livre sort dans un registre que l'utilisateur n'a jamais réglé.
    expect(accepte({ sliders: { technicite: 10 } })).toBe(false);
    expect(accepte({ sliders: { technicite: 101, ton: 50, densite: 50, humour: 30 } })).toBe(false);
    expect(accepte({ sliders: { technicite: 10, ton: 50, densite: 50, humour: 30 } })).toBe(true);
  });

  it("borne les garde-fous du run (docs/10 §1, dernière ligne)", () => {
    expect(accepte({ caps: { maxQualityLoops: 0 } })).toBe(false);
    expect(accepte({ caps: { maxQualityLoops: 11 } })).toBe(false);
    expect(accepte({ caps: { maxDurationMinutes: 0 } })).toBe(false);
    expect(accepte({ caps: { maxDurationMinutes: 90, maxQualityLoops: 2 } })).toBe(true);
  });

  it("garde le titre comme seule saisie obligatoire", () => {
    expect(launchOptionsSchema.safeParse({ title: "Un titre" }).success).toBe(true);
    expect(launchOptionsSchema.safeParse({}).success).toBe(false);
    expect(launchOptionsSchema.safeParse({ title: "" }).success).toBe(false);
    // DÉFAUT TROUVÉ (mineur), constaté ici plutôt qu'échoué : un titre fait de trois espaces
    // passe `.min(1)`. Il devient le `{{bookTitle}}` de 46 gabarits, le nom du fichier
    // d'export et la fiche KDP. `.trim().min(1)` coûte six caractères et supprime le cas.
    expect(launchOptionsSchema.safeParse({ title: "   " }).success).toBe(true);
  });
});

/* ========================================== combinaisons acceptées à tort */

describe("ce que le formulaire accepte, et qu'il ne devrait pas", () => {
  it("refuse un livre AUDIO SEUL, sans ebook ni tirage papier", () => {
    // DÉFAUT TROUVÉ (important) : docs/10 §1 écrit les formats « ebook / +print / +grands
    // caractères / +audio(V1.1) ». Le « + » y a partout la même valeur — c'est sur cette
    // lecture que le schéma refuse déjà `grands-caracteres` sans `print`. `audio` seul passe
    // pourtant : le plan produit alors un `FABRICATION:fr:audio` et RIEN à lire, pour un
    // format dont le dossier dit lui-même qu'il arrive en V1.1 (docs/06 §2 : « texte
    // audio-ready ARCHIVÉ — synthèse en V1.1 »). L'utilisateur paie un livre entier pour
    // repartir avec un fichier texte annoté.
    expect(accepte({ formats: ["audio"] }), "audio seul accepté").toBe(false);
    expect(accepte({ formats: ["ebook", "audio"] }), "audio en supplément refusé").toBe(true);
  });

  it("accepte un moule seedé que le code ne connaissait pas d'avance (docs/10 §4)", () => {
    // DÉFAUT TROUVÉ (important) : `moldKeySchema` est une énumération FERMÉE de neuf clés.
    // Le critère d'acceptation du lot 3 (docs/10 §4) est pourtant littéral : « Ajouter un
    // moule = ajouter un fichier de config + ses gabarits + seeds, AUCUN code nouveau. »
    // Aujourd'hui un dixième moule exige d'éditer `packages/shared` — une zone déclarée
    // single-writer (CLAUDE.md) — et, sans cette édition, `moldConfigSchema.parse` refuse sa
    // config au lancement du run : le moule seedé est inutilisable. docs/04 déclare
    // `Mold.key` comme un `String @unique`, pas comme une énumération.
    expect(accepte({ mold: "cuisine" }), "moule inconnu refusé par le wizard").toBe(true);
    expect(
      moldConfigSchema.safeParse({
        key: "cuisine",
        structure: moldStructureSchema.parse({ items: [{ kind: "chapitre" }] }),
        wordsPerChapter: { min: 800, max: 1_200 },
      }).success,
      "config d'un moule inconnu refusée",
    ).toBe(true);
  });

  it("ne laisse pas un nombre de chapitres forcé vider les chapitres de leur substance", () => {
    // DÉFAUT TROUVÉ (mineur) : `forcedChapters` (1..60) et `targetWords` (5 000..50 000)
    // sont validés séparément, et personne ne les confronte au moule. 60 chapitres pour
    // 5 000 mots donnent des chapitres de 72 mots — un tweet — là où le moule en demande
    // 2 200 à 3 000. Rien ne bloque, rien n'avertit : `lengthWarnings` ne regarde que le
    // nombre de mots, et le plan pousse la valeur telle quelle dans le prompt E3 comme
    // consigne de longueur. Le Juge Structure la refusera soixante chapitres plus tard.
    //
    // Deux corrections sont acceptables, et le test les accepte toutes deux : refuser au
    // lancement, ou rester dans la tolérance de ±15 % que le Juge Structure applique à
    // l'écart au contrat (docs/06 §3) — la borne basse du moule, moins cette tolérance.
    const options = launchOptionsSchema.parse(saisie({ forcedChapters: 60, targetWords: 5_000 }));
    let refuse = false;
    let motsParChapitre = 0;
    try {
      motsParChapitre = buildRunPlan({ options, mold: moule }).wordsPerChapter;
    } catch (error) {
      refuse = error instanceof BookForgeError;
    }
    expect(
      refuse || motsParChapitre >= moule.wordsPerChapter.min * 0.85,
      `ni refus, ni avertissement : ${motsParChapitre} mots par chapitre`,
    ).toBe(true);
  });
});

/* ========================================================= avertissements */

describe("avertissements de longueur (docs/06 §3)", () => {
  it("prévient aux deux extrémités, et se tait au milieu", () => {
    expect(lengthWarnings(5_000)).toHaveLength(1);
    expect(lengthWarnings(7_999)).toHaveLength(1);
    expect(lengthWarnings(8_000)).toHaveLength(0);
    expect(lengthWarnings(40_000)).toHaveLength(0);
    expect(lengthWarnings(50_000)).toHaveLength(1);
  });

  it("reste muet là où le pipeline, lui, ne peut plus rien faire", () => {
    // Les avertissements sont rendus comme des DONNÉES pour que l'UI et la CLI disent la
    // même chose. Un livre hors bornes n'existe pas — mais la fonction, elle, est publique
    // et ne se protège de rien : elle doit au moins rester honnête sur ce qu'elle constate.
    expect(lengthWarnings(0)).toHaveLength(1);
    expect(lengthWarnings(1_000_000)).toHaveLength(1);
  });
});
