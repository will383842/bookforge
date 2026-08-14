/**
 * RELECTURE ADVERSARIALE — L'EXEMPTION « FAMILLE T » DU LINTER (docs/17 §5, casseur, lot 7).
 *
 * Au commit du lot 7, linter.ts portait `template.key.startsWith("T")` : l'exemption de
 * cohérence de langue tenait à UNE LETTRE, et un futur gabarit « TEST-… » en aurait hérité
 * par accident. La relecture (M4) l'a resserrée en `/^T\d-/` — ce fichier VERROUILLE ce
 * resserrement et ce qui reste autour :
 *
 * 1. le périmètre réel de `/^T\d-/` au catalogue (exactement T1..T4 aujourd'hui — un futur
 *    « T5-fiche-moule » hériterait encore : le verrou du catalogue est la seule alarme) ;
 * 2. l'exemption fait un vrai travail (le même contenu sous une autre clé est refusé), et
 *    une clé « TEST-… » n'est PLUS exemptée ;
 * 3. TOUS les autres contrôles (variables, bornes, schéma, sections, interdits)
 *    s'appliquent encore, intégralement, aux gabarits T.
 */

import { describe, expect, it } from "vitest";
import { loadTemplates } from "./catalogue";
import { compilePrompt } from "./compiler";
import { lintPrompt } from "./linter";
import type { PromptTemplate } from "./template";

/* ------------------------------------------------------------------ outillage */

const TEMPLATES = loadTemplates();

function gabarit(key: string): PromptTemplate {
  const template = TEMPLATES.find((candidat) => candidat.key === key);
  if (template === undefined) throw new Error(`gabarit absent du catalogue : ${key}`);
  return template;
}

/**
 * Valeurs VOLONTAIREMENT françaises : c'est exactement ce que T2 reçoit en production
 * (bible, interdits et consignes français, matière source française) — et ce que les
 * marqueurs `FRENCH_MARKERS` (« vous », « chapitre », « livre ») détectent à coup sûr.
 */
function valeursFrancaises(template: PromptTemplate): Record<string, string> {
  return Object.fromEntries(
    template.variables.map((name: string) => [
      name,
      "Vous devez relire ce chapitre du livre avant de continuer.",
    ]),
  );
}

const codes = (issues: readonly { code: string }[]): string[] => issues.map((issue) => issue.code);

/* ============================ 1. le périmètre RÉEL du préfixe « T » au catalogue */

describe("l'exemption `/^T\\d-/` — périmètre verrouillé (D-031, relecture lot 7 M4)", () => {
  it("n'attrape aujourd'hui QUE les cinq gabarits de traduction — le catalogue est verrouillé", () => {
    // Le préfixe corrigé `/^T\d-/` (linter.ts:128, et son jumeau `langueDeLint` dans
    // apps/worker/src/execute.ts) n'attrape plus « TEST-… » — mais un futur gabarit de
    // moule « T6-fiche-… » hériterait ENCORE de l'exemption sans qu'aucun test ne le
    // dise, sauf celui-ci. Si ce test casse : renommer le nouveau gabarit, ou remplacer
    // le préfixe par la liste fermée des clés T1-T5.
    //
    // `T5-buzz-en` a été ajouté en connaissance de cause (D-106) : il ÉCRIT en anglais —
    // titre, description Amazon, mots-clés du marché anglophone — et relève donc du même
    // régime de langue que T1..T4. L'exemption est ici correcte, pas subie.
    const clesT = TEMPLATES.map((template) => template.key)
      .filter((key) => /^T\d-/.test(key))
      .sort();
    expect(clesT).toEqual([
      "T1-bible-traduction",
      "T2-traducteur-chapitre",
      "T3-harmonisateur-en",
      "T4-juge-natif",
      "T5-buzz-en",
    ]);
    // Et aucune clé du catalogue ne commence par « T » sans être de la famille T1..T4 :
    // le jour où l'une apparaît, décider EXPLICITEMENT de son régime de langue.
    expect(
      TEMPLATES.map((template) => template.key).filter(
        (key) => key.startsWith("T") && !/^T\d-/.test(key),
      ),
    ).toEqual([]);
  });

  it("DÉFAUT CORRIGÉ pendant la relecture : une clé « TEST-… » n'est PLUS exemptée", () => {
    // Au commit 909685f, `startsWith("T")` exemptait n'importe quelle clé en T — ce test
    // a été écrit pour l'attraper et a trouvé le correctif M4 déjà posé dans l'arbre de
    // travail (`/^T\d-/`). Il reste comme GARDE : un gabarit « TEST-nouveau-venu » au
    // corps français est bien signalé par un lint `language: "en"`.
    const t2 = gabarit("T2-traducteur-chapitre");
    const compiled = compilePrompt(t2, { values: valeursFrancaises(t2) });
    const fauxGabarit = { ...t2, key: "TEST-nouveau-venu" };
    const issues = lintPrompt(fauxGabarit, compiled, { language: "en" });
    expect(codes(issues)).toContain("LANGUE_INCOHERENTE");
  });
});

