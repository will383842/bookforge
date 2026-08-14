/**
 * Le catalogue des 57 gabarits (docs/07 §1).
 *
 * « Le chiffre 57 est LE référentiel unique du projet (seeds, tests de comptage, linter). »
 * Cette liste est donc la source de vérité côté code, et un test la confronte aux seeds :
 * si les deux divergent, c'est le référentiel entier qui ment.
 *
 * Composition : les 54 de l'annexe 99 PARTIE C + E0 `preambule`, E9 `essentiel-du-livre` et
 * E10 `phrases-choc` (docs/07 §1, doc 09).
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseTemplate, type PromptTemplate } from "./template";

/** Les 57 clés, dans l'ordre du catalogue. */
export const PROMPT_KEYS = [
  // C.1 — stratégie
  "S1-carte-identite-livre",
  "S2-compilateur-de-prompts",
  "S3-etude-de-marche",
  "S4-positionnement-buzz",
  "S5-contrat-de-lecture",
  "S6-mecaniques-bestseller",
  // C.2 — recherche
  "R1-plan-de-recherche",
  "R2-extracteur-de-faits",
  "R3-verificateur-croise",
  "R4-chasseur-histoires",
  "R5-banque-analogies",
  "R6-corpus-marque",
  // C.3 — architecture
  "A1-architecte",
  "A2-juge-architectures",
  "A3-bible-du-livre",
  "A4-briefs-chapitres",
  "A5-plan-des-visuels",
  // C.4 — écriture (E0, E9 et E10 viennent du dossier d'implémentation)
  "E0-preambule",
  "E1-voix-auteur",
  "E2-ouverture-chapitre",
  "E3-redacteur-chapitre",
  "E4-resumeur-continuite",
  "E5-intro-magistrale",
  "E6-conclusion-envol",
  "E7-titres-internes",
  "E8-tension-narrative",
  "E9-essentiel-du-livre",
  "E10-phrases-choc",
  // C.5 — réécriture
  "W1-chirurgien-du-fond",
  "W2-styliste",
  "W3-simplificateur-radical",
  "W4-harmonisateur",
  "W5-verificateur-final-faits",
  "W6-polisseur-typographique",
  // C.6 — images
  "I1-directeur-artistique",
  "I2-concepteur-schema",
  "I3-concepteur-graphique",
  "I4-prompteur-illustration",
  "I5-juge-visuel",
  "J18-juge-maquette",
  "I6-prompteur-couverture",
  // C.7 — audio
  "U1-adaptateur-oral",
  "U2-didascalies-voix",
  "U3-decoupeur-audio",
  "U4-juge-ecoute",
  "U5-lexique-prononciation",
  // C.8 — traduction
  "T1-bible-traduction",
  "T2-traducteur-chapitre",
  "T3-harmonisateur-en",
  "T4-juge-natif",
  "T5-buzz-en",
  // C.9 — buzz
  "Z1-optimiseur-titre",
  "Z2-hook-premiere-page",
  "Z3-description-amazon",
  "Z4-mots-cles-categories",
  "Z5-citations-partageables",
  "Z6-plan-de-lancement",
  "Z7-page-auteur",
  "Z8-juge-buzz",
] as const;

export type PromptKey = (typeof PROMPT_KEYS)[number];

/** Le compte de référence du projet. Toute divergence est un défaut, jamais un ajustement. */
// 58 depuis D-090 : J18-juge-maquette rejoint la famille I (le « 57 » de docs/07 §1 date d'avant le juge de maquette — écart consigné).
// 59 depuis D-106 : T5-buzz-en, le Bureau du Buzz de la langue traduite — il résout la dette
// D-031 (kit anglais sans description, EPUB anglais sous titre français).
export const CORE_PROMPT_COUNT = 59;

/** Racine des gabarits, résolue depuis ce fichier (jamais un chemin en dur). */
export function templatesRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "..", "templates");
}

/**
 * Charge tous les gabarits présents sur disque, quelle que soit leur phase. Un gabarit
 * illisible LÈVE : l'ignorer ferait échouer le run bien plus tard, loin de la cause.
 */
export function loadTemplates(root: string = templatesRoot()): PromptTemplate[] {
  if (!existsSync(root)) return [];
  const templates: PromptTemplate[] = [];

  for (const phase of readdirSync(root, { withFileTypes: true })) {
    if (!phase.isDirectory()) continue;
    const phaseDir = join(root, phase.name);
    for (const file of readdirSync(phaseDir)) {
      if (!file.endsWith(".md")) continue;
      const path = join(phaseDir, file);
      templates.push(parseTemplate(readFileSync(path, "utf8"), path));
    }
  }
  return templates.sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * Les gabarits du catalogue CŒUR — les 57, à l'exclusion des gabarits de moule.
 *
 * docs/10 §4 fixe la règle de comptage « sans ambiguïté » : « le catalogue cœur compte 57
 * gabarits (référentiel des tests) ; les gabarits de moule sont des `PromptTemplate`
 * supplémentaires DE PHASE `moule` ». La phase est donc le seul discriminant, et il est
 * mécanique : un gabarit de moule rangé ailleurs se ferait passer pour un gabarit cœur et
 * fausserait silencieusement le référentiel — c'est exactement ce que `moldTemplateSchema`
 * empêche côté config, et ce que cette fonction empêche côté disque.
 */
export function loadCoreTemplates(root: string = templatesRoot()): PromptTemplate[] {
  return loadTemplates(root).filter((template) => template.phase !== "moule");
}

/** Les gabarits apportés par les moules (docs/10 §4) — comptés à part, jamais dans les 57. */
export function loadMoldTemplates(root: string = templatesRoot()): PromptTemplate[] {
  return loadTemplates(root).filter((template) => template.phase === "moule");
}

/** Clés déclarées au catalogue mais pas encore rédigées — le reste à faire, dit franchement. */
export function missingTemplates(root: string = templatesRoot()): string[] {
  const present = new Set(loadCoreTemplates(root).map((template) => template.key));
  return PROMPT_KEYS.filter((key) => !present.has(key));
}
