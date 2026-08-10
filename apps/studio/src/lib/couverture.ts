/**
 * LECTURE DE LA COUVERTURE COMPOSÉE (docs/11 §3-§4).
 *
 * `CoverDesign.layers` porte aujourd'hui deux formes : le modèle de l'ÉDITEUR décrit par
 * `coverLayersSchema` (docs/11 §3, D-012) et la COMPOSITION FIGÉE que la fabrication y
 * écrit depuis le lot 5. L'écart est daté en D-032. En attendant, le Studio doit lire la
 * seconde — c'est elle qui existe sur un livre réel — et il doit la lire avec un schéma,
 * pas avec un cast.
 *
 * La différence n'est pas théorique : les écrans castaient `layers` en un type qui déclarait
 * `number | undefined` alors qu'une colonne `Json` peut contenir `null`. Un `null` dans une
 * cote faisait tomber l'onglet Couverture ET le point de contrôle en erreur serveur — une
 * page 500 sur l'écran qui décide de publier. Ici, une géométrie douteuse rend `null`, et
 * l'écran le DIT.
 */

import { z } from "zod";

const rect = z
  .object({
    xMm: z.number().finite(),
    yMm: z.number().finite(),
    widthMm: z.number().finite().positive(),
    heightMm: z.number().finite().positive(),
  })
  .passthrough();

/**
 * La forme réellement écrite par `composerCouverture` (apps/worker/src/visuals.ts).
 * `.passthrough()` au premier niveau : la fabrication peut enrichir sa composition sans que
 * le Studio cesse de l'afficher — un écran de lecture n'a pas à interdire un champ de plus.
 * Les cotes qui DÉCIDENT, elles, sont exigées : sans dos ni compte de pages, la couverture
 * n'est pas imprimable, et l'afficher quand même serait la montrer fausse.
 */
const compositionSchema = z
  .object({
    svg: z.string().min(1),
    reserve: z.string().min(1).optional(),
    geometry: z
      .object({
        widthMm: z.number().finite().positive(),
        heightMm: z.number().finite().positive(),
        pageWidthMm: z.number().finite().positive().optional(),
        spineMm: z.number().finite().nonnegative(),
        bleedMm: z.number().finite().nonnegative().optional(),
        safetyMm: z.number().finite().nonnegative().optional(),
        spineSafetyMm: z.number().finite().nonnegative().optional(),
        safeArea: rect.optional(),
        barcodeZone: rect.optional(),
        spineTextAllowed: z.boolean(),
      })
      .passthrough(),
    direction: z.string().min(1),
    pageCountReference: z.number().int().positive(),
    exports: z.record(z.string()).optional(),
  })
  .passthrough();

export interface CouvertureLue {
  direction: string;
  pagesDeReference: number;
  geometrie: {
    widthMm: number;
    heightMm: number;
    pageWidthMm: number | null;
    spineMm: number;
    bleedMm: number | null;
    safetyMm: number | null;
    spineTextAllowed: boolean;
  };
  /** Surface où le texte a le droit de vivre, fond perdu et marge retirés. */
  zoneSure: { xMm: number; yMm: number; widthMm: number; heightMm: number } | null;
  /**
   * Ce que cette couverture ne garantit PAS, quand elle est partie quand même.
   * Aujourd hui un seul cas : l identité de démonstration du mode simulé (invariant 8).
   * Une réserve que l écran n affiche pas est une réserve qui n existe pas.
   */
  reserve: string | null;
  /** Gabarit du code-barres imprimé par KDP (docs/11 §4.4). */
  zoneCodeBarres: { xMm: number; yMm: number; widthMm: number; heightMm: number } | null;
  fichiers: Record<string, string>;
}

export function lireCouverture(brut: unknown): CouvertureLue | null {
  const parse = compositionSchema.safeParse(brut);
  if (!parse.success) return null;
  const { geometry } = parse.data;
  return {
    direction: parse.data.direction,
    pagesDeReference: parse.data.pageCountReference,
    geometrie: {
      widthMm: geometry.widthMm,
      heightMm: geometry.heightMm,
      pageWidthMm: geometry.pageWidthMm ?? null,
      spineMm: geometry.spineMm,
      bleedMm: geometry.bleedMm ?? null,
      safetyMm: geometry.safetyMm ?? null,
      spineTextAllowed: geometry.spineTextAllowed,
    },
    zoneSure: geometry.safeArea === undefined ? null : lireRect(geometry.safeArea),
    zoneCodeBarres: geometry.barcodeZone === undefined ? null : lireRect(geometry.barcodeZone),
    reserve: parse.data.reserve ?? null,
    fichiers: parse.data.exports ?? {},
  };
}

function lireRect(valeur: z.output<typeof rect>): {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
} {
  return {
    xMm: valeur.xMm,
    yMm: valeur.yMm,
    widthMm: valeur.widthMm,
    heightMm: valeur.heightMm,
  };
}
