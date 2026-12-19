/**
 * Seeds IDEMPOTENTS (docs/17 lot 1 : « seeds idempotents (moules, juges, profils,
 * gabarits vides) » ; docs/04 §3 : « toute migration régénère les seeds idempotents »).
 *
 * Contenu exigé par docs/03 §3 : 9 moules, 46 grilles de juges ((17 + 5 + J18, D-090) × 2 langues),
 * 3 profils de narration, 1 persona d'exemple, les 57 gabarits de prompts — auxquels
 * s'ajoutent, depuis docs/10 §4, « les gabarits de moule […] déclarés par la config du
 * moule qui les possède ». Le compte écrit en base est donc « 57 + somme des gabarits
 * déclarés par les moules seedés », CALCULÉ depuis les configs.
 *
 * Le texte des gabarits n'est plus un placeholder : « chaque gabarit est un fichier source
 * dans `packages/prompts/templates/<phase>/<key>.md` (le seed les charge en base) »
 * (docs/07 §1). Ce qui n'est pas sur disque est écrit en placeholder EXPLICITE et remonté
 * dans le `SeedReport` — une absence n'est jamais un succès silencieux.
 *
 * Idempotence : tout passe par `upsert` sur la clé naturelle. Rejouer les seeds ne crée
 * aucun doublon et ne perd aucune donnée utilisateur.
 */

import type { PrismaClient } from "@prisma/client";
import { JUDGE_SEEDS } from "./seed/judges";
import { MOLD_SEEDS } from "./seed/molds";
import { NARRATION_SEEDS } from "./seed/narration";
import { PERSONA_SEEDS } from "./seed/persona";
import {
  CORE_PROMPT_COUNT,
  EMPTY_TEMPLATE_MARKER,
  MOLD_PROMPT_TEMPLATE_SEEDS,
  PROMPT_TEMPLATE_SEEDS,
  SEEDED_TEMPLATE_VERSION,
  declaredPromptTemplates,
  expectedPromptTemplateCount,
  resolvePromptTemplates,
  unknownOutputSchemaRefs,
} from "./seed/prompts";

export { JUDGE_SEEDS, MOLD_SEEDS, NARRATION_SEEDS, PERSONA_SEEDS, PROMPT_TEMPLATE_SEEDS };
export { CORE_PROMPT_COUNT, EMPTY_TEMPLATE_MARKER, MOLD_PROMPT_TEMPLATE_SEEDS };
export { SEEDED_TEMPLATE_VERSION, declaredPromptTemplates, expectedPromptTemplateCount };
export { resolvePromptTemplates, unknownOutputSchemaRefs };
export type {
  DeclaredPromptTemplate,
  MoldPromptTemplateSeed,
  PromptOutputSchemaRef,
  PromptTemplateOrigin,
  ResolvedPromptCatalogue,
  ResolvedPromptTemplate,
} from "./seed/prompts";

export interface SeedReport {
  molds: number;
  judges: number;
  narrationProfiles: number;
  personas: number;
  /** Total écrit en base : gabarits cœur + gabarits de moule. */
  promptTemplates: number;
  /** Les 57 du catalogue cœur (docs/07 §1). */
  corePromptTemplates: number;
  /** Ceux que les configs de moules déclarent (docs/10 §4). */
  moldPromptTemplates: number;
  /**
   * Clés dont le fichier `.md` MANQUE : un placeholder a été posé. Le champ existe pour
   * que l'appelant puisse le dire à voix haute ; il n'est jamais vide « par hasard ».
   */
  missingTemplates: readonly string[];
  /**
   * Anomalies non bloquantes du référentiel de gabarits : en-tête qui contredit le
   * référentiel, fichier que personne ne déclare. Signalées, jamais tues.
   */
  templateWarnings: readonly string[];
}

export interface RunSeedsOptions {
  /** Racine des gabarits ; paramétrable pour les tests, jamais en production. */
  templatesRoot?: string;
  /**
   * Où sont dites les anomalies. Le défaut écrit sur `stderr` : le seed est lancé par un
   * CLI et par les migrations, et une absence découverte ici doit être VUE même si
   * l'appelant ne lit pas le rapport rendu.
   */
  onWarning?: (message: string) => void;
}

function defaultWarning(message: string): void {
  process.stderr.write(`  ⚠ seeds : ${message}\n`);
}

