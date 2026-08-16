/**
 * RENDRE À UNE ÉTAPE LES TENTATIVES QU'ELLE N'A PAS DÉPENSÉES (D-149).
 *
 * `claimStep` incrémente `attempt` à chaque PRISE, pas à chaque échec. Une étape dont le
 * porteur meurt a donc consommé une tentative sans rien avoir tenté. `recoverRun` rend
 * désormais cette tentative au moment de la reprise — mais les compteurs déjà faussés AVANT
 * ce correctif, eux, restent faux : l'étape attend sagement avec un budget d'échecs épuisé,
 * et le premier faux pas de `failStep` condamnera sa branche.
 *
 * Ce script répare ces compteurs-là, et RIEN d'autre. Il n'existe pas pour accorder des
 * tentatives supplémentaires à une étape qui a réellement échoué : `attempt` ne descend
 * jamais sous zéro, le statut n'est pas touché, et un échec réel repassera par `failStep`,
 * qui compte.
 *
 * Pourquoi un script plutôt qu'un `UPDATE` : le geste est NOMMÉ dans le dépôt
 * (`rendreTentative`, apps/worker/src/run.ts), il porte sa règle — plancher à zéro — et il
 * est le même que celui qu'exécute le worker. Un `UPDATE` à la main écrit un chiffre ; ceci
 * exécute une décision.
 *
 * ⚠ NE DÉBLOQUE PAS une étape `running`. Une étape en vol appartient à son bail de vingt
 * minutes (`STEP_LEASE_MS`), et c'est `recoverRun` qui tranche « mort ou en vol ? ». La
 * forcer ici ferait repayer un chapitre en cours d'écriture.
 *
 * Usage :
 *   pnpm tsx scripts/with-env.ts tsx scripts/rendre-tentative.ts <runId> <stepKey> [<stepKey>…] [--combien=N]
 *
 * Exemple :
 *   … rendre-tentative.ts cmsug0m9r00037k7o9vqpftad REJUGEMENT-DIFF --combien=3
 */

import { disconnectPrisma, getPrisma } from "@bookforge/db";
import { rendreTentative } from "@bookforge/worker/run";

async function principal(): Promise<void> {
  const argv = process.argv.slice(2);
  const combienBrut = argv.find((a) => a.startsWith("--combien="))?.slice("--combien=".length);
  const positionnels = argv.filter((a) => !a.startsWith("--"));
  const [runId, ...stepKeys] = positionnels;

  if (runId === undefined || stepKeys.length === 0) {
    throw new Error(
      "Usage : rendre-tentative.ts <runId> <stepKey> [<stepKey>…] [--combien=N]\n" +
        "Le runId est celui de `PipelineRun`, les stepKey ceux de `StepState`.",
    );
  }

  const combien = combienBrut === undefined ? 1 : Number.parseInt(combienBrut, 10);
  if (!Number.isInteger(combien) || combien < 1) {
    throw new Error(`--combien=${combienBrut} : un entier ≥ 1 est attendu.`);
  }

  const prisma = getPrisma();
  try {
    // AVANT / APRÈS affichés côte à côte : on répare un compteur, la seule preuve utile est
    // sa valeur des deux côtés du geste. Le statut est montré pour qu'un `running` saute aux
    // yeux — ce script ne doit pas servir à contourner le bail.
    const avant = await prisma.stepState.findMany({
      where: { runId, stepKey: { in: stepKeys } },
      select: { stepKey: true, status: true, attempt: true },
      orderBy: { stepKey: "asc" },
    });

    if (avant.length === 0) {
      throw new Error(
        `Aucune des étapes demandées n'existe dans le run ${runId} : ` +
          `${stepKeys.join(", ")}. Vérifier le runId avant d'accuser le stepKey.`,
      );
    }
    const introuvables = stepKeys.filter((k) => !avant.some((e) => e.stepKey === k));
    if (introuvables.length > 0) {
      process.stderr.write(`⚠ absentes du run, ignorées : ${introuvables.join(", ")}\n`);
    }
    const enVol = avant.filter((e) => e.status === "running");
    if (enVol.length > 0) {
      throw new Error(
        `Étape(s) ${enVol.map((e) => e.stepKey).join(", ")} en cours (« running »). ` +
          "Une étape en vol appartient à son bail : laisser `recoverRun` trancher au battement.",
      );
    }

    const credites = await rendreTentative(prisma, runId, stepKeys, combien);

    const apres = await prisma.stepState.findMany({
      where: { runId, stepKey: { in: stepKeys } },
      select: { stepKey: true, status: true, attempt: true },
      orderBy: { stepKey: "asc" },
    });
    const attemptApres = new Map(apres.map((e) => [e.stepKey, e.attempt]));

    for (const etape of avant) {
      const nouveau = attemptApres.get(etape.stepKey) ?? etape.attempt;
      process.stdout.write(
        `${etape.stepKey} [${etape.status}] : attempt ${etape.attempt} → ${nouveau}\n`,
      );
    }
    process.stdout.write(
      `${credites} étape(s) créditée(s) au premier tour, ${combien} tentative(s) demandée(s).\n`,
    );
  } finally {
    await disconnectPrisma();
  }
}

principal().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
