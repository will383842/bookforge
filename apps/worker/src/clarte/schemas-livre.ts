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

/** Le nom d'un dessin, avec son déterminant (« le schéma », « cette figure », « l'illustration »). */
const DET_NOM =
  "(?:(?:le|la|ce|cet|cette|les|ces)\\s+|l['’])(?:sch[ée]ma|diagramme|figure|dessin)s?";
const PLACE = "(?:ci-dessous|ci-dessus|ci-contre|suivante?|que voici)";
/**
 * FORMES EXACTES de renvoi, rien d'autre (PR 61, deuxième passage, point 2). Une phrase n'est
 * supprimée que si elle est ENTIÈREMENT l'une de ces formes ; le moindre mot de plus (virgule,
 * « et », « puis », « pour », « avant », « après », deux-points, point-virgule, second verbe) la
 * fait garder et signaler. En cas de doute : garder. Jamais sur le seul mot « figure » ou
 * « dessin » : « Le courage figure parmi les vertus » n'est pas un renvoi.
 *
 *  1. « Voir | Regarde | Observe | Consulte (et leurs formes) + le schéma [ci-dessous]. »
 *  2. « Le schéma [ci-dessous | ci-dessus | suivant] montre | résume | illustre… + [complément
 *     de la liste fermée]. »
 */
const IMPERATIF =
  "(?:voir|regarde|regardez|regarder|regardons|observe|observez|observer|observons|consulte|consultez|consulter)";
const VERBE_SUJET =
  "(?:montre|résume|illustre|présente|représente|récapitule|synthétise|schématise)(?:nt)?";
const NOMBRE = "(?:deux|trois|quatre|cinq|six|sept|huit|grandes|principales)";
/** Les seuls compléments admis après le verbe : un objet court, de liste fermée. */
const COMPLEMENT =
  "(?:tout|l['’]essentiel|l['’]ensemble|l['’]ordre à suivre|le (?:principe|processus|cycle|déroulement|plan|chemin)|la (?:méthode|démarche|règle|procédure|marche à suivre)|les (?:" +
  NOMBRE +
  "\\s+)?(?:étapes|gestes|règles|phases|idées|points))";
const RENVOI_IMPERATIF = new RegExp(
  `^${IMPERATIF}\\s+${DET_NOM}(?:\\s+${PLACE})?\\s*[.!?…]+$`,
  "iu",
);
const RENVOI_SUJET = new RegExp(
  `^${DET_NOM}(?:\\s+${PLACE})?\\s+(?:(?:te|vous|nous)\\s+)?${VERBE_SUJET}(?:\\s+${COMPLEMENT})?\\s*[.!?…]+$`,
  "iu",
);
const estRenvoiPur = (phrase: string): boolean =>
  RENVOI_IMPERATIF.test(phrase) || RENVOI_SUJET.test(phrase);

/** Abréviations après lesquelles un point ne finit PAS la phrase. */
const ABREVIATIONS = new Set([
  "m",
  "mm",
  "mme",
  "mmes",
  "mlle",
  "mlles",
  "dr",
  "pr",
  "me",
  "mes",
  "st",
  "ste",
  "cf",
  "p",
  "pp",
  "ex",
  "env",
  "fig",
  "n",
  "no",
  "vs",
  "av",
  "apr",
  "éd",
  "ed",
  "vol",
  "chap",
  "art",
  "tél",
]);

