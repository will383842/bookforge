/**
 * QUELS CHAPITRES S'APPUIENT SUR UN FAIT QUE R3 N'A PAS CONFIRMÉ ? (D-132)
 *
 * R3 rend pour chaque fait un statut — `confirme`, `precaution`, `refute` — et parfois une
 * instruction en clair (« à corriger avant publication »). Sur « Le Second », ce verdict n'a
 * arrêté personne : le SEUL fait `refute` du livre ouvre le chapitre 5, en position de preuve
 * d'attaque. Un contrôle qui produit un verdict sans porter de conséquence ne contrôle pas,
 * il documente.
 *
 * Ce script est la conséquence minimale, et il est en LECTURE SEULE : il ne corrige rien, ne
 * bloque rien, ne touche à aucun gabarit — modifier un prompt au milieu d'un livre ferait lire
 * aux derniers chapitres autre chose qu'aux premiers. Il répond à une seule question, celle
 * qu'on ne peut pas se poser à l'œil sur neuf chapitres : **où sont passés les faits fragiles ?**
 *
 * La détection est volontairement GROSSIÈRE — recherche des ancres saillantes du fait
 * (nombres, noms propres, sigles) dans le texte des chapitres. Un faux positif coûte une
 * lecture ; un faux négatif coûte une erreur imprimée. Le déséquilibre est assumé, et c'est
 * pour cela que le rapport affiche l'ancre qui a déclenché la trouvaille : on vérifie d'un
 * coup d'œil, on ne fait pas confiance au script.
 *
 * Usage :
 *   pnpm tsx scripts/with-env.ts tsx scripts/auditer-faits-fragiles.ts runId=<id> [locale=fr]
 */

import { disconnectPrisma, getPrisma } from "@bookforge/db";

interface FaitVerifie {
  factId?: unknown;
  claim?: unknown;
  status?: unknown;
  note?: unknown;
}

/**
 * Les ancres d'un fait : ce par quoi un texte le trahit s'il s'en sert.
 *
 * Les nombres d'abord — ce sont eux qui se recopient tels quels et qui se démentent (273
 * pages). Puis les noms propres et les sigles, qui survivent à la reformulation quand les
 * mots ordinaires, eux, sont réécrits par trois passes successives. Les mots courants sont
 * exclus : chercher « rapport » dans neuf chapitres ne rend que du bruit.
 */
function ancres(claim: string): string[] {
  const nombres = claim.match(/\d[\d   .,]*\d|\b\d+\b/g) ?? [];
  const propres = claim.match(/\b[A-ZÀ-Ý][\wÀ-ÿ-]{2,}\b/g) ?? [];
  const sigles = claim.match(/\b[A-Z]{2,}(?:-\d+)?\b/g) ?? [];
  const brutes = [...nombres, ...sigles, ...propres]
    .map((a) => a.trim())
    .filter((a) => a.length >= 3);
  return [...new Set(brutes)];
}

async function principal(): Promise<void> {
  const paires: Record<string, string> = {};
  for (const brut of process.argv.slice(2)) {
    const i = brut.indexOf("=");
    if (i > 0) paires[brut.slice(0, i)] = brut.slice(i + 1);
  }
  const runId = paires.runId;
  if (runId === undefined) throw new Error("Argument obligatoire manquant : runId=…");
  const locale = paires.locale ?? "fr";

  const prisma = getPrisma();
  try {
    const run = await prisma.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { bookId: true },
    });

    const r3 = await prisma.stepState.findFirst({
      where: { runId, stepKey: "R3", status: "done" },
      select: { output: true },
    });
    const faits = ((r3?.output as { facts?: FaitVerifie[] } | null)?.facts ?? []).filter(
      (fait) => fait.status !== "confirme",
    );
    if (faits.length === 0) {
      process.stdout.write("\n  R3 n'a rendu aucun fait fragile — rien à auditer.\n\n");
      return;
    }

    const chapitres = await prisma.chapter.findMany({
      where: { bookId: run.bookId, language: locale, currentVersionId: { not: null } },
      select: { position: true, title: true, currentVersionId: true },
      orderBy: { position: "asc" },
    });
    const versions = await prisma.chapterVersion.findMany({
      where: { id: { in: chapitres.map((c) => c.currentVersionId as string) } },
      select: { id: true, content: true },
    });
    const texte = new Map(versions.map((v) => [v.id, v.content]));

    process.stdout.write(
      `\n  ${faits.length} fait(s) non confirmé(s) par R3, ` +
        `confrontés à ${chapitres.length} chapitre(s) écrit(s).\n`,
    );

    let touches = 0;
    for (const fait of faits) {
      const claim = String(fait.claim ?? "");
      const statut = String(fait.status ?? "?");
      const cles = ancres(claim);
      const trouves: string[] = [];
      for (const chapitre of chapitres) {
        const contenu = texte.get(chapitre.currentVersionId as string) ?? "";
        const touchees = cles.filter((cle) => contenu.includes(cle));
        // Deux ancres au moins : un seul nombre commun (« 2025 ») se retrouve partout, et un
        // rapport qui crie au loup à chaque chapitre ne sera plus lu au troisième.
        if (touchees.length >= 2) {
          trouves.push(`ch.${chapitre.position} [${touchees.slice(0, 4).join(", ")}]`);
        }
      }
      if (trouves.length === 0) continue;
      touches += 1;
      const alarme = statut === "refute" ? "!! REFUTE" : "   precaution";
      process.stdout.write(
        `\n  ${alarme}  ${String(fait.factId ?? "?")}\n` +
          `     ${claim.slice(0, 150)}\n` +
          `     employé dans : ${trouves.join("  ")}\n` +
          `     note R3 : ${String(fait.note ?? "").slice(0, 200)}\n`,
      );
    }

    process.stdout.write(
      touches === 0
        ? "\n  Aucun fait fragile employé dans les chapitres écrits.\n\n"
        : `\n  ${touches} fait(s) fragile(s) employé(s). Vérifier CHACUN à la main : ` +
            `le script signale, il ne juge pas.\n\n`,
    );
  } finally {
    await disconnectPrisma();
  }
}

await principal();
