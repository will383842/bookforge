/**
 * LA table unique des formats du broché (tâche 6.3) : page, marges, corps, interligne,
 * gouttière, couverture et dos dérivent TOUS d'ici. Aucune cote de format ne vit ailleurs.
 *
 * Trois formats standard et le poche 11 × 18 cm (4,33 × 7,09 po, taille personnalisée KDP,
 * tâche 6.8, D-174). Trois formats, ceux que KDP annonce comme standard (`fabrication.md` §4, « Formats,
 * marges » : « trois formats standard ; gouttière 0,375 à 0,875 po », vérifié). La clé est
 * la valeur stockée dans `Book.trimFormat`.
 *
 * ── CE QUI EST CONFIRMÉ, CE QUI NE L'EST PAS ────────────────────────────────────────────
 * Confirmé par les documents du dossier : les trois formats, la plage de gouttière
 * (0,375 à 0,875 po), le palier « plus de 700 pages = 0,875 po », le corps minimal 7 pt.
 * `A_CONFIRMER` liste le reste, JAMAIS présenté comme acquis : les marges extérieures,
 * haute et basse choisies ici sont des choix de composition (au-dessus du minimum que nous
 * connaissons), et les bornes intermédiaires de la gouttière (150, 400, 700 pages) sont
 * celles de l'ancien rendu, conservées parce qu'elles ne descendent jamais sous les
 * minimums publiés par KDP à notre connaissance — non rouverts à la source ici.
 */

import { z } from "zod";

export const TRIM_FORMAT_IDS = ["5x8", "5.5x8.5", "6x9", "4.33x7.09"] as const;
export type TrimFormatId = (typeof TRIM_FORMAT_IDS)[number];

export interface TrimFormat {
  id: TrimFormatId;
  /** Libellé affiché (« 5,5 × 8,5 pouces »). */
  libelle: string;
  widthIn: number;
  heightIn: number;
  /** Marges de la page, en pouces. `outerIn` est la marge côté coupe ; l'intérieur est la gouttière. */
  marges: { topIn: number; bottomIn: number; outerIn: number };
  /** Corps du texte courant et interligne, en points. */
  corpsPt: number;
  lignePt: number;
  /** Hauteur maximale d'une figure dans le texte, en pouces. */
  figureMaxIn: number;
}

/**
 * Le 6×9 reprend à l'identique le rendu historique (corps 10,5 pt, interligne 18 pt, marges
 * 0,6 / 0,75 / 0,5). Les deux autres formats réduisent corps et interligne dans la même
 * proportion que la page, pour garder une colonne de 58 à 68 signes (50-85 contrôlé).
 */
export const TRIM_FORMATS: Readonly<Record<TrimFormatId, TrimFormat>> = {
  "5x8": {
    id: "5x8",
    libelle: "5 × 8 pouces",
    widthIn: 5,
    heightIn: 8,
    marges: { topIn: 0.55, bottomIn: 0.7, outerIn: 0.4 },
    corpsPt: 10,
    lignePt: 16.5,
    figureMaxIn: 4.9,
  },
  "5.5x8.5": {
    id: "5.5x8.5",
    libelle: "5,5 × 8,5 pouces",
    widthIn: 5.5,
    heightIn: 8.5,
    marges: { topIn: 0.575, bottomIn: 0.725, outerIn: 0.45 },
    corpsPt: 10.25,
    lignePt: 17.25,
    figureMaxIn: 5.2,
  },
  // Poche : corps de 9 pt (plancher). Colonne mesurée au rendu réel : 55 signes à 150 pages,
  // 53 à 400, 51 à 700, 49 au-delà (refusé par le contrôle d'empagement, voir D-174). Marge
  // extérieure 0,375 po (minimum KDP avec fond perdu) ; marge basse 0,65 po pour que l'encre
  // du folio reste à 6,85 mm du bord au moins (mesuré : 7,14 mm).
  "4.33x7.09": {
    id: "4.33x7.09",
    libelle: "Poche, 11 × 18 cm",
    widthIn: 4.33,
    heightIn: 7.09,
    marges: { topIn: 0.5, bottomIn: 0.65, outerIn: 0.375 },
    corpsPt: 9,
    lignePt: 14.5,
    figureMaxIn: 3.9,
  },
  "6x9": {
    id: "6x9",
    libelle: "6 × 9 pouces",
    widthIn: 6,
    heightIn: 9,
    marges: { topIn: 0.6, bottomIn: 0.75, outerIn: 0.5 },
    corpsPt: 10.5,
    lignePt: 18,
    figureMaxIn: 5.5,
  },
};

/**
 * Ce que cette table ne prouve pas encore. Prouvé par les aides KDP G201834180 et
 * GVBQ3CMEQW3W2VL6 (lues le 20/12/2026) et donc retiré d'ici : largeur 4 à 8,5 po, hauteur
 * 6 à 11,69 po, marges extérieures d'au moins 0,375 po avec fond perdu, reliure 0,375 (24 à
 * 150 pages), 0,5 (151 à 300), 0,625 (301 à 500), 0,75 (501 à 700), 0,875 (701 à 828).
 * Le test `formats.test.ts` compare tous les formats et `gouttiereIn` à ces minimums.
 */
export const A_CONFIRMER: readonly string[] = [
  "Nombre maximal de pages d'une taille personnalisée : non publié (828 pages en noir et blanc selon nos souvenirs, pour les tailles standard).",
];