/**
 * Applique tous les seeds. Rejouable à volonté.
 *
 * @param prisma client Prisma déjà connecté
 * @param options racine des gabarits et canal d'avertissement
 */
export async function runSeeds(
  prisma: PrismaClient,
  options: RunSeedsOptions = {},
): Promise<SeedReport> {
  const warn = options.onWarning ?? defaultWarning;

  // --------------------------------------------------------------------- moules
  for (const mold of MOLD_SEEDS) {
    await prisma.mold.upsert({
      where: { key: mold.key },
      // La config d'un moule est de la donnée versionnée avec le code : on la remet à
      // jour à chaque seed, c'est le comportement voulu (docs/10 §4 : « ajouter un
      // moule = ajouter un fichier de config »).
      update: { name: mold.name, config: mold.config },
      create: { key: mold.key, name: mold.name, config: mold.config },
    });
  }

  // ---------------------------------------------------------------------- juges
  for (const judge of JUDGE_SEEDS) {
    await prisma.judgeDefinition.upsert({
      where: {
        key_language_version: {
          key: judge.key,
          language: judge.language,
          version: judge.version,
        },
      },
      update: { name: judge.name, rubric: judge.rubric, blocking: judge.blocking },
      create: {
        key: judge.key,
        language: judge.language,
        name: judge.name,
        rubric: judge.rubric,
        blocking: judge.blocking,
        version: judge.version,
      },
    });
  }

  // --------------------------------------------------------- profils de narration
  for (const profile of NARRATION_SEEDS) {
    await prisma.narrationProfile.upsert({
      where: { name: profile.name },
      update: { mechanics: profile.mechanics, inspiredBy: profile.inspiredBy ?? null },
      create: {
        name: profile.name,
        inspiredBy: profile.inspiredBy ?? null,
        mechanics: profile.mechanics,
      },
    });
  }

  // -------------------------------------------------------------------- personas
  for (const persona of PERSONA_SEEDS) {
    await prisma.authorPersona.upsert({
      where: { penName: persona.penName },
      // Le persona d'exemple appartient à Will dès qu'il l'a modifié : on ne réécrit
      // que ce qui est absent, jamais ce qu'il a édité (`create` seulement).
      //
      // `penName` est réaffecté à SA PROPRE VALEUR, et ce n'est pas un artifice décoratif :
      // un `update: {}` ne donne aucune clause `SET` à Prisma, qui ne peut alors pas
      // produire un `INSERT … ON CONFLICT DO UPDATE` et dégrade l'appel en
      // lecture-puis-écriture NON ATOMIQUE. Deux `runSeeds` concurrents perdaient la course
      // et l'un des deux mourait sur « Unique constraint failed on the fields: (penName) » —
      // un gate rouge par intermittence, pire qu'un échec franc (docs/17 lot 1 : « seeds
      // REJOUABLES »). Écrire la clé sur elle-même rend l'upsert atomique sans toucher à
      // une seule donnée appartenant à Will.
      update: { penName: persona.penName },
      create: {
        penName: persona.penName,
        bio: persona.bio,
        styleGuide: persona.styleGuide,
        sampleTexts: persona.sampleTexts,
      },
    });
  }

  // ------------------------------------------------------- gabarits de prompts
  //
  // CE QUE LE SEED POSSÈDE, ET CE QU'IL NE TOUCHE PAS (docs/07 §5).
  //
  // « Toute édition d'un gabarit maître crée une version ; les runs en cours gardent la
  // leur. » Le modèle Prisma `PromptTemplate` n'a donc AUCUN champ `editedByUser` — ce
  // champ existe sur `CompiledPrompt`, pas ici : côté gabarit maître, c'est le NUMÉRO DE
  // VERSION qui sépare le dépôt de l'utilisateur. La version 1 est celle du dépôt : elle
  // est rétablie depuis le disque à chaque seed, comme le nom d'un moule ou la grille d'un
  // juge. Toute version supérieure est une édition de Will : le seed ne la lit ni ne
  // l'écrit, jamais.
  //
  // Conséquence assumée : éditer la version 1 EN PLACE (au lieu d'en créer une nouvelle,
  // ce que docs/07 §5 impose) serait écrasé au seed suivant. C'est le prix d'un
  // référentiel réellement versionné avec le code, et c'est la seule lecture qui
  // n'invente pas de colonne absente du schéma.
  const catalogue = resolvePromptTemplates(options.templatesRoot);
  const deadRefs = unknownOutputSchemaRefs(catalogue);

  for (const message of catalogue.divergences) warn(message);
  if (deadRefs.length > 0) {
    warn(
      `schéma(s) de sortie référencé(s) mais introuvable(s) dans ` +
        `packages/shared/schemas/prompts/ — VÉRIF-PROMPTS niveau 1 les refusera ` +
        `(docs/07 §2, §4) : ${deadRefs.join(", ")}`,
    );
  }
  for (const key of catalogue.orphanKeys) {
    warn(
      `gabarit « ${key} » présent sur disque mais déclaré par aucun moule ni par le ` +
        `catalogue cœur : il ne sera JAMAIS seedé (docs/10 §4).`,
    );
  }
  if (catalogue.missingKeys.length > 0) {
    warn(
      `${catalogue.missingKeys.length} gabarit(s) sans fichier .md — placeholder posé : ` +
        catalogue.missingKeys.join(", "),
    );
  }

  for (const template of catalogue.templates) {
    // Un gabarit ABSENT du disque ne doit rien écraser : si la base porte déjà un texte
    // (seedé quand le fichier existait, ou restauré d'une sauvegarde), le remplacer par un
    // placeholder détruirait du contenu au nom d'un fichier manquant. On ne met alors à
    // jour que les métadonnées de référentiel.
    const update = template.missing
      ? { phase: template.phase, model: template.model }
      : {
          phase: template.phase,
          model: template.model,
          template: template.template,
          outputSchema: template.outputSchema,
          active: true,
        };

    await prisma.promptTemplate.upsert({
      where: { key_version: { key: template.key, version: template.version } },
      update,
      create: {
        key: template.key,
        version: template.version,
        phase: template.phase,
        model: template.model,
        template: template.template,
        outputSchema: template.outputSchema,
        active: true,
      },
    });
  }

  const corePromptTemplates = catalogue.templates.filter((t) => t.origin === "coeur").length;
  const moldPromptTemplates = catalogue.templates.filter((t) => t.origin === "moule").length;

  return {
    molds: MOLD_SEEDS.length,
    judges: JUDGE_SEEDS.length,
    narrationProfiles: NARRATION_SEEDS.length,
    personas: PERSONA_SEEDS.length,
    promptTemplates: catalogue.templates.length,
    corePromptTemplates,
    moldPromptTemplates,
    missingTemplates: catalogue.missingKeys,
    templateWarnings: [
      ...catalogue.divergences,
      ...deadRefs.map((ref) => `schéma de sortie introuvable : ${ref}`),
      ...catalogue.orphanKeys.map((key) => `gabarit orphelin sur disque : ${key}`),
    ],
  };
}

