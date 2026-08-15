/**
 * VÉRIF-PROMPTS — niveau 2, le juge des prompts (docs/07 §4).
 *
 * « UN appel pour l'ensemble : reçoit les 57 prompts compilés + la Carte d'Identité et
 * vérifie les contradictions entre prompts, l'oubli d'une exigence du livre, les dérives
 * par rapport au contrat. Sortie : liste de corrections appliquées automatiquement par
 * recompilation ciblée (1 BOUCLE), puis rapport visible dans l'UI. »
 *
 * Deux points structurent ce module :
 *
 * 1. **Un seul appel pour les 57.** Un appel par prompt coûterait 57 fois plus de quota
 *    pour trouver moins : les contradictions ne se voient QUE d'un prompt à l'autre.
 * 2. **Une seule boucle de correction.** docs/07 §4 le dit, et docs/05 §4 l'exige plus
 *    largement — « interdiction absolue de boucler stupidement ». Un juge qui rejugerait
 *    sans fin ses propres corrections consommerait le quota du livre avant de l'écrire.
 */

import { z } from "zod";
import type { LlmGateway } from "@bookforge/llm";

/** Gravité d'une remarque. Seule `bloquante` empêche le lancement du run. */
export const PROMPT_FINDING_SEVERITIES = ["bloquante", "importante", "mineure"] as const;

export const promptFindingSchema = z
  .object({
    /** Clés concernées — une contradiction en implique au moins deux. */
    promptKeys: z.array(z.string().min(1)).min(1),
    severity: z.enum(PROMPT_FINDING_SEVERITIES),
    /** Ce qui ne va pas, en une phrase lisible par un humain. */
    issue: z.string().min(1),
    /** Correction proposée, appliquée par recompilation ciblée. */
    fix: z.string().min(1),
  })
  .strict();

export const promptJudgeReportSchema = z
  .object({
    findings: z.array(promptFindingSchema).default([]),
    /** Synthèse affichée dans l'onglet Prompts du livre. */
    summary: z.string().default(""),
  })
  .strict();

export type PromptFinding = z.output<typeof promptFindingSchema>;
export type PromptJudgeReport = z.output<typeof promptJudgeReportSchema>;

export const PROMPT_JUDGE_KEY = "verif-prompts-juge";

export interface PromptJudgeInput {
  /** Prompts compilés du livre — les 57 en production. */
  prompts: readonly { key: string; content: string }[];
  /** Carte d'Identité du livre, contre laquelle les exigences sont vérifiées. */
  identityCard: string;
  /** Exigences explicites à retrouver : public, nombre de mots, narration choisie. */
  requirements: readonly string[];
  /**
   * Les variables que le MOULE tranche, RÉSOLUES pour ce livre.
   *
   * Sans elles, le juge lit les gabarits avec leurs `{{marqueurs}}` intacts : il voit une
   * spécialisation qui pose une règle ferme (« INTERDIT de terminer un chapitre sans bloc
   * Action ») en face d'un gabarit qui la rend conditionnelle (« pose {{action}} SI la
   * politique reçue le demande ») et conclut à une contradiction. C'est pourtant très
   * exactement ce qu'une spécialisation doit FAIRE — résoudre le conditionnel pour ce
   * livre-ci.
   *
   * Mesuré le 2026-08-15 : « Le Second » passe au moule `guide`, dont `requiresAction` vaut
   * vrai. S2 spécialise donc juste, le juge refuse en bloc, et le run meurt à sa quatrième
   * étape sur un conflit qui n'existe pas (D-115).
   */
  resolvedPolicies?: readonly { name: string; value: string }[];
}

/**
 * Construit le prompt du juge. Il est écrit ici plutôt que dans un gabarit `.md` parce
 * qu'il ne fait pas partie des 57 : ceux-ci écrivent le livre, celui-ci les inspecte.
 * L'ajouter au catalogue fausserait le référentiel, qui est LE compte unique du projet.
 */
/**
 * Le bloc qui dit au juge ce que valent RÉELLEMENT les variables tranchées par le moule.
 *
 * Il porte aussi la consigne de lecture qui va avec, et c'est elle qui compte : sans elle,
 * donner les valeurs ne suffirait pas — le juge continuerait de comparer une spécialisation
 * ferme à un gabarit conditionnel et d'y voir un désaccord.
 */
