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
import { plafondLangueNano } from "./plafond";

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

/** L'enveloppe de dépense depuis la dernière sauvegarde vérifiée : 6 $ (tâche 3.2-b, D-194). */
export const ENVELOPPE_SAUVEGARDE_NANO = 6_000_000_000n;
/** Tours « demander une sauvegarde, puis réessayer » avant de renoncer (aucun appel ne part). */
const TOURS_SAUVEGARDE_MAX = 5;

/** Interne : la réserve dépasserait l'enveloppe, la transaction est annulée, rien n'est écrit. */
class SauvegardeRequise extends Error {}

export interface OptionsGardeDepense {
  bookId: string;
  /**
   * Enveloppe de dépense (3.2-b). Refuse que « dépensé ou réservé depuis la dernière sauvegarde
   * vérifiée » dépasse `limiteNano` (6 $) : elle demande alors une sauvegarde, ATTEND HORS
   * TRANSACTION (le verrou du livre est libre), puis recalcule. `demander` rend faux = aucune
   * sauvegarde possible = `reserve_impossible`, aucun appel. Une seule réserve plus grande que
   * l'enveloppe passe quand rien n'est en attente de sauvegarde (sinon le livre serait bloqué).
   */
  sauvegarde?: { limiteNano?: bigint; demander: () => Promise<boolean> };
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

/**
 * Dépense du livre ligne par ligne (identifiant d'appel -> montant) : coût mesuré, sinon la réserve.
 * Sert à la base de l'enveloppe : deux lectures, avant et après la copie de la base, comparées ligne
 * à ligne (PR 63, 2e passage, point 2).
 */
export async function depenseParLigne(
  tx: Tx | PrismaClient,
  bookId: string,
): Promise<Map<string, bigint>> {
  const lignes = await tx.$queryRaw<{ id: string; montant: string }[]>`
    SELECT l."id" AS "id", COALESCE(l."costUsd", l."reservedUsd")::text AS "montant"
    FROM "LlmCall" l
    JOIN "PipelineRun" r ON r.id = l."runId"
    WHERE r."bookId" = ${bookId} AND l."reservedUsd" IS NOT NULL`;
  const parLigne = new Map<string, bigint>();
  for (const ligne of lignes) {
    const nano = decimalVersNano(ligne.montant);
    if (nano === null) {
      throw new BookForgeError(
        "CONFIG_INVALID",
        "Un montant du relevé de dépense est illisible : le calcul s'arrête, aucun appel ne part.",
        { bookId },
      );
    }
    parLigne.set(ligne.id, nano);
  }
  return parLigne;
}

/**
 * La base sûre d'une sauvegarde : ligne par ligne, le PLUS PETIT des deux montants lus (avant et
 * après la copie) ; une ligne absente d'une des deux lectures compte 0. L'archive contient, pour
 * chaque ligne, un état compris entre les deux lectures : le minimum ne dépasse jamais ce qu'elle
 * contient (un appel soldé plus bas pendant la copie, une réserve créée pendant la copie).
 */
export function baseSure(avant: Map<string, bigint>, apres: Map<string, bigint>): bigint {
  let total = 0n;
  for (const [id, a] of avant) {
    const b = apres.get(id);
    if (b === undefined) continue;
    total += a < b ? a : b;
  }
  return total;
}

/** Dépense totale du livre (tous les runs, toutes les langues), en nano-dollars. */
export async function depenseTotaleNano(tx: Tx | PrismaClient, bookId: string): Promise<bigint> {
  let total = 0n;
  for (const nano of (await depenseParLangue(tx, bookId)).values()) total += nano;
  return total;
}

/** « Dépense incertaine après une coupure » : la somme des provisions, à afficher à part. */
export async function depenseIncertaine(tx: Tx | PrismaClient, bookId: string): Promise<bigint> {
  const lignes = await tx.$queryRaw<{ montant: string }[]>`
    SELECT l."reservedUsd"::text AS "montant"
    FROM "LlmCall" l JOIN "PipelineRun" r ON r.id = l."runId"
    WHERE r."bookId" = ${bookId} AND l."outcome" = 'provision' AND l."reservedUsd" IS NOT NULL`;
  let total = 0n;
  for (const l of lignes) total += decimalVersNano(l.montant) ?? 0n;
  return total;
}

/**
 * Une provision par ouverture non fermée retrouvée à la reprise (tâche 3.2-b) : peut-être de
 * l'argent non dépensé, mais jamais moins que ce qu'une machine perdue a pu dépenser. Rattachée
 * au dernier run du livre ; l'identité de l'ouverture est dans `promptKey` : une seule fois.
 * Rend le nombre de lignes ajoutées.
 */
export async function ajouterProvisions(
  prisma: PrismaClient,
  bookId: string,
  ouvertures: { sauvegarde: string; passage: number }[],
  montantNano: bigint = ENVELOPPE_SAUVEGARDE_NANO,
): Promise<number> {
  if (ouvertures.length === 0) return 0;
  const run = await prisma.pipelineRun.findFirst({
    where: { bookId },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (run === null) return 0;
  const runs = (await prisma.pipelineRun.findMany({ where: { bookId }, select: { id: true } })).map(
    (r) => r.id,
  );
  let ajoutees = 0;
  for (const o of ouvertures) {
    const promptKey = `provision:${o.passage}:${o.sauvegarde}`;
    const dejaLa = await prisma.llmCall.findFirst({
      where: { promptKey, outcome: "provision", runId: { in: runs } },
      select: { id: true },
    });
    if (dejaLa !== null) continue;
    await prisma.llmCall.create({
      data: {
        runId: run.id,
        promptKey,
        model: "provision",
        request: "",
        response: "",
        durationMs: 0,
        mode: "api",
        outcome: "provision",
        reservedUsd: nanoVersDecimal(montantNano),
      },
    });
    ajoutees += 1;
  }
  return ajoutees;
}

export type GardeDepenseAvecEnveloppe = GardeDepense & {
  /** La base de l'enveloppe : le plus petit des montants lus avant et après la copie, ligne par ligne (`baseSure`). */
  noterSauvegarde(depenseNano: bigint): void;
  /**
   * Le nombre de réserves faites par ce processus (un appel payant peut avoir été lancé pour chacune ;
   * une réserve dont le résultat est inconnu compte aussi). Zéro prouve qu'aucun appel n'est parti
   * depuis le démarrage : la fin du passage peut alors fermer ses marques (PR 63, 2e passage, point 4).
   */
  appelsLances(): number;
};

export function creerGardeDepense(
  prisma: PrismaClient,
  options: OptionsGardeDepense,
): GardeDepenseAvecEnveloppe {
  let depenseALaSauvegarde: bigint | null = null;
  const maintenant = options.now ?? ((): Date => new Date());
  let dernierRefus: MotifGarde | null = null;
  let reservesFaites = 0;

  const refuser = (erreur: ErreurGarde): ErreurGarde => {
    dernierRefus = erreur.motifGarde;
    return erreur;
  };

  const reserverUneFois = async (demande: DemandeReserve): Promise<string> =>
    prisma.$transaction(
      async (tx) => {
        // Sérialise les appels du même livre : le verrou tient jusqu'à la fin de la transaction.
        await tx.$queryRaw`SELECT id FROM "Book" WHERE id = ${options.bookId} FOR UPDATE`;

        if (demande.runId === undefined) throw erreurMotif("reserve_impossible");
        const run = await tx.pipelineRun.findFirst({
          where: { id: demande.runId, bookId: options.bookId },
          select: { maxCostUsd: true, costTokens: true },
        });
        if (run === null) throw erreurMotif("reserve_impossible");
        if (run.maxCostUsd === null) throw erreurMotif("plafond_absent");

        const langue = langueDeLEtape(null, demande.stepKey ?? null);
        // Français : le plafond du run. Autre langue : SON plafond (`costTokens.plafondsLangues`,
        // D-203 §4), sinon 20 $. La dépense comparée est celle de CETTE langue seulement.
        let plafond =
          langue === "fr"
            ? decimalVersNano(run.maxCostUsd.toString())
            : plafondLangueNano(run.costTokens, langue);
        if (plafond === null) throw erreurMotif("reserve_impossible");
        if (options.enveloppe !== undefined && options.enveloppe < plafond) {
          plafond = options.enveloppe;
        }
        const parLangue = await depenseParLangue(tx, options.bookId);
        const depense = parLangue.get(langue) ?? 0n;
        if (depense + demande.montantMax > plafond) {
          throw erreurPlafond(plafond, depense, demande.montantMax);
        }

        if (options.sauvegarde !== undefined) {
          let total = 0n;
          for (const nano of parLangue.values()) total += nano;
          const depuis = total - (depenseALaSauvegarde ?? 0n);
          const limite = options.sauvegarde.limiteNano ?? ENVELOPPE_SAUVEGARDE_NANO;
          if (depuis > 0n && depuis + demande.montantMax > limite) {
            throw new SauvegardeRequise();
          }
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

  return {
    get dernierRefus() {
      return dernierRefus;
    },

    noterSauvegarde(depenseNano: bigint): void {
      depenseALaSauvegarde = depenseNano;
    },

    appelsLances: () => reservesFaites,

    async reserver(demande: DemandeReserve): Promise<string> {
      if (options.echeance !== undefined && maintenant() > options.echeance) {
        throw refuser(erreurMotif("echeance"));
      }
      for (let tour = 1; ; tour += 1) {
        try {
          const id = await reserverUneFois(demande);
          reservesFaites += 1;
          // PR 63, point 7 : une réserve UNIQUE plus grande que l'enveloppe passe sans archive
          // (rien n'était à sauvegarder). Elle est donc sauvegardée APRÈS son écriture et AVANT
          // l'appel : l'archive la connaît. Sauvegarde impossible : la réserve est rendue, aucun appel.
          if (
            options.sauvegarde !== undefined &&
            demande.montantMax > (options.sauvegarde.limiteNano ?? ENVELOPPE_SAUVEGARDE_NANO)
          ) {
            let sauvee = false;
            try {
              sauvee = await options.sauvegarde.demander();
            } catch {
              sauvee = false;
            }
            if (!sauvee) {
              await prisma.llmCall.update({
                where: { id },
                data: { outcome: "annulee", costUsd: nanoVersDecimal(0n) },
              });
              throw erreurMotif("reserve_impossible");
            }
          }
          return id;
        } catch (erreur) {
          if (erreur instanceof SauvegardeRequise && options.sauvegarde !== undefined) {
            // Hors transaction : le verrou du livre est libre pendant que la sauvegarde se fait.
            let sauvee = false;
            if (tour < TOURS_SAUVEGARDE_MAX) {
              try {
                sauvee = await options.sauvegarde.demander();
              } catch {
                sauvee = false;
              }
            }
            if (sauvee) continue;
            throw refuser(erreurMotif("reserve_impossible"));
          }
          // Une erreur qui n'est pas un refus de la garde : on ne sait pas si la réserve est écrite.
          if (!(erreur instanceof ErreurGarde)) reservesFaites += 1;
          throw refuser(erreur instanceof ErreurGarde ? erreur : erreurMotif("reserve_impossible"));
        }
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