/** Valeur absente = livre d'avant la tâche 6.3 : le rendu historique s'applique, rien ne change. */
export function formatDuLivre(valeur: string | null | undefined): TrimFormat | undefined {
  if (valeur === null || valeur === undefined) return undefined;
  // `Object.hasOwn` : « constructor » ou « __proto__ » ne sont pas des formats.
  if (!Object.hasOwn(TRIM_FORMATS, valeur)) {
    throw new FormatInconnuError(valeur);
  }
  return (TRIM_FORMATS as Record<string, TrimFormat>)[valeur] as TrimFormat;
}

export class FormatInconnuError extends Error {
  constructor(valeur: string) {
    super(
      `Format de livre inconnu : « ${valeur.slice(0, 40)} ». ` +
        `Formats acceptés : ${TRIM_FORMAT_IDS.join(", ")}.`,
    );
    this.name = "FormatInconnuError";
  }
}

/**
 * Gouttière (marge côté reliure) selon le nombre de pages. Sur les paliers : jusqu'à 150
 * pages 0,5 po ; jusqu'à 400, 0,625 ; jusqu'à 700, 0,75 ; PLUS de 700 pages, 0,875 po — le
 * minimum que KDP exige au-delà (la gouttière de l'ancien rendu s'arrêtait à 0,75).
 */
export function gouttiereIn(pageCount: number): number {
  const pages = z.number().int().finite().positive().parse(pageCount);
  if (pages <= 150) return 0.5;
  if (pages <= 400) return 0.625;
  if (pages <= 700) return 0.75;
  return 0.875;
}

/**
 * Hauteur utile d'une page de titre ou de copyright : la hauteur de la zone de texte moins
 * 0,25 po (même retrait que l'ancien 7,4 po du 6×9).
 */
export function hauteurUtileIn(format: TrimFormat): number {
  return (
    Math.round((format.heightIn - format.marges.topIn - format.marges.bottomIn - 0.25) * 1000) /
    1000
  );
}

/**
 * Le CSS propre au format, appelé APRÈS la feuille du thème : il en redéfinit page, marges,
 * corps et hauteurs fixes. Le thème lui-même n'est pas touché, ce qui garantit qu'un livre
 * sans format se rend comme avant.
 */
export function cssDuFormat(format: TrimFormat, gouttiere: number): string {
  const { topIn, bottomIn, outerIn } = format.marges;
  const corps = format.corpsPt;
  const hauteur = hauteurUtileIn(format);
  const arrondi = (x: number): string => String(Math.round(x * 100) / 100);
  return [
    `:root { --corps: ${arrondi(corps)}pt; --ligne: ${arrondi(format.lignePt)}pt;` +
      ` --corps-legende: ${arrondi(corps * 0.8333)}pt; --corps-h3: ${arrondi(corps * 1.2)}pt;` +
      ` --corps-h2: ${arrondi(corps * 1.44)}pt; --corps-h1: ${arrondi(corps * 1.728)}pt;` +
      ` --gouttiere: ${gouttiere}in; }`,
    `@page { size: ${format.widthIn}in ${format.heightIn}in; margin-top: ${topIn}in; margin-bottom: ${bottomIn}in; }`,
    `@page :left { margin-left: ${outerIn}in; margin-right: ${gouttiere}in; }`,
    `@page :right { margin-left: ${gouttiere}in; margin-right: ${outerIn}in; }`,
    `figure img { max-height: ${format.figureMaxIn}in; }`,
    `section.piece.copyright { min-height: ${hauteur}in; }`,
    `section.piece.page-de-titre { height: ${hauteur}in; }`,
  ].join("\n");
}

/* ------------------------------------------------- la boucle gouttière / pages */

export class GouttiereInstableError extends Error {
  constructor(detail: string) {
    super(
      `La gouttière ne se stabilise pas : ${detail} Le livre n'est pas fabriqué avec une marge ` +
        `de reliure fausse ; allège ou allonge le texte pour sortir de la zone de bascule.`,
    );
    this.name = "GouttiereInstableError";
  }
}

export const PASSES_GOUTTIERE_MAX = 4;

/**
 * La gouttière dépend du nombre de pages, qui dépend de la gouttière. Boucle BORNÉE :
 * `rendre(pagesSuppose)` compose avec la gouttière de `pagesSuppose` et rend le compte réel.
 * Stable quand la gouttière du compte réel est celle avec laquelle on a composé. Un
 * palier déjà essayé et abandonné qui revient (oscillation) ou le plafond de passes atteint
 * = refus, jamais un fichier composé avec la mauvaise gouttière.
 */
export async function stabiliserGouttiere<T extends { pageCount: number }>(
  estimation: number,
  rendre: (pagesSuppose: number) => Promise<T>,
  maxPasses: number = PASSES_GOUTTIERE_MAX,
): Promise<{ resultat: T; passes: number }> {
  if (!Number.isInteger(maxPasses) || maxPasses < 1) {
    throw new RangeError("maxPasses doit être un entier positif.");
  }
  const essayees: number[] = [];
  let suppose = estimation;
  for (let passe = 1; passe <= maxPasses; passe += 1) {
    const utilisee = gouttiereIn(suppose);
    essayees.push(utilisee);
    const resultat = await rendre(suppose);
    if (gouttiereIn(resultat.pageCount) === utilisee) return { resultat, passes: passe };
    const prochaine = gouttiereIn(resultat.pageCount);
    if (essayees.includes(prochaine)) {
      throw new GouttiereInstableError(
        `avec ${String(resultat.pageCount)} pages la gouttière devrait être de ${String(prochaine)} po, ` +
          `mais ce palier a déjà été essayé et le compte de pages a rebasculé.`,
      );
    }
    suppose = resultat.pageCount;
  }
  throw new GouttiereInstableError(`aucun accord après ${String(maxPasses)} compositions.`);
}