/** Découpe un paragraphe en phrases, sans couper « 1.5 », « 2,3 » ni une abréviation. */
function phrasesDuParagraphe(paragraphe: string): string[] {
  const phrases: string[] = [];
  let debut = 0;
  for (let i = 0; i < paragraphe.length; i += 1) {
    const c = paragraphe[i] as string;
    if (c !== "." && c !== "!" && c !== "?" && c !== "…") continue;
    let fin = i;
    while (/[.!?…»"'”’)*_]/u.test(paragraphe[fin + 1] ?? "")) fin += 1;
    const suite = paragraphe[fin + 1];
    // Un nombre décimal (« 1.5 ») ou une adresse n'a pas d'espace après le point.
    if (suite !== undefined && !/\s/.test(suite)) continue;
    if (c === ".") {
      const mot = /([\p{L}]+)$/u.exec(paragraphe.slice(0, i))?.[1]?.toLowerCase();
      if (mot !== undefined && (ABREVIATIONS.has(mot) || mot.length === 1)) continue;
    }
    phrases.push(paragraphe.slice(debut, fin + 1));
    debut = fin + 1;
    i = fin;
  }
  if (debut < paragraphe.length) phrases.push(paragraphe.slice(debut));
  return phrases.map((p) => p.trim()).filter((p) => p !== "");
}

/** Puce ou numéro en tête : l'élément d'une liste n'est jamais supprimé. */
const ELEMENT_DE_LISTE = /^\s*(?:[-*+•–—]|\d+[.)])\s/u;

const LIGNE_LEGENDE = /^\s*[*_]*\s*(?:Figure|Fig\.)\s*\d*\s*[—–:-]/u;

const PARAGRAPHE_INDENTE = /^(?: {2,}|\t)/u;

/** Un paragraphe indenté qui suit une puce (liste « lâche ») appartient à la liste. */
function estSousUnElementDeListe(paragraphes: string[], j: number): boolean {
  let k = j;
  while (k >= 0 && PARAGRAPHE_INDENTE.test(paragraphes[k] ?? "")) k -= 1;
  return k >= 0 && k !== j && ELEMENT_DE_LISTE.test(paragraphes[k] ?? "");
}

export interface RenvoiCherche {
  /** L'unique phrase qui ne fait que renvoyer au schéma (avant OU après la balise). */
  phrase?: string;
  /** Aucune ou plusieurs candidates : le texte est gardé, l'appelant le signale. */
  doute: boolean;
  /** La balise est au milieu d'une phrase : on n'ôte que la balise. */
  baliseDansPhrase: boolean;
}

/**
 * Cherche la phrase de renvoi AVANT et APRÈS la balise (paragraphes voisins). Une seule candidate
 * pure : on la rend. Aucune, ou plusieurs : on ne devine pas, `doute` est vrai.
 */
export function chercherRenvoi(contenu: string, figKey: string): RenvoiCherche {
  const balise = `{{fig:${figKey}}}`;
  const paragraphes = contenu.split(/\n{2,}/);
  const rang = paragraphes.findIndex((p) => p.includes(balise));
  if (rang === -1) return { doute: false, baliseDansPhrase: false };
  const lignes = (paragraphes[rang] as string).split("\n");
  const seule = lignes.some((l) => l.trim() === balise);
  if (!seule) return { doute: true, baliseDansPhrase: true };
  // Une autre balise de figure dans le MÊME paragraphe : la phrase voisine peut viser celle-là.
  if (lignes.some((l) => l.includes("{{fig:") && !l.includes(balise))) {
    return { doute: true, baliseDansPhrase: false };
  }
  const candidates: string[] = [];
  for (const j of [rang - 1, rang + 1]) {
    const paragraphe = paragraphes[j];
    if (paragraphe === undefined) continue;
    const sansLegende = paragraphe
      .split("\n")
      .filter((l) => !LIGNE_LEGENDE.test(l))
      .join("\n")
      .trim();
    // PR 61, finitions, point 1 : la phrase doit être SEULE dans son paragraphe, et aucune autre
    // balise de figure ne doit se trouver dans ce paragraphe ni dans le précédent ou le suivant
    // (hors celle du schéma retiré). Une puce n'est jamais un renvoi pur (les formes exactes sont
    // ancrées au premier mot) ; reste la suite indentée d'une puce, qui fait partie de la liste.
    if (estSousUnElementDeListe(paragraphes, j)) continue;
    const autreBalise = [j - 1, j, j + 1].some(
      (k) => k !== rang && (paragraphes[k] ?? "").includes("{{fig:"),
    );
    if (autreBalise) continue;
    const phrases = phrasesDuParagraphe(sansLegende);
    const [phrase] = phrases;
    if (phrases.length === 1 && phrase !== undefined && estRenvoiPur(phrase)) {
      candidates.push(phrase);
    }
  }
  const [unique] = candidates;
  return candidates.length === 1 && unique !== undefined
    ? { phrase: unique, doute: false, baliseDansPhrase: false }
    : { doute: true, baliseDansPhrase: false };
}

/** La phrase de renvoi, seulement s'il n'y en a qu'une ; `undefined` sinon (on ne devine pas). */
export function phraseDeRenvoiProbable(contenu: string, figKey: string): string | undefined {
  return chercherRenvoi(contenu, figKey).phrase;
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
    /** Pourquoi la figure part, en phrase simple : écrite au journal du livre à CHAQUE retrait. */
    raison: string;
    /** Le message unique de la figure retirée : retenu pour ne pas la reproposer telle quelle. */
    message?: string;
  },
): Promise<ResultatRetraitLivre> {
  return prisma.$transaction(async (tx) => {
    let versionCreee = false;
    let renvoiIntrouvable = false;
    let legendeIncertaine = false;
    const doutes: Record<string, unknown>[] = [];
    const chapitres = await tx.chapter.findMany({
      where: { bookId: entree.bookId, currentVersionId: { not: null } },
      select: {
        id: true,
        position: true,
        language: true,
        currentVersion: {
          select: { id: true, number: true, content: true, wordCount: true, summary: true },
        },
      },
    });
    for (const chapitre of chapitres) {
      const courante = chapitre.currentVersion;
      if (courante === null || !courante.content.includes(`{{fig:${entree.figKey}}}`)) continue;
      // La phrase de renvoi n'est cherchée qu'en français ; dans une autre langue la balise et la
      // légende partent, la phrase reste et le doute est signalé.
      const francais = chapitre.language === "fr";
      const renvoi: RenvoiCherche = francais
        ? chercherRenvoi(courante.content, entree.figKey)
        : {
            doute: true,
            baliseDansPhrase: chercherRenvoi(courante.content, entree.figKey).baliseDansPhrase,
          };
      const r = retirerSchemaDetaille(courante.content, entree.figKey, renvoi.phrase);
      const doute = r.renvoiIntrouvable || (renvoi.doute && !renvoi.baliseDansPhrase);
      renvoiIntrouvable ||= doute;
      legendeIncertaine ||= r.legendeIncertaine;
      if (doute || renvoi.baliseDansPhrase || r.legendeIncertaine) {
        doutes.push({
          chapitre: chapitre.position,
          langue: chapitre.language,
          renvoiIntrouvable: doute,
          baliseDansPhrase: renvoi.baliseDansPhrase,
          legendeIncertaine: r.legendeIncertaine,
        });
      }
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
    // Le nom de la figure dans le journal : « Graphique » pour un graphique, « Schéma » sinon. Un
    // rejeu (asset déjà écarté) relit le type écarté, pour ne pas changer de nom.
    const dejaEcartes =
      assets.length > 0
        ? []
        : await tx.asset.findMany({
            where: {
              bookId: entree.bookId,
              figKey: entree.figKey,
              type: { in: [TYPE_ECARTE.schema, TYPE_ECARTE.chart] },
            },
            select: { type: true },
          });
    const estGraphique = [...assets, ...dejaEcartes].some(
      (a) => a.type === "chart" || a.type === TYPE_ECARTE.chart,
    );
    const nomFigure = estGraphique ? "Graphique" : "Schéma";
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
    // UN événement à chaque retrait réel (texte changé, asset écarté ou doute) : la raison en phrase
    // simple, et le doute éventuel avec le chapitre et la langue. Un rejeu sans effet n'écrit rien.
    if (versionCreee || assets.length > 0 || doutes.length > 0) {
      const premier = doutes[0];
      const baliseDansPhrase = doutes.some((d) => d["baliseDansPhrase"] === true);
      const suite = baliseDansPhrase
        ? " La balise était au milieu d'une phrase : seule la balise est ôtée, la phrase reste."
        : renvoiIntrouvable
          ? " La phrase qui renvoyait au schéma n'a pas pu être identifiée sans doute : le texte est gardé."
          : "";
      await tx.appEvent.create({
        data: {
          level: doutes.length > 0 ? "warn" : "info",
          scope: `livre:${entree.bookId}`,
          message: `${nomFigure} « ${entree.figKey} » retiré du livre : ${entree.raison}${suite}`,
          data: {
            bookId: entree.bookId,
            figKey: entree.figKey,
            raison: entree.raison,
            ...(premier === undefined ? {} : { chapitre: premier["chapitre"] }),
            chapitres: doutes,
            renvoiIntrouvable,
            baliseDansPhrase,
            legendeIncertaine,
          } as never,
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
