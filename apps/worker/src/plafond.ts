/**
 * PLAFOND PAR LANGUE (3.3-b b1, D-203 §4) : stockage, lecture, et gestionnaire `set-cap`.
 *
 * Sans migration : `PipelineRun.costTokens.plafondsLangues = { [langue]: centimes }`, sans `fr`
 * (le français reste `PipelineRun.maxCostUsd`), sur le précédent de `costTokens.modeles` (D-173).
 */
import {
  MESSAGE_PLAFOND_MAX,
  PLAFOND_LANGUE_MAX_CENTIMES,
  PLAFOND_TOTAL_MAX_CENTIMES,
  type CommandPayload,
} from "@bookforge/shared";
import type { PrismaClient } from "@bookforge/db";
import type { CommandDeps, CommandOutcome } from "./commands";

/** 1 centime = 0,01 $ = 10 000 000 nano-dollars. */
export const NANO_PAR_CENTIME = 10_000_000n;
/** Plafond d'une langue sans valeur propre : 20 $ (2 000 centimes). */
export const PLAFOND_LANGUE_DEFAUT_CENTIMES = 2000;

export type PlafondsLangues = Record<string, number>;

const LANGUE = /^[a-z]{2,3}(?:-[A-Za-z0-9]+)*$/;

function objet(valeur: unknown): Record<string, unknown> {
  return typeof valeur === "object" && valeur !== null && !Array.isArray(valeur)
    ? (valeur as Record<string, unknown>)
    : {};
}

/** Les plafonds de langue d'un run : langues valides, hors `fr`, centimes entiers > 0. */
export function plafondsLanguesDuRun(costTokens: unknown): PlafondsLangues {
  const brut = objet(objet(costTokens)["plafondsLangues"]);
  const sortie: PlafondsLangues = {};
  for (const [langue, valeur] of Object.entries(brut)) {
    if (langue === "fr" || !LANGUE.test(langue)) continue;
    if (typeof valeur === "number" && Number.isSafeInteger(valeur) && valeur > 0) {
      sortie[langue] = valeur;
    }
  }
  return sortie;
}

/** Le plafond d'une langue (hors français) en nano-dollars : sa valeur stockée, sinon 20 $. */
export function plafondLangueNano(costTokens: unknown, langue: string): bigint {
  const centimes = plafondsLanguesDuRun(costTokens)[langue] ?? PLAFOND_LANGUE_DEFAUT_CENTIMES;
  return BigInt(centimes) * NANO_PAR_CENTIME;
}

/** Pose les plafonds de langue dans `costTokens` sans rien perdre du reste. */
export function costTokensAvecPlafondsLangues(
  costTokens: unknown,
  plafonds: PlafondsLangues,
): Record<string, unknown> {
  const { plafondsLangues: _ancien, ...reste } = objet(costTokens);
  return Object.keys(plafonds).length === 0 ? reste : { ...reste, plafondsLangues: plafonds };
}

/** Un montant en dollars « 12 » ou « 12.34 » -> centimes entiers > 0, sinon null. */
export function usdVersCentimes(valeur: unknown): number | null {
  if (typeof valeur !== "string" || !/^\d{1,7}(\.\d{1,2})?$/.test(valeur)) return null;
  const [entier = "0", dec = ""] = valeur.split(".");
  const centimes = Number(entier) * 100 + Number(dec.padEnd(2, "0"));
  return centimes > 0 ? centimes : null;
}

export function centimesVersDecimal(centimes: number): string {
  return `${Math.floor(centimes / 100)}.${String(centimes % 100).padStart(2, "0")}`;
}

const echec = (message: string): CommandOutcome => ({ status: "failed", message });

type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

/**
 * `set-cap` : change le plafond du DERNIER run du livre, sous le même verrou `Book` que la garde.
 * Ne relance rien : un run en `paused_quota` reste en pause. Payload : `bookId`, puis soit
 * `totalUsd` (nouveau TOTAL), soit `langue` + `capUsd` (cette langue seulement).
 */
export async function setCap(
  deps: Pick<CommandDeps, "prisma"> & Partial<CommandDeps>,
  payload: CommandPayload,
): Promise<CommandOutcome> {
  const bookId = payload.bookId;
  if (bookId === undefined || bookId.length === 0) return echec("Le plafond doit viser un livre.");
  const avecLangue = payload.langue !== undefined || payload.capUsd !== undefined;
  const avecTotal = payload.totalUsd !== undefined;
  if (avecLangue === avecTotal) {
    return echec("Le plafond demande soit un total, soit une langue et son montant.");
  }
  const langue = payload.langue;
  const centimes = usdVersCentimes(avecTotal ? payload.totalUsd : payload.capUsd);
  if (centimes === null) {
    return echec(
      "Le plafond doit être un montant en dollars supérieur à 0, avec deux décimales au plus.",
    );
  }
  if (avecLangue) {
    if (langue === undefined || payload.capUsd === undefined || langue === "fr") {
      return echec(
        "Le plafond d'une langue exige la langue (autre que le français) et son montant.",
      );
    }
    if (centimes > PLAFOND_LANGUE_MAX_CENTIMES) return echec(MESSAGE_PLAFOND_MAX);
  } else if (centimes > PLAFOND_TOTAL_MAX_CENTIMES) {
    return echec(MESSAGE_PLAFOND_MAX);
  }

  return deps.prisma.$transaction(async (tx: Tx): Promise<CommandOutcome> => {
    // Même verrou que la garde de dépense : pas de course entre une réserve et ce changement.
    await tx.$queryRaw`SELECT id FROM "Book" WHERE id = ${bookId} FOR UPDATE`;
    const livre = await tx.book.findUnique({ where: { id: bookId }, select: { locales: true } });
    if (livre === null) return echec("Livre introuvable.");
    const run = await tx.pipelineRun.findFirst({
      where: { bookId },
      orderBy: { createdAt: "desc" },
      select: { id: true, maxCostUsd: true, costTokens: true },
    });
    if (run === null) return echec("Aucune écriture n'a encore été lancée.");
    const plafonds = plafondsLanguesDuRun(run.costTokens);

    if (avecLangue && langue !== undefined) {
      if (!livre.locales.includes(langue)) return echec("Cette langue n'est pas dans ce livre.");
      await tx.pipelineRun.update({
        where: { id: run.id },
        data: {
          costTokens: costTokensAvecPlafondsLangues(run.costTokens, {
            ...plafonds,
            [langue]: centimes,
          }) as never,
        },
      });
      return {
        status: "done",
        message: `Plafond de la langue ${langue} réglé à ${centimesVersDecimal(centimes)} $.`,
        details: { runId: run.id },
      };
    }

    const autres = livre.locales
      .filter((l) => l !== "fr")
      .reduce((somme, l) => somme + (plafonds[l] ?? PLAFOND_LANGUE_DEFAUT_CENTIMES), 0);
    const francais = centimes - autres;
    if (francais <= 0) {
      return echec(
        "Ce plafond est plus petit que celui des autres langues : augmente-le ou baisse d'abord une langue.",
      );
    }
    await tx.pipelineRun.update({
      where: { id: run.id },
      data: { maxCostUsd: centimesVersDecimal(francais) },
    });
    return {
      status: "done",
      message: `Plafond du livre réglé à ${centimesVersDecimal(centimes)} $ (français : ${centimesVersDecimal(francais)} $).`,
      details: { runId: run.id },
    };
  });
}
