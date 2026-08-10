/**
 * Les 9 moules éditoriaux (docs/03 §3, docs/04 `Mold.key`, annexe 99 L.2).
 *
 * docs/10 §4 : « Ajouter un moule = ajouter un fichier de config + ses gabarits + seeds,
 * AUCUN code nouveau. » Ce fichier est donc de la DONNÉE, pas de la logique : rien ici
 * ne doit être lu par un `if` ailleurs dans le code.
 */

import type { MoldConfig, MoldStructure } from "@bookforge/shared";
import { moldConfigSchema, moldStructureSchema } from "@bookforge/shared";

export interface MoldSeed {
  key: string;
  name: string;
  config: MoldConfig;
}

/**
 * Structure non-fiction canonique de docs/09 §1, partagée par 8 moules sur 9.
 * Passée par `moldStructureSchema.parse` pour que les valeurs par défaut du schéma
 * (`requiresARetenir`, `requiresAction`, `glossaryMinTerms`) soient réellement
 * appliquées : un littéral TypeScript ne les porte pas.
 */
const nonFictionStructure: MoldStructure = moldStructureSchema.parse({
  items: [
    { kind: "preambule", presence: "required", targetWords: 500 },
    { kind: "introduction", presence: "required", targetWords: 900 },
    { kind: "chapitre", presence: "required" },
    { kind: "conclusion", presence: "required", targetWords: 800 },
    { kind: "essentiel", presence: "required", targetWords: 1_200 },
    { kind: "lexique", presence: "optional" },
  ],
});

function mold(key: string, name: string, config: Partial<MoldConfig>): MoldSeed {
  return {
    key,
    name,
    config: moldConfigSchema.parse({
      key,
      structure: nonFictionStructure,
      wordsPerChapter: { min: 2_200, max: 3_000 },
      ...config,
    }),
  };
}

