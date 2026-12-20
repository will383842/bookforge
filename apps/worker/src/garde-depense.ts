/**
 * LA GARDE D'ARGENT CÔTÉ BASE : réserver avant l'appel, solder après (tâche 2.4-a).
 *
 * `reserver` tient dans UNE transaction qui verrouille la ligne du livre : deux appels en
 * parallèle (le tribunal en lance plusieurs) ne peuvent pas lire le même « reste » et passer
 * tous les deux. La dépense est celle de TOUS les runs du livre (une reprise ne remet pas le
 * compteur à zéro), mais PAR LANGUE : le français (tout ce qui n'appartient pas à une autre
 * langue) est limité par le plafond du run (60 $ par défaut), et chaque autre langue a son
 * propre plafond (20 $ par défaut, `PLAFOND_LANGUE_DEFAUT_NANO`).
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
import { BookForgeError } from "@bookforge/shared";
import type { PrismaClient } from "@bookforge/db";

/** Plafond d'une langue autre que le français : 20 $. Réglable par langue en 2.4-b (console). */
export const PLAFOND_LANGUE_DEFAUT_NANO = 20_000_000_000n;

/**
 * Délais EXPLICITES de la transaction de réserve. Les défauts de Prisma (2 s d'attente, 5 s de
 * transaction) sont trop courts quand plusieurs appels du même livre font la queue derrière le
 * verrou : une attente normale mettrait alors le livre en pause à tort.
 */
export const TRANSACTION_MAX_WAIT_MS = 20_000;
export const TRANSACTION_TIMEOUT_MS = 30_000;

const LANGUE = /^[a-z]{2,3}(?:-[A-Za-z0-9]+)*$/;
/**
 * TOUTE clé d'étape ou de juge qui porte sa langue en deuxième segment : `T2:en:chapitre:3`,
 * `J1:en:boucle:1`, `COUVERTURE:en`, `KIT-KDP:en`, `FABRICATION:pt-BR:print`… Le préfixe n'est
 * plus une liste (elle avait oublié les juges `J1`…`J17`, `COUVERTURE` et `KIT-KDP`, comptés en
 * français) : une clé du livre français n'a jamais de code de langue en deuxième segment
 * (`J6:chapitre:2`, `E3:chapitre:1`, `I2:visuel:1`), et `garde-depense.test.ts` parcourt les
 * clés réelles du plan et de `cles-etapes.ts` pour le prouver.
 */
const ETAPE_DE_LANGUE = /^[A-Z][A-Za-z0-9-]*:([a-z]{2,3}(?:-[A-Za-z0-9]+)*)(?::|$)/;

/**
 * La langue d'une ligne : sa colonne si elle est valide, sinon celle de l'étape (`T4:en:tour:1`,
 * `T5:en`, `J18:en`, `TRIBUNAL:en`…), sinon le français — « tout ce qui n'appartient pas à une
 * autre langue ».
 */
export function langueDeLEtape(language: string | null, stepKey: string | null): string {
  if (language !== null && LANGUE.test(language)) return language;
  return ETAPE_DE_LANGUE.exec(stepKey ?? "")?.[1] ?? "fr";
}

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

/**
 * Dépense du livre, en nano-dollars, rangée par langue : coût mesuré, sinon la réserve (un
 * montant `null` = non mesuré compte comme la réserve, JAMAIS zéro). Un montant illisible est
 * une erreur, pas une ligne ignorée.
 */
export async function depenseParLangue(
  tx: Tx | PrismaClient,
  bookId: string,
): Promise<Map<string, bigint>> {
  const lignes = await tx.$queryRaw<
    { stepKey: string | null; language: string | null; montant: string }[]
  >`
    SELECT l."stepKey" AS "stepKey", l."language" AS "language",
           COALESCE(l."costUsd", l."reservedUsd")::text AS "montant"
    FROM "LlmCall" l
    JOIN "PipelineRun" r ON r.id = l."runId"
    WHERE r."bookId" = ${bookId} AND l."reservedUsd" IS NOT NULL`;
  const parLangue = new Map<string, bigint>();
  for (const ligne of lignes) {
    const nano = decimalVersNano(ligne.montant);
    if (nano === null) {
      throw new BookForgeError(
        "CONFIG_INVALID",
        "Un montant du relevé de dépense est illisible : le calcul s'arrête, aucun appel ne part.",
        { bookId },
      );
    }
    const langue = langueDeLEtape(ligne.language, ligne.stepKey);
    parLangue.set(langue, (parLangue.get(langue) ?? 0n) + nano);
  }
  return parLangue;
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
        return await prisma.$transaction(
          async (tx) => {
            // Sérialise les appels du même livre : le verrou tient jusqu'à la fin de la transaction.
            await tx.$queryRaw`SELECT id FROM "Book" WHERE id = ${options.bookId} FOR UPDATE`;

            if (demande.runId === undefined) throw erreurMotif("reserve_impossible");
            const run = await tx.pipelineRun.findFirst({
              where: { id: demande.runId, bookId: options.bookId },
              select: { maxCostUsd: true },
            });
            if (run === null) throw erreurMotif("reserve_impossible");
            if (run.maxCostUsd === null) throw erreurMotif("plafond_absent");

            const langue = langueDeLEtape(null, demande.stepKey ?? null);
            // Français : le plafond du run. Autre langue : son propre plafond, plus bas.
            let plafond =
              langue === "fr"
                ? decimalVersNano(run.maxCostUsd.toString())
                : PLAFOND_LANGUE_DEFAUT_NANO;
            if (plafond === null) throw erreurMotif("reserve_impossible");
            if (options.enveloppe !== undefined && options.enveloppe < plafond) {
              plafond = options.enveloppe;
            }
            const depense = (await depenseParLangue(tx, options.bookId)).get(langue) ?? 0n;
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
                language: langue,
                reservedUsd: nanoVersDecimal(demande.montantMax),
                outcome: "reservee",
              },
              select: { id: true },
            });
            return ligne.id;
          },
          { maxWait: TRANSACTION_MAX_WAIT_MS, timeout: TRANSACTION_TIMEOUT_MS },
        );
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
