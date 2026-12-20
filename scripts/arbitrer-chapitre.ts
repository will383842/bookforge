/**
 * ARBITRER EN UN SEUL PASSAGE TOUS LES REFUS BLOQUANTS D'UNE CIBLE DU TRIBUNAL.
 *
 * `poser-commande.ts arbitrate-verdict` traite UN juge à la fois, et un chapitre gelé en
 * compte neuf ou dix : dix processus `tsx`, dix connexions Prisma, une minute d'attente à
 * chaque chapitre, sept fois dans un livre. Ce script pose les MÊMES lignes `CommandQueue`,
 * validées par le MÊME `commandPayloadSchema` (D-102) — il n'ouvre aucune porte que le
 * bouton du Studio n'ouvre pas, il évite seulement de payer le démarrage dix fois.
 *
 * Il ne DÉCIDE rien : il applique une décision déjà prise, et refuse de tourner sans note
 * qui la porte. L'arbitrage reste un acte humain (ADR-9, docs/08 §2.3) ; ce qui est
 * délégué, c'est la frappe, pas le jugement.
 *
 * Le périmètre est EXACTEMENT celui du gel, tel que `runChapterTribunal` le calcule : les
 * refus d'un juge BLOQUANT, non arbitrés, sur la DERNIÈRE boucle de la cible. Deux écarts
 * seraient des signatures posées là où personne n'attend de réponse — un juge non bloquant
 * ne gèle rien, et un juge qui a refusé en boucle 1 mais accepté en boucle 2 a déjà été
 * convaincu par la réécriture.
 *
 * Usage :
 *   pnpm tsx scripts/with-env.ts tsx scripts/arbitrer-chapitre.ts \
 *     runId=<id> targetId=chapitre:3 note="…" [--pour-de-vrai]
 *
 * Sans `--pour-de-vrai`, il ne fait que LISTER ce qu'il poserait.
 */

import { commandPayloadSchema, empreinteTexte } from "@bookforge/shared";
import { disconnectPrisma, getPrisma } from "@bookforge/db";
import { selectionnerArbitrables } from "./lib/arbitrage-chapitre";

function lireArguments(argv: string[]): Record<string, string> {
  const paires: Record<string, string> = {};
  for (const brut of argv) {
    if (brut.startsWith("--")) continue;
    const separateur = brut.indexOf("=");
    if (separateur <= 0) {
      throw new Error(`Argument « ${brut} » : la forme attendue est cle=valeur.`);
    }
    paires[brut.slice(0, separateur)] = brut.slice(separateur + 1);
  }
  return paires;
}

function exiger(paires: Record<string, string>, cle: string): string {
  const valeur = paires[cle];
  if (valeur === undefined || valeur.trim() === "") {
    throw new Error(`Argument obligatoire manquant : ${cle}=…`);
  }
  return valeur;
}