export const MOLD_SEEDS: readonly MoldSeed[] = [
  // ------------------------------------------------------------------------ essai
  mold("essai", "Vulgarisation / essai", {
    // Le moule par défaut : « le pipeline décrit dans ce dossier » (annexe 99 L.2).
    // docs/06 §3 : essai ≈ 2 200-3 000 mots/chapitre.
  }),

  // ------------------------------------------------------------------------ guide
  mold("guide", "Guide pratique", {
    // « Chapitres orientés action, exercices, plans étape par étape, récapitulatifs ».
    //
    // `allowsCrossChapterTension: false` — un guide se consulte autant qu'il se lit. Le
    // lecteur qui ouvre la méthode 7 sans avoir lu la 3 ne doit rien manquer : aucune boucle
    // ouverte ici ne peut attendre un chapitre plus loin pour se refermer.
    structure: {
      ...nonFictionStructure,
      requiresAction: true,
      allowsCrossChapterTension: false,
    },
    wordsPerChapter: { min: 1_600, max: 2_400 },
    visualsPerWords: 1_000,
    fabrication: { artifactCards: false, exerciseBoxes: true },
    buzz: { descriptionAngle: "bénéfice concret et pas-à-pas", keywordFocus: ["méthode", "guide"] },
  }),

  // ----------------------------------------------------------------------- marque
  mold("marque", "Livre de marque (Axion-IA)", {
    // « Corpus maison prioritaire (R6), cas clients, méthode AXION en fil rouge ».
    structure: { ...nonFictionStructure, requiresAction: true },
    templates: [
      { key: "M1-cas-client", phase: "moule", description: "Fiche de cas client anonymisé" },
      { key: "M2-methode-axion", phase: "moule", description: "Rappel de l'étape de méthode" },
    ],
    buzz: { descriptionAngle: "autorité et méthode propriétaire", keywordFocus: ["méthode"] },
  }),

  // --------------------------------------------------------------------- technique
  mold("technique", "Livre technique", {
    // « Jargon autorisé mais défini, exemples reproductibles, exactitude durcie
    //   (J3 à 9,5/10), conventions à jour » (annexe 99 L.2).
    wordsPerChapter: { min: 2_500, max: 3_500 },
    structure: { ...nonFictionStructure, glossaryMinTerms: 3 },
    judges: [
      { judgeKey: "J3-exactitude", active: true, threshold: 9.5, blocking: true },
      { judgeKey: "J2-anti-jargon", active: true, threshold: 7.5 },
    ],
  }),

  // ----------------------------------------------------------------------- prompts
  mold("prompts", "Livre de prompts", {
    // « Catalogue structuré par cas d'usage — chaque prompt = un artefact TESTÉ » (L.3).
    wordsPerChapter: { min: 1_200, max: 2_000 },
    // Un catalogue par cas d'usage : chaque fiche est autonome par construction.
    structure: {
      ...nonFictionStructure,
      requiresAction: true,
      allowsCrossChapterTension: false,
    },
    templates: [
      { key: "P1-fiche-artefact", phase: "moule", description: "Fiche complète d'un prompt" },
      { key: "P2-cas-de-test", phase: "moule", description: "Cas d'entrée pour le banc d'essai" },
      { key: "P3-variantes", phase: "moule", description: "Variantes du prompt" },
      { key: "P4-erreurs-classiques", phase: "moule", description: "Erreurs classiques" },
    ],
    fabrication: { artifactCards: true, exerciseBoxes: false },
    artifactBench: true,
    judges: [{ judgeKey: "J16-banc-essai", active: true, blocking: true }],
  }),

  // ------------------------------------------------------------------------ skills
  mold("skills", "Livre de skills", {
    wordsPerChapter: { min: 1_400, max: 2_200 },
    // Un skill se consulte seul, comme une fiche de prompt.
    structure: {
      ...nonFictionStructure,
      requiresAction: true,
      allowsCrossChapterTension: false,
    },
    templates: [
      { key: "K1-fiche-skill", phase: "moule", description: "Fiche complète d'un skill" },
      { key: "K2-scenario-test", phase: "moule", description: "Scénario de déclenchement" },
    ],
    fabrication: { artifactCards: true, exerciseBoxes: false },
    artifactBench: true,
    judges: [{ judgeKey: "J16-banc-essai", active: true, blocking: true }],
  }),

  // --------------------------------------------------------------- automatisations
  mold("automatisations", "Idées d'automatisation", {
    // « Chaque idée = problème, solution, outils actuels, difficulté, gain estimé —
    //   faisabilité VÉRIFIÉE » (annexe 99 L.2 et L.3).
    wordsPerChapter: { min: 1_000, max: 1_800 },
    // Une idée d'automatisation vaut pour elle-même : on en pioche une, pas un feuilleton.
    structure: {
      ...nonFictionStructure,
      requiresAction: true,
      allowsCrossChapterTension: false,
    },
    templates: [
      { key: "N1-fiche-idee", phase: "moule", description: "Problème, solution, outils, gain" },
      { key: "N2-verif-faisabilite", phase: "moule", description: "Vérification de faisabilité" },
    ],
    fabrication: { artifactCards: true, exerciseBoxes: false },
    artifactBench: true,
  }),

  // --------------------------------------------------------------------- workbook
  mold("workbook", "Workbook / cahier d'exercices", {
    // « Ratio exercices/théorie inversé, progression pédagogique, corrigés ».
    wordsPerChapter: { min: 900, max: 1_600 },
    // Nuance assumée : le workbook a bien une PROGRESSION pédagogique, mais l'exercice 7
    // s'énonce et se corrige entièrement chez lui. Ce qui se reporte, c'est la difficulté,
    // pas une question laissée en suspens.
    structure: {
      ...nonFictionStructure,
      requiresAction: true,
      allowsCrossChapterTension: false,
    },
    templates: [
      { key: "X1-exercice", phase: "moule", description: "Énoncé d'exercice progressif" },
      { key: "X2-corrige", phase: "moule", description: "Corrigé commenté" },
    ],
    visualsPerWords: 900,
    fabrication: { artifactCards: false, exerciseBoxes: true },
  }),

  // ---------------------------------------------------------------------- fiction
  mold("fiction", "Roman / fiction", {
    // docs/09 §4 : ni « À retenir » ni lexique ; docs/08 §1 : J-F1..J-F5 remplacent
    // J1/J3/J14. Structure prête, calibration différée (docs/01 §2).
    fiction: true,
    wordsPerChapter: { min: 1_800, max: 3_500 },
    visualsPerWords: 100_000, // quasi aucun visuel dans un roman
    maxVisuals: 2,
    structure: {
      items: [
        { kind: "preambule", presence: "optional", notes: "prologue optionnel (docs/09 §4)" },
        { kind: "chapitre", presence: "required" },
        {
          kind: "annexe",
          presence: "optional",
          notes: "note d'auteur finale, teaser du tome suivant",
        },
      ],
      requiresARetenir: false,
      requiresAction: false,
      glossaryMinTerms: 0,
      // Un roman EST une boucle ouverte : la question posée au premier chapitre ne se
      // referme qu'au dernier. C'est le seul moule où ce drapeau n'est pas discutable.
      allowsCrossChapterTension: true,
    },
    judges: [
      { judgeKey: "J1-enfant", active: false },
      { judgeKey: "J3-exactitude", active: false },
      { judgeKey: "J14-transformation", active: false },
      { judgeKey: "J-F1-intrigue", active: true, blocking: true },
      { judgeKey: "J-F2-personnages", active: true, blocking: true },
      { judgeKey: "J-F3-continuite", active: true, blocking: true },
      { judgeKey: "J-F4-emotion", active: true, blocking: true },
      { judgeKey: "J-F5-prose", active: true, blocking: true },
    ],
  }),
];