/**
 * Contrôles de cohérence du référentiel, vérifiés par les tests ET au lancement du seed :
 * un décompte faux se voit tout de suite, pas trois lots plus tard.
 *
 * Ce qui est ici BLOQUE le seed (`seed-cli` sort en 1). Ce qui relève d'un fichier pas
 * encore écrit — un gabarit absent — n'y figure pas : c'est un avertissement du
 * `SeedReport`, parce qu'un référentiel incomplet reste seedable tant qu'il le dit.
 */
export function checkSeedInvariants(): string[] {
  const problems: string[] = [];

  if (PROMPT_TEMPLATE_SEEDS.length !== CORE_PROMPT_COUNT) {
    problems.push(
      `Le catalogue doit compter ${CORE_PROMPT_COUNT} gabarits (docs/07 §1), ` +
        `${PROMPT_TEMPLATE_SEEDS.length} déclarés.`,
    );
  }
  if (MOLD_SEEDS.length !== 9) {
    problems.push(`9 moules attendus (docs/03 §3), ${MOLD_SEEDS.length} déclarés.`);
  }
  if (JUDGE_SEEDS.length !== 56) {
    problems.push(
      `56 définitions de juges attendues — (17 + 5 fiction + J18-maquette + 5 clarté) × 2 langues (docs/03 §3, docs/08 §1, D-090), ` +
        `${JUDGE_SEEDS.length} déclarées.`,
    );
  }
  if (NARRATION_SEEDS.length !== 5) {
    problems.push(`5 profils de narration attendus (docs/03 §3), ${NARRATION_SEEDS.length}.`);
  }
  if (PERSONA_SEEDS.length !== 1) {
    problems.push(`1 persona d'exemple attendu (docs/03 §3), ${PERSONA_SEEDS.length}.`);
  }

  const duplicateTemplates = findDuplicates(PROMPT_TEMPLATE_SEEDS.map((t) => t.key));
  if (duplicateTemplates.length > 0) {
    problems.push(`Clés de gabarits en double : ${duplicateTemplates.join(", ")}`);
  }
  const duplicateJudges = findDuplicates(JUDGE_SEEDS.map((j) => `${j.key}:${j.language}`));
  if (duplicateJudges.length > 0) {
    problems.push(`Définitions de juges en double : ${duplicateJudges.join(", ")}`);
  }
  const duplicateMolds = findDuplicates(MOLD_SEEDS.map((m) => m.key));
  if (duplicateMolds.length > 0) {
    problems.push(`Clés de moules en double : ${duplicateMolds.join(", ")}`);
  }

  // ------------------------------------------- gabarits de moule (docs/10 §4)
  //
  // Deux collisions rendraient le comptage « 57 + somme des gabarits déclarés » faux SANS
  // qu'aucun test de nombre ne s'en aperçoive, parce que `upsert` écrase silencieusement
  // sur la clé : deux moules revendiquant la même clé n'écriraient qu'UNE ligne, et un
  // gabarit de moule homonyme d'un des 57 réécrirait un prompt du catalogue cœur.
  const duplicateMoldTemplates = findDuplicates(MOLD_PROMPT_TEMPLATE_SEEDS.map((t) => t.key));
  if (duplicateMoldTemplates.length > 0) {
    problems.push(
      `Clés de gabarits de moule en double, toutes configs confondues : ` +
        `${duplicateMoldTemplates.join(", ")}`,
    );
  }
  const coreKeys = new Set(PROMPT_TEMPLATE_SEEDS.map((t) => t.key));
  const collisions = MOLD_PROMPT_TEMPLATE_SEEDS.filter((t) => coreKeys.has(t.key));
  if (collisions.length > 0) {
    problems.push(
      `Gabarits de moule en collision avec le catalogue cœur : ` +
        collisions.map((t) => `${t.key} (moule ${t.moldKey})`).join(", "),
    );
  }
  const wrongPhase = MOLD_PROMPT_TEMPLATE_SEEDS.filter((t) => t.phase !== "moule");
  if (wrongPhase.length > 0) {
    problems.push(
      `Gabarits de moule hors phase « moule » (docs/10 §4) : ` +
        wrongPhase.map((t) => `${t.key} → ${t.phase}`).join(", "),
    );
  }

  const declared = declaredPromptTemplates();
  if (declared.length !== expectedPromptTemplateCount()) {
    problems.push(
      `Le seed doit écrire ${expectedPromptTemplateCount()} gabarits ` +
        `(57 + ${MOLD_PROMPT_TEMPLATE_SEEDS.length} déclarés par les moules, docs/10 §4), ` +
        `${declared.length} résolus.`,
    );
  }

  // ------------------------------------------------- confrontation avec le disque
  //
  // `resolvePromptTemplates` LÈVE sur un gabarit illisible. Ici on veut un diagnostic, pas
  // une trace d'exception : `seed-cli` doit pouvoir dire QUOI est cassé.
  try {
    const catalogue = resolvePromptTemplates();

    if (catalogue.orphanKeys.length > 0) {
      problems.push(
        `Gabarits présents sur disque mais déclarés nulle part — ils ne seront jamais ` +
          `seedés (docs/10 §4) : ${catalogue.orphanKeys.join(", ")}`,
      );
    }
    // Un `$ref` mort n'est PAS bloqué ici : docs/07 §4 confie ce refus à VÉRIF-PROMPTS
    // niveau 1 (« schéma de sortie référencé existant », `packages/prompts/linter.ts`),
    // juste avant la génération. Le seed, lui, charge — et le DIT (`templateWarnings`).
    // Refuser de seeder ici rendrait la base inutilisable pour un nom de schéma manquant,
    // là où le pipeline sait déjà s'arrêter au bon endroit.
  } catch (error) {
    problems.push(
      `Lecture des gabarits impossible : ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  return problems;
}

function findDuplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates];
}
