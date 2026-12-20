/**
 * Schémas du livre en `clarte-1` : branchement dans le worker (tâche 6.2-B2, D-197).
 *
 * Fonctions de décision et d'écriture partagées par `execute.ts` (I2), `visuals.ts` (rendu,
 * contrôle J11, CONTROLE-SCHEMAS) et `fabrication.ts` (images, figures planifiées). Le module
 * pur de dessin et de retrait du texte est `schemas.ts` / `retrait-schema.ts` (6.2-B1).
 */

import { createHash } from "node:crypto";
import { formatDuLivre, TRIM_FORMATS } from "@bookforge/fabrication";
import type { PrismaClient } from "@bookforge/db";
import { zoneTexteDuFormat, type OptionsDessin } from "@bookforge/visuals";
import { retirerSchemaDetaille } from "./retrait-schema.js";

/** Au plus huit schémas par livre, aucun minimum (consigne 6.2-B2, point 9). */
export const MAX_SCHEMAS = 8;
/** Trois refus du juge d'image = retrait du schéma, jamais un schéma de secours. */
export const MAX_REFUS_SCHEMA = 3;

/** Le n-ième schéma du plan A5 dépasse-t-il le plafond ? (Il n'est ni dessiné ni gardé.) */
export const schemaAuDela = (rang: number): boolean => rang > MAX_SCHEMAS;

/**
 * Le dessin pour le papier RÉEL du livre : colonne de texte et demi-hauteur du format choisi,
 * gouttière du nombre de pages. Un format absent est le 6×9 historique (celui que la
 * fabrication utilise alors aussi) ; un format inconnu lève une erreur claire.
 */
export function optionsDessinDuLivre(
  trimFormat: string | null | undefined,
  pageCount: number,
  mode: "imprime" | "ebook",
): OptionsDessin {
  const format = formatDuLivre(trimFormat) ?? TRIM_FORMATS["6x9"];
  const zone = zoneTexteDuFormat(format, pageCount);
  return {
    largeurMm: Math.min(zone.largeurMm, 200),
    hauteurMaxMm: Math.min(zone.hauteurMaxMm, 115),
    mode,
  };
}

/** Empreinte du passage jugé : ce qui dit « le texte autour du schéma a changé ». */
export const empreintePassage = (passage: string): string =>
  createHash("sha256").update(passage, "utf8").digest("hex");

/** Le passage où la figure est appelée : même fenêtre que l'extrait donné au concepteur (I2). */
export function passageDeLaFigure(contenu: string, figKey: string): string {
  const appel = contenu.indexOf(`{{fig:${figKey}}}`);
  if (appel === -1) return contenu.slice(0, 2_500);
  return contenu.slice(Math.max(0, appel - 1_200), appel + 1_300);
}

const RENVOI = /\b(?:sch[ée]ma|figure|fig\.|illustration|dessin|ci-dessous|ci-contre)\b/iu;

/**
 * La phrase du paragraphe qui précède la balise et qui renvoie au schéma : seulement s'il n'y en
 * a qu'une. Zéro ou plusieurs : `undefined`, on ne devine pas (le retrait signalera alors la
 * phrase restante au lieu de la supprimer au hasard).
 */
export function phraseDeRenvoiProbable(contenu: string, figKey: string): string | undefined {
  const balise = `{{fig:${figKey}}}`;
  const i = contenu.indexOf(balise);
  if (i === -1) return undefined;
  const paragraphes = contenu.slice(0, i).split(/\n{2,}/);
  const avant =
    paragraphes[paragraphes.length - 1]?.trim() === ""
      ? paragraphes[paragraphes.length - 2]
      : paragraphes[paragraphes.length - 1];
  if (avant === undefined) return undefined;
  const phrases = avant.match(/[^.!?…]+[.!?…]+(?=\s|$)|[^.!?…]+$/gu)?.map((p) => p.trim()) ?? [];
  const candidates = phrases.filter((p) => RENVOI.test(p));
  return candidates.length === 1 ? candidates[0] : undefined;
}

/** Les types d'asset écartés : sortis de toutes les requêtes `schema` / `chart` par construction. */
export const TYPE_ECARTE = { schema: "schema_ecarte", chart: "chart_ecarte" } as const;

export interface ResultatRetraitLivre {
  /** Le texte du chapitre a changé (une nouvelle version a été écrite). */
  versionCreee: boolean;
  /** L'asset (s'il existait) a été écarté. */
  assetEcarte: boolean;
  renvoiIntrouvable: boolean;
  legendeIncertaine: boolean;
}

/**
 * Retire une figure du livre : balise, légende et renvoi du texte du chapitre (nouvelle
 * `ChapterVersion`) ET asset écarté, dans UNE transaction. Rejouable : balise déjà absente =
 * aucune nouvelle version ; asset déjà écarté = rien. Une coupure au milieu ne laisse donc
 * jamais un texte sans balise avec une image encore approuvable, ni l'inverse.
 */
