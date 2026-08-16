/**
 * APPLIQUER À UN CHAPITRE DES CORRECTIONS ANCRÉES DÉCIDÉES HORS PIPELINE (D-133).
 *
 * Le Tribunal peut avoir raison sans que la boucle qualité puisse l'entendre : ses trois
 * boucles sont épuisées, le chapitre est arbitré, et le grief reste fondé. C'est le cas de
 * D-132 — J3-exactitude a noté le chapitre 5 à 3,9 en montrant que le SEUL fait `refute` du
 * livre en ouvrait le premier paragraphe. Aucune commande du pipeline ne sait poser une
 * correction ponctuelle sur un chapitre déjà jugé : `update-chapter` le réécrirait en entier
 * et le renverrait aux juges, c'est-à-dire repayer trois boucles pour changer un nombre.
 *
 * Ce script emprunte le chemin EXACT des passes de réécriture — `appliquerEditions` puis
 * `upsertPiece` — et n'en invente aucun :
 *
 * - l'ancre est vérifiée au caractère près, et refusée si elle est absente ou ambiguë ;
 * - elle bénéficie de la normalisation de D-131, ce qui permet d'écrire les corrections avec
 *   un clavier ordinaire face à un manuscrit qui porte apostrophes courbes et insécables ;
 * - `upsertPiece` crée une NOUVELLE version, avec `producedBy`, plutôt que de réécrire en
 *   place : l'historique reste diffable et la correction est attribuable.
 *
 * **Il ne rédige rien.** Les corrections vivent dans un fichier JSON que l'on relit avant de
 * lancer, et chacune porte sa raison. Un script qui écrirait lui-même la prose du livre
 * mettrait hors du dossier la seule chose qui doit y rester : ce qu'on a changé, et pourquoi.
 *
 * Usage :
 *   pnpm tsx scripts/with-env.ts tsx scripts/corriger-chapitre.ts \
 *     runId=<id> position=5 corrections=<fichier.json> [--pour-de-vrai]
 *
 * Format du fichier : { "producedBy": "…", "corrections": [ { "before", "after", "raison" } ] }
 */

import { readFileSync } from "node:fs";
import { disconnectPrisma, getPrisma } from "@bookforge/db";
import { appliquerEditions } from "../apps/worker/src/edits";
import { upsertPiece } from "../apps/worker/src/execute";

interface Correction {
  before: string;
  after: string;
  raison: string;
}

function lireArguments(argv: string[]): Record<string, string> {
  const paires: Record<string, string> = {};
  for (const brut of argv) {
    if (brut.startsWith("--")) continue;
    const i = brut.indexOf("=");
    if (i <= 0) throw new Error(`Argument « ${brut} » : la forme attendue est cle=valeur.`);
    paires[brut.slice(0, i)] = brut.slice(i + 1);
  }
  return paires;
}

async function principal(): Promise<void> {
  const argv = process.argv.slice(2);
  const paires = lireArguments(argv);
  const pourDeVrai = argv.includes("--pour-de-vrai");

  const runId = paires.runId ?? "";
  const position = Number(paires.position);
  const fichier = paires.corrections ?? "";
  if (runId === "" || !Number.isInteger(position) || fichier === "") {
    throw new Error("Usage : runId=<id> position=<n> corrections=<fichier.json>");
  }

  const dossier = JSON.parse(readFileSync(fichier, "utf8")) as {
    producedBy?: string;
    corrections?: Correction[];
  };
  const corrections = dossier.corrections ?? [];
  const producedBy = dossier.producedBy ?? "correction-factuelle";
  if (corrections.length === 0) throw new Error(`Aucune correction dans ${fichier}.`);

  const prisma = getPrisma();
  try {
    const run = await prisma.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { bookId: true },
    });
    const chapitre = await prisma.chapter.findFirstOrThrow({
      where: { bookId: run.bookId, language: "fr", position },
      select: { id: true, title: true, kind: true, currentVersionId: true },
    });
    const version = await prisma.chapterVersion.findUniqueOrThrow({
      where: { id: chapitre.currentVersionId ?? "" },
      select: { id: true, number: true, content: true, wordCount: true, summary: true },
    });

    process.stdout.write(
      `\n  chapitre ${position} — « ${chapitre.title.slice(0, 60)} »\n` +
        `  version courante n°${version.number} (${version.wordCount} mots)\n` +
        `  ${corrections.length} correction(s) à poser\n\n`,
    );

    const piece = {
      position,
      kind: chapitre.kind,
      title: chapitre.title,
      content: version.content,
      wordCount: version.wordCount,
      summary: version.summary ?? "",
    };

    const resultat = appliquerEditions(
      [piece],
      corrections.map((c) => ({ chapterId: chapitre.title, before: c.before, after: c.after })),
      { langue: "fr" },
    );

    corrections.forEach((c, i) => {
      const refus = resultat.rejected.find((r) => r.before === c.before);
      process.stdout.write(
        `  ${refus === undefined ? "OK    " : "REFUS "} ${i + 1}. ${c.raison}\n` +
          (refus === undefined ? "" : `         → ${refus.reason}\n`),
      );
    });

    // TOUT ou RIEN. Une correction factuelle partielle est pire que pas de correction : on
    // croirait le chapitre corrigé alors qu'il porte encore ce qui a motivé la reprise.
    if (resultat.rejected.length > 0) {
      process.stdout.write(
        `\n  ${resultat.rejected.length} correction(s) refusée(s) — RIEN n'est écrit. ` +
          `Corriger les ancres et relancer.\n\n`,
      );
      process.exitCode = 1;
      return;
    }

    const nouveau = resultat.updated[0]?.content;
    if (nouveau === undefined) throw new Error("Aucun contenu produit : rien à écrire.");

    if (!pourDeVrai) {
      process.stdout.write(
        `\n  Les ${resultat.applied} corrections s'appliquent proprement ` +
          `(${version.content.length} → ${nouveau.length} caractères).\n` +
          `  RÉPÉTITION — ajouter \`--pour-de-vrai\` pour écrire la nouvelle version.\n\n`,
      );
      return;
    }

    const ecrit = await upsertPiece(
      { prisma },
      {
        bookId: run.bookId,
        locale: "fr",
        position,
        kind: chapitre.kind,
        title: chapitre.title,
        content: nouveau,
        producedBy,
        summary: version.summary,
      },
    );
    process.stdout.write(
      `\n  ${resultat.applied} correction(s) appliquée(s). ` +
        `Nouvelle version ${ecrit.versionId} (${producedBy}).\n\n`,
    );
  } finally {
    await disconnectPrisma();
  }
}

await principal();
