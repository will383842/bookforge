/**
 * Seeds IDEMPOTENTS (docs/17 lot 1 : « seeds idempotents (moules, juges, profils,
 * gabarits vides) » ; docs/04 §3 : « toute migration régénère les seeds idempotents »).
 *
 * Contenu exigé par docs/03 §3 : 9 moules, 44 grilles de juges ((17 + 5) × 2 langues),
 * 3 profils de narration, 1 persona d'exemple, les 57 gabarits de prompts.
 *
 * Idempotence : tout passe par `upsert` sur la clé naturelle. Rejouer les seeds ne crée
 * aucun doublon et ne perd aucune donnée utilisateur — en particulier, un gabarit dont
 * le TEXTE a déjà été rédigé (lot 3) n'est jamais réécrit par ce seed « vide ».
 */

import type { PrismaClient } from "@prisma/client";
import { JUDGE_SEEDS } from "./seed/judges";
import { MOLD_SEEDS } from "./seed/molds";
import { NARRATION_SEEDS } from "./seed/narration";
import { PERSONA_SEEDS } from "./seed/persona";
import { CORE_PROMPT_COUNT, PROMPT_TEMPLATE_SEEDS } from "./seed/prompts";

export { JUDGE_SEEDS, MOLD_SEEDS, NARRATION_SEEDS, PERSONA_SEEDS, PROMPT_TEMPLATE_SEEDS };
export { CORE_PROMPT_COUNT };

export interface SeedReport {
  molds: number;
  judges: number;
  narrationProfiles: number;
  personas: number;
  promptTemplates: number;
}

/** Placeholder explicite d'un gabarit non encore rédigé (lot 3, docs/07 §3). */
export const EMPTY_TEMPLATE_MARKER = "<!-- gabarit non rédigé : voir docs/07 §3 (lot 3) -->";

/**
 * Applique tous les seeds. Rejouable à volonté.
 *
 * @param prisma client Prisma déjà connecté
 */
export async function runSeeds(prisma: PrismaClient): Promise<SeedReport> {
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
  for (const template of PROMPT_TEMPLATE_SEEDS) {
    await prisma.promptTemplate.upsert({
      where: { key_version: { key: template.key, version: 1 } },
      // Ne JAMAIS écraser un gabarit rédigé (lot 3) ni une édition de Will (docs/07 §5) :
      // on ne met à jour que les métadonnées de référentiel, jamais le texte.
      update: { phase: template.phase, model: template.model },
      create: {
        key: template.key,
        version: 1,
        phase: template.phase,
        model: template.model,
        template: `${EMPTY_TEMPLATE_MARKER}\n\nRôle : ${template.role}\n`,
        outputSchema: {},
        active: true,
      },
    });
  }

  return {
    molds: MOLD_SEEDS.length,
    judges: JUDGE_SEEDS.length,
    narrationProfiles: NARRATION_SEEDS.length,
    personas: PERSONA_SEEDS.length,
    promptTemplates: PROMPT_TEMPLATE_SEEDS.length,
  };
}

/**
 * Contrôles de cohérence du référentiel, vérifiés par les tests ET au lancement du seed :
 * un décompte faux se voit tout de suite, pas trois lots plus tard.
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
  if (JUDGE_SEEDS.length !== 44) {
    problems.push(
      `44 définitions de juges attendues — (17 + 5) × 2 langues (docs/03 §3, docs/08 §1), ` +
        `${JUDGE_SEEDS.length} déclarées.`,
    );
  }
  if (NARRATION_SEEDS.length !== 3) {
    problems.push(`3 profils de narration attendus (docs/03 §3), ${NARRATION_SEEDS.length}.`);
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