export async function retirerSchemaDuLivre(
  prisma: PrismaClient,
  entree: {
    bookId: string;
    figKey: string;
    producedBy?: string;
    /** Le message unique de la figure retirée : retenu pour ne pas la reproposer telle quelle. */
    message?: string;
  },
): Promise<ResultatRetraitLivre> {
  return prisma.$transaction(async (tx) => {
    let versionCreee = false;
    let renvoiIntrouvable = false;
    let legendeIncertaine = false;
    const chapitres = await tx.chapter.findMany({
      where: { bookId: entree.bookId, language: "fr", currentVersionId: { not: null } },
      select: {
        id: true,
        currentVersion: {
          select: { id: true, number: true, content: true, wordCount: true, summary: true },
        },
      },
    });
    for (const chapitre of chapitres) {
      const courante = chapitre.currentVersion;
      if (courante === null || !courante.content.includes(`{{fig:${entree.figKey}}}`)) continue;
      const phrase = phraseDeRenvoiProbable(courante.content, entree.figKey);
      const r = retirerSchemaDetaille(courante.content, entree.figKey, phrase);
      renvoiIntrouvable ||= r.renvoiIntrouvable;
      legendeIncertaine ||= r.legendeIncertaine;
      if (r.texte === courante.content) continue;
      const derniere = await tx.chapterVersion.findFirst({
        where: { chapterId: chapitre.id },
        orderBy: { number: "desc" },
        select: { number: true },
      });
      const nouvelle = await tx.chapterVersion.create({
        data: {
          chapterId: chapitre.id,
          number: (derniere?.number ?? courante.number) + 1,
          content: r.texte,
          wordCount: r.texte.split(/\s+/).filter(Boolean).length,
          producedBy: entree.producedBy ?? "retrait-schema",
          summary: courante.summary,
          diffFromId: courante.id,
        },
        select: { id: true },
      });
      await tx.chapter.update({
        where: { id: chapitre.id },
        data: { currentVersionId: nouvelle.id },
      });
      versionCreee = true;
    }
    const assets = await tx.asset.findMany({
      where: { bookId: entree.bookId, figKey: entree.figKey, type: { in: ["schema", "chart"] } },
      select: { id: true, type: true },
    });
    const memoire = JSON.stringify({ ecarte: { message: entree.message ?? null } });
    for (const asset of assets) {
      await tx.asset.update({
        where: { id: asset.id },
        data: {
          type: asset.type === "chart" ? TYPE_ECARTE.chart : TYPE_ECARTE.schema,
          approved: false,
          ...(entree.message === undefined ? {} : { sourceCode: memoire }),
        },
      });
    }
    return { versionCreee, assetEcarte: assets.length > 0, renvoiIntrouvable, legendeIncertaine };
  });
}

/** Les `figKey` écartés du livre (relus en base : sûr après une coupure). */
export async function figKeysEcartees(prisma: PrismaClient, bookId: string): Promise<string[]> {
  const rows = await prisma.asset.findMany({
    where: { bookId, type: { in: [TYPE_ECARTE.schema, TYPE_ECARTE.chart] } },
    select: { figKey: true },
  });
  return rows.flatMap((r) => (r.figKey === null ? [] : [r.figKey]));
}

/**
 * Les figures écartées avec le message unique qu'elles portaient (`null` : inconnu). Sert à ne
 * pas reproposer une figure retirée, sauf si le plan A5 la reprend pour un message nouveau.
 */
export async function figuresEcarteesAvecMessage(
  prisma: PrismaClient,
  bookId: string,
): Promise<Map<string, string | null>> {
  const rows = await prisma.asset.findMany({
    where: { bookId, type: { in: [TYPE_ECARTE.schema, TYPE_ECARTE.chart] } },
    select: { figKey: true, sourceCode: true },
  });
  const carte = new Map<string, string | null>();
  for (const r of rows) {
    if (r.figKey === null) continue;
    let message: string | null = null;
    try {
      const m = (JSON.parse(r.sourceCode ?? "null") as { ecarte?: { message?: unknown } } | null)
        ?.ecarte?.message;
      if (typeof m === "string") message = m;
    } catch {
      /* mémoire absente ou ancienne : message inconnu */
    }
    carte.set(r.figKey, message);
  }
  return carte;
}

/** La figure écartée est-elle encore la même ? Message inconnu = la même (on ne devine pas neuf). */
export function memeFigureEcartee(
  ecartees: ReadonlyMap<string, string | null> | undefined,
  figKey: string,
  singleMessage: string,
): boolean {
  if (ecartees === undefined || !ecartees.has(figKey)) return false;
  const memorise = ecartees.get(figKey) ?? null;
  return memorise === null || memorise.trim() === singleMessage.trim();
}

/**
 * Toutes les figures retirées du livre : assets écartés en base, ET figures retirées sans asset
 * (refus du concepteur, au-delà du plafond) lues dans les sorties de `RENDU:visuel:n`, d'I5 et de
 * CONTROLE-SCHEMAS. La fabrication en retire les figures attendues du plan.
 */
export async function figKeysRetirees(
  prisma: PrismaClient,
  bookId: string,
  sorties: ReadonlyMap<string, unknown>,
): Promise<string[]> {
  const toutes = new Set(await figKeysEcartees(prisma, bookId));
  for (const [cle, sortie] of sorties) {
    if (sortie === null || typeof sortie !== "object") continue;
    const o = sortie as { retire?: unknown; figKey?: unknown; retires?: unknown };
    if (/^RENDU:visuel:\d+$/.test(cle) && o.retire === true && typeof o.figKey === "string") {
      toutes.add(o.figKey);
    }
    if ((cle === "I5" || cle === "CONTROLE-SCHEMAS") && Array.isArray(o.retires)) {
      for (const f of o.retires) if (typeof f === "string") toutes.add(f);
    }
  }
  return [...toutes];
}