function politiquesResolues(
  politiques: readonly { name: string; value: string }[] | undefined,
): string[] {
  if (politiques === undefined || politiques.length === 0) return [];
  return [
    "POLITIQUES DU LIVRE — ce que valent, POUR CE LIVRE, les variables que les gabarits",
    "laissent conditionnelles. Les gabarits sont écrits pour les neuf moules ; la",
    "spécialisation, elle, tranche pour celui-ci :",
    ...politiques.map((politique) => `- {{${politique.name}}} = ${politique.value}`),
    "",
    "CE QUI N'EST DONC PAS UNE CONTRADICTION : une spécialisation qui transforme l'une de",
    "ces variables en règle ferme (« INTERDIT de terminer un chapitre sans bloc Action »)",
    "alors que son gabarit la formule au conditionnel (« pose la balise SI la politique",
    "reçue le demande »). C'est le travail de la spécialisation, et les deux DISENT LA MÊME",
    "CHOSE dès lors que la règle ferme s'accorde à la valeur ci-dessus. Ne signale un",
    "conflit que si une spécialisation CONTREDIT une de ces valeurs — pas si elle la",
    "précise. Ne raisonne jamais sur une politique hypothétique : elles sont toutes ici.",
    "",
  ];
}

export function buildJudgePrompt(input: PromptJudgeInput): string {
  const prompts = input.prompts
    .map((prompt) => `### ${prompt.key}\n${prompt.content}`)
    .join("\n\n---\n\n");

  return [
    "RÔLE : tu inspectes un jeu de prompts avant qu'il n'écrive un livre entier.",
    "",
    "CONTEXTE — Carte d'Identité du livre :",
    input.identityCard,
    "",
    "Exigences du livre qui DOIVENT se retrouver dans les prompts :",
    ...input.requirements.map((requirement) => `- ${requirement}`),
    "",
    ...politiquesResolues(input.resolvedPolicies),
    "RÈGLES — cherche exactement trois choses, et rien d'autre :",
    "1. CONTRADICTIONS entre prompts (ex. la consigne de ton de E3 contredit celle de E1).",
    "2. OUBLIS : une exigence ci-dessus qu'aucun prompt ne porte.",
    "3. DÉRIVES : un prompt qui promet autre chose que ce que son rôle annonce.",
    "",
    "N'invente pas de reproche : un jeu de prompts sain rend une liste vide.",
    "Ne réécris pas les prompts ; décris la correction minimale, prompt par prompt.",
    "",
    "FORMAT DE SORTIE : un objet JSON",
    '{"findings":[{"promptKeys":["E3"],"severity":"bloquante|importante|mineure","issue":"…","fix":"…"}],"summary":"…"}',
    "",
    "AUTO-VÉRIFICATIONS avant de répondre :",
    "- chaque `promptKeys` cite des clés réellement présentes ci-dessous ;",
    "- une contradiction cite AU MOINS DEUX clés ;",
    "- `severity: bloquante` est réservé à ce qui rendrait le livre non conforme à sa Carte d'Identité.",
    "",
    "PROMPTS COMPILÉS :",
    "",
    prompts,
  ].join("\n");
}

export interface JudgeResult {
  ok: boolean;
  report?: PromptJudgeReport;
  /** Clés à recompiler — celles que le juge a jugées corrigibles. */
  toRecompile: string[];
  error?: string;
}

/**
 * Fait juger le jeu de prompts. Rend un résultat explicite plutôt que de lever : le DAG
 * doit pouvoir distinguer « le juge a trouvé des défauts » de « le juge n'a pas pu se
 * prononcer », et ne bloquer le run que dans le premier cas.
 */
export async function judgePrompts(
  gateway: LlmGateway,
  input: PromptJudgeInput,
  meta: { runId?: string; stepKey?: string } = {},
): Promise<JudgeResult> {
  const result = await gateway.run<PromptJudgeReport>({
    promptKey: PROMPT_JUDGE_KEY,
    compiled: buildJudgePrompt(input),
    // `opus` : c'est un travail de cohérence sur un très gros contexte, exactement ce que
    // docs/05 §3 range du côté des juges de fond.
    model: "opus",
    outputSchema: promptJudgeReportSchema,
    meta: { ...meta, context: "VÉRIF-PROMPTS niveau 2 — juge des prompts" },
  });

  if (!result.ok) {
    return {
      ok: false,
      toRecompile: [],
      error: `${result.failure.kind} — ${result.failure.message}`,
    };
  }

  const report = result.data;
  const connues = new Set(input.prompts.map((prompt) => prompt.key));
  // Le juge peut citer une clé qui n'existe pas : la recompiler serait une erreur, et lui
  // faire confiance sans vérifier laisserait une correction partir dans le vide.
  const toRecompile = [
    ...new Set(
      report.findings.flatMap((finding) => finding.promptKeys).filter((key) => connues.has(key)),
    ),
  ];

  return {
    ok: !report.findings.some((finding) => finding.severity === "bloquante"),
    report,
    toRecompile,
  };
}
