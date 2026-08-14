/**
 * POSER UNE COMMANDE DU PIPELINE SANS PASSER PAR LE STUDIO.
 *
 * Le Studio ne fait rien d'autre, devant un bouton, que d'écrire une ligne dans
 * `CommandQueue` : c'est le contrat de docs/02 §2 (« l'UI n'exécute pas, elle demande »).
 * Ce script écrit la MÊME ligne, validée par le MÊME schéma partagé — il n'ouvre aucune
 * porte que l'écran n'ouvre pas, et le worker ne fait aucune différence entre les deux.
 *
 * Il existe parce qu'un navigateur peut cesser de répondre au milieu d'une séance, et
 * qu'un pipeline à moitié avancé ne doit pas rester bloqué pour cette raison. Il sert
 * aussi le dépannage : reprendre un run après un plantage, annuler proprement, relancer
 * une fabrication — sans écran.
 *
 * ⚠ La VALIDATION d'un point de contrôle reste une décision humaine (ADR-9). Ce script
 * peut la poser, comme le bouton le fait, mais il ne la prend pas à votre place : c'est
 * vous qui lancez la commande.
 *
 * Usage :
 *   pnpm tsx scripts/with-env.ts tsx scripts/poser-commande.ts <commande> [cle=valeur ...]
 *
 * Exemples :
 *   … poser-commande.ts cancel-run runId=cmss… note="avant réimport"
 *   … poser-commande.ts start-run bookId=cmsn… kind=refabricate
 *   … poser-commande.ts approve-checkpoint bookId=cmsn… editionId=cmss… decision=accept
 */

import { commandPayloadSchema } from "@bookforge/shared";
import { disconnectPrisma, getPrisma } from "@bookforge/db";

function lireArguments(argv: string[]): Record<string, string> {
  const paires: Record<string, string> = {};
  for (const brut of argv) {
    const separateur = brut.indexOf("=");
    if (separateur <= 0) {
      throw new Error(`Argument « ${brut} » : la forme attendue est cle=valeur.`);
    }
    paires[brut.slice(0, separateur)] = brut.slice(separateur + 1);
  }
  return paires;
}

async function principal(): Promise<void> {
  const [commande, ...reste] = process.argv.slice(2);
  if (commande === undefined) {
    throw new Error(
      "Nom de commande manquant. Exemple : `cancel-run runId=…`. " +
        "Les noms valides sont ceux du schéma partagé (docs/06 §5).",
    );
  }

  // Le MÊME schéma que le Studio : une commande mal formée est refusée ici, pas découverte
  // par le worker trois secondes plus tard.
  const charge = commandPayloadSchema.parse({ command: commande, ...lireArguments(reste) });

  const prisma = getPrisma();
  try {
    const ligne = await prisma.commandQueue.create({
      data: {
        command: charge.command,
        payload: charge as never,
        status: "pending",
        updatedAt: new Date(),
      },
      select: { id: true },
    });
    process.stdout.write(`commande « ${charge.command} » posée : ${ligne.id}\n`);
  } finally {
    await disconnectPrisma();
  }
}

await principal();