/* ==================== 2. l'exemption fait un vrai travail (et rien de plus) */

describe("cohérence de langue — exemptée pour T, active pour les autres", () => {
  it('T2 compilé avec sa matière française passe un lint `language: "en"` sans LANGUE_INCOHERENTE', () => {
    const t2 = gabarit("T2-traducteur-chapitre");
    const compiled = compilePrompt(t2, { values: valeursFrancaises(t2) });
    const issues = lintPrompt(t2, compiled, { language: "en" });
    expect(codes(issues)).not.toContain("LANGUE_INCOHERENTE");
  });

  it("le MÊME contenu sous une clé non-T est refusé — preuve que l'exemption porte, seule, la différence", () => {
    const t2 = gabarit("T2-traducteur-chapitre");
    const compiled = compilePrompt(t2, { values: valeursFrancaises(t2) });
    const sousAutreCle = { ...t2, key: "Z9-hypothetique" };
    const issues = lintPrompt(sousAutreCle, compiled, { language: "en" });
    expect(codes(issues)).toContain("LANGUE_INCOHERENTE");
  });

  it("l'exemption ne joue pas non plus en sens inverse : un gabarit T n'est jamais signalé en `fr`", () => {
    // « la règle tirerait dans les deux sens quelle que soit la langue choisie »
    // (linter.ts:121-124) : le corps T2 est français mais injecte de la matière anglaise
    // (styleGuideEn, previousSummariesEn). Vérifions le sens `fr` avec des valeurs
    // anglaises typiques.
    const t2 = gabarit("T2-traducteur-chapitre");
    const valeursAnglaises = Object.fromEntries(
      t2.variables.map((name: string) => [name, "You must write the chapter for the reader."]),
    );
    const compiled = compilePrompt(t2, { values: valeursAnglaises });
    const issues = lintPrompt(t2, compiled, { language: "fr" });
    expect(codes(issues)).not.toContain("LANGUE_INCOHERENTE");
  });
});

/* ================= 3. tout le RESTE du linter s'applique encore aux gabarits T */

describe("les autres contrôles restent INTÉGRAUX sur la famille T (linter.ts:127)", () => {
  it("variables non résolues : T2 compilé sans valeurs est refusé (VARIABLE_NON_RESOLUE)", () => {
    const t2 = gabarit("T2-traducteur-chapitre");
    const compiled = compilePrompt(t2, { values: {} });
    const issues = lintPrompt(t2, compiled, { language: "en" });
    expect(codes(issues)).toContain("VARIABLE_NON_RESOLUE");
    // Et le message nomme bien les variables du contrat de traduction.
    const message = issues.find((issue) => issue.code === "VARIABLE_NON_RESOLUE")?.message ?? "";
    expect(message).toContain("sourceChapter");
    expect(message).toContain("sourceTags");
  });

  it("bornes : un chapitre source démesuré fait dépasser maxChars à T2 (TROP_LONG)", () => {
    const t2 = gabarit("T2-traducteur-chapitre");
    expect(t2.maxChars).toBeDefined();
    const values = valeursFrancaises(t2);
    values["sourceChapter"] = "mot ".repeat(20_000); // ~80 000 caractères > 60 000
    const compiled = compilePrompt(t2, { values });
    const issues = lintPrompt(t2, compiled, { language: "en" });
    expect(codes(issues)).toContain("TROP_LONG");
  });

  it("schéma de sortie : un registre qui ignore `chapterTranslationSchema` bloque T2 (SCHEMA_INCONNU)", () => {
    const t2 = gabarit("T2-traducteur-chapitre");
    const compiled = compilePrompt(t2, { values: valeursFrancaises(t2) });
    const issues = lintPrompt(t2, compiled, {
      language: "en",
      knownSchemas: ["unAutreSchema"],
    });
    expect(codes(issues)).toContain("SCHEMA_INCONNU");
  });

  it("sections du contrat : une édition manuelle de T2 qui les perd est refusée (SECTION_MANQUANTE ×5)", () => {
    // docs/07 §2 : les cinq sections valent pour TOUT gabarit — traduction comprise. Une
    // édition manuelle (le troisième argument de compilePrompt) n'y échappe pas.
    const t2 = gabarit("T2-traducteur-chapitre");
    const edite = compilePrompt(t2, { values: {} }, "Traduis ce texte, merci.");
    const issues = lintPrompt(t2, edite, { language: "en" });
    expect(codes(issues).filter((code) => code === "SECTION_MANQUANTE")).toHaveLength(5);
  });

  it("interdits du moule : un interdit non injecté est signalé sur T2 comme ailleurs", () => {
    const t2 = gabarit("T2-traducteur-chapitre");
    const compiled = compilePrompt(t2, { values: valeursFrancaises(t2) });
    const issues = lintPrompt(t2, compiled, {
      language: "en",
      moldForbidden: ["axion-ia.com"],
    });
    expect(codes(issues)).toContain("INTERDIT_NON_INJECTE");
  });
});