async function principal(): Promise<void> {
  const argv = process.argv.slice(2);
  const paires = lireArguments(argv);
  const pourDeVrai = argv.includes("--pour-de-vrai");

  const runId = exiger(paires, "runId");
  const targetId = exiger(paires, "targetId");
  // La note est la TRACE de la décision humaine : sans elle, l'arbitrage devient anonyme
  // dans un journal qui doit rester lisible dans six mois.
  const note = exiger(paires, "note");

  const prisma = getPrisma();
  try {
    const run = await prisma.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { id: true, bookId: true, status: true, pausedReason: true },
    });

    // Le périmètre est calculé par `selectionnerArbitrables` : en `clarte-1` c'est la fonction
    // du tribunal et de l'écran (un accord périmé redevient arbitrable) ; sinon la règle
    // d'avant : refus bloquants non arbitrés de la DERNIÈRE boucle (`derniereBoucle` du tribunal).
    const toutes = await prisma.verdict.findMany({
      where: { runId, targetId },
      select: {
        id: true,
        judgeKey: true,
        loop: true,
        score: true,
        passed: true,
        humanOverride: true,
        textHash: true,
        language: true,
        createdAt: true,
      },
      orderBy: [{ loop: "desc" }, { judgeKey: "asc" }],
    });
    const derniereBoucle = toutes.reduce((max, verdict) => Math.max(max, verdict.loop), 0);

    // `blocking` vit sur la définition du juge, pas sur le verdict : c'est elle qui dit si
    // un refus gèle le run. On ne lit que la langue du run en cours (fr).
    const definitions = await prisma.judgeDefinition.findMany({
      where: { key: { in: [...new Set(toutes.map((verdict) => verdict.judgeKey))] } },
      select: { key: true, blocking: true },
    });
    const bloquant = new Map(definitions.map((juge) => [juge.key, juge.blocking]));

    // L'empreinte du texte PRÉSENT (celui que Will a sous les yeux) : chapitre `chapitre:N` =
    // position N + 1.
    const index = /^chapitre:(\d+)$/.exec(targetId)?.[1];
    const chapitre =
      index === undefined || toutes[0] === undefined
        ? null
        : await prisma.chapter.findFirst({
            where: {
              bookId: run.bookId,
              language: toutes[0].language,
              position: Number(index) + 1,
            },
            select: { currentVersion: { select: { content: true } } },
          });
    const contenu = chapitre?.currentVersion?.content;
    const empreinte = contenu === undefined ? undefined : empreinteTexte(contenu);

    const aArbitrer = selectionnerArbitrables(toutes, bloquant, empreinte);
    const refus = aArbitrer;
    const parJuge = new Map<string, (typeof aArbitrer)[number]>();
    for (const verdict of aArbitrer) {
      // `arbitrateVerdicts` couvre TOUTES les boucles du juge sur la cible en un appel
      // (commands.ts) : un verdict par juge suffit, et c'est le plus récent qu'on montre.
      if (!parJuge.has(verdict.judgeKey)) parJuge.set(verdict.judgeKey, verdict);
    }

    process.stdout.write(
      `\n  run ${run.id} — ${run.status}${run.pausedReason === null ? "" : ` (${run.pausedReason})`}\n` +
        `  cible ${targetId}, boucle ${derniereBoucle} : ${refus.length} refus, ` +
        `dont ${parJuge.size} juge(s) bloquant(s) à arbitrer\n\n`,
    );
    for (const [juge, verdict] of parJuge) {
      process.stdout.write(
        `    ${juge.padEnd(28)} boucle ${verdict.loop}  note ${verdict.score.toFixed(1)}  ${verdict.id}\n`,
      );
    }

    if (parJuge.size === 0) {
      process.stdout.write("\n  Rien à arbitrer sur cette cible.\n\n");
      return;
    }

    if (!pourDeVrai) {
      process.stdout.write(
        "\n  RÉPÉTITION — ajouter `--pour-de-vrai` pour poser les commandes.\n\n",
      );
      return;
    }

    for (const [juge, verdict] of parJuge) {
      const charge = commandPayloadSchema.parse({
        command: "arbitrate-verdict",
        bookId: run.bookId,
        verdictId: verdict.id,
        decision: "accept",
        note,
      });
      const ligne = await prisma.commandQueue.create({
        data: {
          command: charge.command,
          payload: charge as never,
          status: "pending",
          updatedAt: new Date(),
        },
        select: { id: true },
      });
      process.stdout.write(`  posé  ${juge.padEnd(28)} ${ligne.id}\n`);
    }
    /**
     * UNE REPRISE POUR CLORE, PARCE QUE LES ARBITRAGES SE COURENT APRÈS.
     *
     * Chaque `arbitrate-verdict` qui trouve le run gelé le remet en marche et relance le
     * Tribunal. Les commandes étant traitées à la file, celui-ci repart AVANT que les
     * derniers juges soient arbitrés, retrouve un refus non levé, et re-gèle le run — sur
     * le dernier juge de la liste. Observé deux fois sur trois : « Chapitre N : J8 refusent
     * après 3 boucles » alors que J8 venait d'être arbitré une seconde plus tard.
     *
     * Ce n'est pas un défaut du moteur : il a raison de re-geler tant qu'un refus tient. Il
     * manquait simplement un dernier réveil, une fois la liste épuisée. `resume-run` sur un
     * run déjà `running` ne fait rien (commands.ts) — la commande est donc sûre dans les
     * deux cas, et évite de terminer sur un gel qui n'a plus lieu d'être.
     */
    const reprise = commandPayloadSchema.parse({ command: "resume-run", runId });
    const ligneReprise = await prisma.commandQueue.create({
      data: {
        command: reprise.command,
        payload: reprise as never,
        status: "pending",
        updatedAt: new Date(),
      },
      select: { id: true },
    });
    process.stdout.write(
      `  posé  ${"resume-run (clôture)".padEnd(28)} ${ligneReprise.id}\n` +
        `\n  ${parJuge.size} arbitrage(s) + 1 reprise posés.\n\n`,
    );
  } finally {
    await disconnectPrisma();
  }
}

await principal();
