/**
 * J18 — LE JUGE DE MAQUETTE (D-090, demandé par Will après D-087).
 *
 * Il REGARDE des pages intérieures du PDF paginé — ouverture de chapitre, sommaire, page
 * courante, page à figure — capturées par `renderPrintPdf` sur le DOM que Paged.js vient
 * de composer, et rend un verdict de maquettiste : gris typographique, hiérarchie,
 * ouvertures. Multimodal, sur le motif de J11 (`visuals.ts`).
 *
 * NON BLOQUANT par doctrine (docs/08 §2.3) : un juge jamais étalonné ne gèle pas un
 * livre. Son verdict est TRACÉ — l'écran Qualité le montre, l'humain le lit — et les
 * contrôles mécaniques de D-087 restent la défense bloquante. Deux issues seulement :
 * le quota ferme (le run se met en pause, comme partout), ou le verdict s'enregistre.
 * Toute autre défaillance du juge est déclarée en journal et n'arrête RIEN : la
 * fabrication a déjà prouvé son PDF.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getPaths, DEFAULT_JUDGE_THRESHOLD, errorMessage, BookForgeError } from "@bookforge/shared";
import { compilePrompt } from "@bookforge/prompts";
import { resolveVariables, type RunContext } from "./context";
import { erreurQuota } from "./arret-argent";
import { cleMaquetteDeLangue } from "./cles-etapes";
import { exigerPromptConforme, specialiser, type ExecutorDeps } from "./execute";

export interface ApercuMaquette {
  role: string;
  png: Buffer;
}

/** J18 suit le seuil commun, surchargeable par le moule comme tout juge (docs/08 §1). */
export function seuilJ18(ctx: RunContext): number {
  return (
    ctx.mold.judges.find((juge) => juge.judgeKey === "J18-maquette")?.threshold ??
    DEFAULT_JUDGE_THRESHOLD
  );
}

/** Écrit les aperçus sous `assets/<livre>/maquette/<locale>/` et rend leurs chemins. */
export function ecrireApercus(
  bookId: string,
  locale: string,
  apercus: readonly ApercuMaquette[],
): string[] {
  const dossier = join(getPaths().bookAssets(bookId), "maquette", locale);
  mkdirSync(dossier, { recursive: true });
  const chemins: string[] = [];
  for (const apercu of apercus) {
    const chemin = join(dossier, `${apercu.role}.png`);
    writeFileSync(chemin, apercu.png);
    chemins.push(chemin);
  }
  return chemins;
}

/**
 * Compile J18, l'appelle avec les pages jointes, enregistre le verdict.
 *
 * Rend `true` si un verdict a été enregistré. `LLM_QUOTA_REACHED` remonte — c'est la seule
 * erreur que la fabrication doit voir ; le reste est journalisé et avalé par l'appelant.
 */
export async function jugerMaquette(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  locale: string,
  apercus: readonly ApercuMaquette[],
): Promise<boolean> {
  if (apercus.length === 0) {
    deps.log.warn({ runId, locale }, "J18 : aucun aperçu capturé — pas de verdict");
    return false;
  }
  const template = deps.templates.get("J18-juge-maquette");
  if (template === undefined) {
    deps.log.warn({ runId, locale }, "J18 : gabarit absent du catalogue — pas de verdict");
    return false;
  }
  const chemins = ecrireApercus(ctx.bookId, locale, apercus);

  const { PROMPT_OUTPUT_SCHEMAS } = await import("@bookforge/shared");
  const schema = PROMPT_OUTPUT_SCHEMAS[template.outputSchema];
  if (schema === undefined) {
    throw new BookForgeError("CONFIG_INVALID", "Schéma de sortie introuvable pour J18.", {});
  }
  const roles = apercus.map((apercu) => apercu.role).join(", ");
  const values = {
    ...resolveVariables(
      template.variables.filter((nom) => !["locale", "threshold", "pagesDecrites"].includes(nom)),
      ctx,
    ),
    locale,
    threshold: String(seuilJ18(ctx)),
    pagesDecrites: roles,
  };
  const compiled = specialiser(compilePrompt(template, { values }), ctx.outputs.get("S2"));
  const stepKey = cleMaquetteDeLangue(locale);
  exigerPromptConforme(template, compiled, stepKey);

  const result = await deps.gateway.run({
    promptKey: "J18-juge-maquette",
    compiled: compiled.content,
    model: template.model,
    outputSchema: schema,
    attachments: chemins.map((chemin) => ({ type: "image", path: chemin }) as const),
    meta: { runId, stepKey, context: `Juge de maquette — ${stepKey}` },
    priority: "background",
  });
  if (!result.ok) {
    if (result.failure.kind === "quota_exhausted") {
      throw erreurQuota(`Quota atteint pendant ${stepKey}.`, { stepKey }, result.failure);
    }
    deps.log.warn(
      { runId, locale, cause: result.failure.message },
      "J18 : verdict non rendu — la fabrication continue (juge non bloquant)",
    );
    return false;
  }

  const verdict = result.data as { overall: number; passed: boolean; charges: unknown };
  await deps.prisma.verdict.create({
    data: {
      runId,
      judgeKey: "J18-maquette",
      language: locale,
      targetType: "book",
      targetId: `maquette:${locale}`,
      loop: 1,
      score: verdict.overall,
      charges: verdict.charges as never,
      passed: verdict.passed,
    },
  });
  deps.log.info(
    { runId, locale, note: verdict.overall, passed: verdict.passed },
    "J18 : verdict de maquette enregistré",
  );
  return true;
}

/** Le wrapper que la fabrication appelle : avale tout sauf le quota. */
export async function jugerMaquetteSansBloquer(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  locale: string,
  apercus: readonly ApercuMaquette[],
): Promise<void> {
  try {
    await jugerMaquette(deps, runId, ctx, locale, apercus);
  } catch (erreur) {
    if (erreur instanceof BookForgeError && erreur.code === "LLM_QUOTA_REACHED") throw erreur;
    deps.log.warn({ runId, locale, cause: errorMessage(erreur) }, "J18 : défaillance avalée");
  }
}
