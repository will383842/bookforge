/**
 * COMBIEN PÈSE CHAQUE VARIABLE D'UN PROMPT COMPILÉ ? (D-141)
 *
 * D-057 a posé la méthode pour fixer une borne `maxChars` : « mesure + marge, jamais un
 * chiffre à vue ». Le dépôt n'avait aucun moyen de MESURER. Chaque fois qu'un gabarit a
 * dépassé sa borne — E8 le 2026-08-11, I6 et R1 avant lui — la mesure a été refaite à la
 * main, en instrumentant temporairement le worker, puis jetée. Ce script la rend permanente.
 *
 * Il ne décide de rien et n'écrit rien. Il répond à la seule question qui permette de choisir
 * entre relever la borne et alléger l'entrée : **qu'est-ce qui prend la place ?** Sans elle,
 * on relève le chiffre, et on le relèvera encore au livre suivant — la borne existe pour
 * signaler une dilution des consignes, pas pour être repoussée jusqu'à ce qu'elle se taise.
 *
 * Usage :
 *   pnpm tsx scripts/with-env.ts tsx scripts/mesurer-prompt.ts runId=<id> step=<cle> [gabarit=<cle>]
 *
 * `step` est la clé d'ÉTAPE (« E8 », « E3:chapitre:4 ») : le contexte d'un gabarit dépend de
 * l'étape qui l'appelle. `gabarit` n'est utile que si l'étape et le gabarit ne portent pas le
 * même nom.
 */

import { createLogger } from "@bookforge/shared";
import { createPrismaClient } from "@bookforge/db";
import { loadTemplates } from "@bookforge/prompts";
import { buildContext } from "../apps/worker/src/execute";
import { resolveVariables } from "../apps/worker/src/context";
import type { ExecutorDeps } from "../apps/worker/src/execute";

function lireArguments(argv: string[]): Record<string, string> {
  const paires: Record<string, string> = {};
  for (const brut of argv) {
    const i = brut.indexOf("=");
    if (i > 0) paires[brut.slice(0, i)] = brut.slice(i + 1);
  }
  return paires;
}

async function principal(): Promise<void> {
  const paires = lireArguments(process.argv.slice(2));
  const runId = paires.runId ?? "";
  const stepKey = paires.step ?? "";
  if (runId === "" || stepKey === "") {
    throw new Error("Usage : runId=<id> step=<cle d'étape> [gabarit=<cle>]");
  }

  const prisma = createPrismaClient();
  try {
    const run = await prisma.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { plan: true },
    });
    const plan = run.plan as { steps?: { key: string; promptKey?: string; queue?: string }[] };
    const etape = (plan.steps ?? []).find((s) => s.key === stepKey);
    if (etape === undefined) throw new Error(`Étape « ${stepKey} » absente du plan du run.`);

    const cleGabarit = paires.gabarit ?? etape.promptKey ?? stepKey;
    const templates = await loadTemplates();
    const template = templates.find((t) => t.key === cleGabarit);
    if (template === undefined) throw new Error(`Gabarit « ${cleGabarit} » introuvable.`);

    const deps = {
      prisma,
      log: createLogger({ name: "mesure" }),
      templates,
    } as unknown as ExecutorDeps;
    const { ctx } = await buildContext(deps, runId, etape as never);
    const values = resolveVariables(template.variables, ctx);

    const lignes = Object.entries(values)
      .map(([nom, valeur]) => ({ nom, taille: String(valeur).length }))
      .sort((a, b) => b.taille - a.taille);
    const variables = lignes.reduce((total, l) => total + l.taille, 0);

    // Le gabarit compte pour sa longueur MOINS les marqueurs qu'il perd en se remplissant :
    // l'approximation est basse de quelques dizaines de caractères, ce qui est le bon sens
    // pour une borne — mieux vaut annoncer un peu plus que la réalité.
    const compile = template.body.length + variables;

    process.stdout.write(`\n  ${cleGabarit} — étape ${stepKey}\n\n`);
    for (const l of lignes) {
      const part = variables === 0 ? 0 : Math.round((l.taille / variables) * 100);
      process.stdout.write(
        `  ${String(l.taille).padStart(7)}  ${String(part).padStart(3)}%  ${l.nom}\n`,
      );
    }
    process.stdout.write(
      `\n  ${String(variables).padStart(7)}        total des variables\n` +
        `  ${String(template.body.length).padStart(7)}        gabarit\n` +
        `  ${String(compile).padStart(7)}        COMPILÉ (approché)\n` +
        `  ${String(template.maxChars ?? 0).padStart(7)}        maxChars` +
        (template.maxChars !== undefined && compile > template.maxChars
          ? `  ← DÉPASSÉ de ${compile - template.maxChars}\n\n`
          : `\n\n`),
    );
  } finally {
    await prisma.$disconnect();
  }
}

await principal();
