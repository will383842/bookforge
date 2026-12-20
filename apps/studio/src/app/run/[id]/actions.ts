"use server";

/**
 * Commandes d'un run ancien : ARRÊTER et METTRE EN PAUSE seulement (3.8k, D-178).
 *
 * La reprise relance une dépense : elle est refusée par `commanderUnRunAncien`, quel que soit
 * l'état. La logique (et ses tests) vit dans `lib/source/gestes-anciens.ts` ; ici, seulement les
 * vraies lectures et la pose de la commande.
 */

import { revalidatePath } from "next/cache";
import { poserCommande, prisma } from "../../../lib/donnees";
import { commanderUnRunAncien, type ResultatGeste } from "../../../lib/source/gestes-anciens";

export type ResultatCommandeRun = ResultatGeste;

export async function commanderLeRun(
  _precedent: ResultatCommandeRun | undefined,
  donnees: FormData,
): Promise<ResultatCommandeRun> {
  const resultat = await commanderUnRunAncien(
    {
      lireRun: (runId) =>
        prisma().pipelineRun.findUnique({
          where: { id: runId },
          select: { id: true, bookId: true, status: true },
        }),
      poserCommande: (commande) => poserCommande(commande),
      restaurer: () => Promise.reject(new Error("non applicable")),
    },
    { runId: donnees.get("runId"), geste: donnees.get("geste") },
  );
  if (resultat.message !== undefined) {
    const runId = donnees.get("runId");
    if (typeof runId === "string") revalidatePath(`/run/${runId}`);
  }
  return resultat;
}
