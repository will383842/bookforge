/**
 * LA GARDE D'ARGENT CÔTÉ BASE : réserver avant l'appel, solder après (tâche 2.4-a).
 *
 * `reserver` tient dans UNE transaction qui verrouille la ligne du livre : deux appels en
 * parallèle (le tribunal en lance plusieurs) ne peuvent pas lire le même « reste » et passer
 * tous les deux. Le plafond est celui du run courant ; la dépense est celle de TOUS les runs
 * du livre (une reprise ne remet pas le compteur à zéro).
 *
 * Toute panne de base = `reserve_impossible` : pas de réserve, donc pas d'appel. L'écriture est
 * DIRECTE — jamais par `tolerantJournal`, qui avale les pannes.
 */

import {
  ErreurGarde,
  decimalVersNano,
  erreurMotif,
  erreurPlafond,
  nanoVersDecimal,
  type DemandeReserve,
  type GardeDepense,
  type MotifGarde,
  type SoldeAppel,
} from "@bookforge/llm";
import type { PrismaClient } from "@bookforge/db";

export interface OptionsGardeDepense {
  bookId: string;
  /** Date limite : passée, plus aucun appel ne part (`echeance`). */
  echeance?: Date;
  /** Enveloppe en nano-dollars : le plafond effectif est le plus petit de elle et du run. */
  enveloppe?: bigint;
  now?: () => Date;
}

const COMPTES = new Set(["A", "B", "C"]);

type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

/** Somme, en nano-dollars, des lignes chiffrées de TOUS les runs du livre. */
export async function depenseEnNano(tx: Tx | PrismaClient, bookId: string): Promise<bigint> {
  const lignes = await tx.$queryRaw<{ total: string }[]>`
    SELECT COALESCE(SUM(COALESCE(l."costUsd", l."reservedUsd")), 0)::text AS total
    FROM "LlmCall" l
    JOIN "PipelineRun" r ON r.id = l."runId"
    WHERE r."bookId" = ${bookId} AND l."reservedUsd" IS NOT NULL`;
  const nano = decimalVersNano(lignes[0]?.total ?? "0");
  if (nano === null) throw new Error("somme illisible");
  return nano;
}

export function creerGardeDepense(
  prisma: PrismaClient,
  options: OptionsGardeDepense,
): GardeDepense {
  const maintenant = options.now ?? ((): Date => new Date());
  let dernierRefus: MotifGarde | null = null;

  const refuser = (erreur: ErreurGarde): ErreurGarde => {
    dernierRefus = erreur.motifGarde;
    return erreur;
  };

  return {
    get dernierRefus() {
      return dernierRefus;
    },

    async reserver(demande: DemandeReserve): Promise<string> {
      if (options.echeance !== undefined && maintenant() > options.echeance) {
        throw refuser(erreurMotif("echeance"));
      }
      try {
        return await prisma.$transaction(async (tx) => {
          // Sérialise les appels du même livre : le verrou tient jusqu'à la fin de la transaction.
          await tx.$queryRaw`SELECT id FROM "Book" WHERE id = ${options.bookId} FOR UPDATE`;

          if (demande.runId === undefined) throw erreurMotif("reserve_impossible");
          const run = await tx.pipelineRun.findFirst({
            where: { id: demande.runId, bookId: options.bookId },
            select: { maxCostUsd: true },
          });
          if (run === null) throw erreurMotif("reserve_impossible");
          if (run.maxCostUsd === null) throw erreurMotif("plafond_absent");

          let plafond = decimalVersNano(run.maxCostUsd.toString());
          if (plafond === null) throw erreurMotif("reserve_impossible");
          if (options.enveloppe !== undefined && options.enveloppe < plafond) {
            plafond = options.enveloppe;
          }
          const depense = await depenseEnNano(tx, options.bookId);
          if (depense + demande.montantMax > plafond) {
            throw erreurPlafond(plafond, depense, demande.montantMax);
          }

          const ligne = await tx.llmCall.create({
            data: {
              runId: demande.runId,
              stepKey: demande.stepKey ?? null,
              promptKey: demande.promptKey,
              model: demande.model,
              request: "",
              response: "",
              durationMs: 0,
              mode: "api",
              compte: COMPTES.has(demande.compte) ? demande.compte : null,
              reservedUsd: nanoVersDecimal(demande.montantMax),
              outcome: "reservee",
            },
            select: { id: true },
          });
          return ligne.id;
        });
      } catch (erreur) {
        throw refuser(erreur instanceof ErreurGarde ? erreur : erreurMotif("reserve_impossible"));
      }
    },

    solder: (id, solde) => solderLigne(prisma, id, solde),
  };
}

async function solderLigne(prisma: PrismaClient, id: string, solde: SoldeAppel): Promise<void> {
  await prisma.llmCall.update({
    where: { id },
    data: {
      outcome: "soldee",
      costUsd: nanoVersDecimal(solde.cout),
      inputTokens: solde.jetons.inputTokens,
      outputTokens: solde.jetons.outputTokens,
      cacheWriteTokens: solde.jetons.cacheCreationTokens,
      cacheReadTokens: solde.jetons.cacheReadTokens,
      durationMs: Math.max(0, Math.min(Math.trunc(solde.dureeMs), 2_147_483_647)),
      response: JSON.stringify({ recherchesWeb: solde.recherchesWeb }),
    },
  });
}

/**
 * Garde unique d'un worker qui sert PLUSIEURS livres : le livre se déduit du run de l'appel.
 * Un appel sans run (édition interactive hors livre) est refusé : pas de dépense hors d'un livre.
 */
export function creerGardeParRun(prisma: PrismaClient): GardeDepense {
  let dernierRefus: MotifGarde | null = null;
  return {
    get dernierRefus() {
      return dernierRefus;
    },
    async reserver(demande) {
      try {
        if (demande.runId === undefined) throw erreurMotif("reserve_impossible");
        const run = await prisma.pipelineRun.findUnique({
          where: { id: demande.runId },
          select: { bookId: true },
        });
        if (run === null) throw erreurMotif("reserve_impossible");
        const garde = creerGardeDepense(prisma, { bookId: run.bookId });
        return await garde.reserver(demande);
      } catch (erreur) {
        const e = erreur instanceof ErreurGarde ? erreur : erreurMotif("reserve_impossible");
        dernierRefus = e.motifGarde;
        throw e;
      }
    },
    solder: (id, solde) => solderLigne(prisma, id, solde),
  };
}
