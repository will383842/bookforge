/**
 * Le contrôle « full-wrap composé sur le pageCount réel » (docs/13 §2) et son recalcul
 * (tâche 6.10, D-188).
 *
 * Le dos de la couverture dépend du nombre de pages du PDF intérieur. La couverture est
 * composée AVANT la fabrication, sur une estimation ; le PDF dit ensuite le vrai compte. Si
 * l'écart sort de la tolérance du dos (8 pages, inchangée), le livre n'est pas fautif : la
 * couverture est recomposée UNE fois sur le compte réel, sans appel payant (la composition
 * I6 déjà payée est relue, rien n'est redemandé au modèle). Si elle reste hors tolérance,
 * ou si la recomposition échoue, le contrôle reste rouge, avec la cause.
 */

import { coverPageCountMismatch } from "@bookforge/fabrication";

export interface ControleCouverture {
  check: string;
  ok: boolean;
  detail: string;
}

export interface ResultatControleCouverture {
  /** Le contrôle à archiver ; absent quand aucune couverture n'est composée. */
  controle?: ControleCouverture;
  ok: boolean;
  /** Vrai si la couverture a été recomposée sur le compte réel. */
  recompose: boolean;
}

const NOM_DU_CONTROLE = "full-wrap composé sur le pageCount réel (docs/13 §2)";

export async function controlerLaCouverture(entree: {
  /** Le nombre de pages sur lequel la couverture a été composée ; absent = pas de couverture. */
  reference: number | undefined;
  /** Le nombre de pages du PDF intérieur qui vient d'être produit. */
  pageCount: number;
  /** Recompose la couverture sur ce compte et rend la nouvelle référence. Appelée une fois au plus. */
  recomposer: (pageCount: number) => Promise<number | undefined>;
}): Promise<ResultatControleCouverture> {
  const { reference, pageCount } = entree;
  if (reference === undefined) return { ok: true, recompose: false };

  const motif = coverPageCountMismatch(reference, pageCount);
  if (motif === undefined) {
    return {
      ok: true,
      recompose: false,
      controle: {
        check: NOM_DU_CONTROLE,
        ok: true,
        detail: `référence ${String(reference)}, réel ${String(pageCount)} : dans la tolérance du dos`,
      },
    };
  }

  let nouvelle: number | undefined;
  try {
    nouvelle = await entree.recomposer(pageCount);
  } catch (erreur) {
    const cause = erreur instanceof Error ? erreur.message : String(erreur);
    return {
      ok: false,
      recompose: false,
      controle: {
        check: NOM_DU_CONTROLE,
        ok: false,
        detail: `${motif} La recomposition sur le compte réel a échoué : ${cause}`,
      },
    };
  }

  const encore = nouvelle === undefined ? motif : coverPageCountMismatch(nouvelle, pageCount);
  if (nouvelle === undefined || encore !== undefined) {
    return {
      ok: false,
      recompose: true,
      controle: {
        check: NOM_DU_CONTROLE,
        ok: false,
        detail: `${encore ?? motif} (recomposée une fois sur ${String(pageCount)} pages, sans succès.)`,
      },
    };
  }
  return {
    ok: true,
    recompose: true,
    controle: {
      check: NOM_DU_CONTROLE,
      ok: true,
      detail:
        `couverture recomposée sur le compte réel : composée pour ${String(reference)} pages, ` +
        `le PDF intérieur en fait ${String(pageCount)}.`,
    },
  };
}
