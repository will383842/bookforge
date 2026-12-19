/**
 * Quelle image montrent les vues « face » et « dépliée » (tâche 3.8g, points 5 à 7).
 * Pur : testé sans navigateur. Règle tranchée par le pilote : l'image déposée en dernier
 * l'emporte dans TOUTES les vues, et l'écran dit laquelle est montrée.
 */
export interface ImageGardeeVue {
  readonly format: "png" | "jpeg";
  /** Empreinte courte des octets : change à chaque dépôt, évite l'image périmée du navigateur. */
  readonly version: string;
  readonly largeurPx: number;
  readonly hauteurPx: number;
}

export type VueImage =
  | { genre: "aucune" }
  | { genre: "livre"; url: string }
  | { genre: "deposee"; url: string }
  | { genre: "deposee_moitie"; url: string; largeurPx: number; hauteurPx: number };

export interface VuesChoisies {
  face: VueImage;
  depliee: VueImage;
  /** La phrase qui dit quelle image est montrée ; `null` s'il n'y en a aucune. */
  legende: string | null;
}

export function choisirVues(entree: {
  urlLivre: string | null;
  gardee: ImageGardeeVue | null;
  urlGardee: string;
}): VuesChoisies {
  const { urlLivre, gardee, urlGardee } = entree;
  if (gardee !== null) {
    const url = `${urlGardee}?v=${encodeURIComponent(gardee.version)}`;
    return {
      face: {
        genre: "deposee_moitie",
        url,
        largeurPx: gardee.largeurPx,
        hauteurPx: gardee.hauteurPx,
      },
      depliee: { genre: "deposee", url },
      legende:
        urlLivre === null
          ? "Image montrée : celle que tu as déposée sur ce PC."
          : "Image montrée : celle que tu as déposée sur ce PC. Elle remplace celle du livre dans toutes les vues.",
    };
  }
  if (urlLivre !== null) {
    return {
      face: { genre: "livre", url: urlLivre },
      depliee: { genre: "aucune" },
      legende: "Image montrée : celle du livre, telle que le moteur l'a rangée.",
    };
  }
  return { face: { genre: "aucune" }, depliee: { genre: "aucune" }, legende: null };
}

/**
 * La vue « face » approchée montre la moitié DROITE de l'image déposée. La boîte a le rapport
 * de cette moitié ; l'image, deux fois plus large que la boîte, est décalée d'une moitié de
 * sa propre largeur vers la gauche : c'est bien la moitié droite qui reste visible.
 */
export function styleFaceApprochee(cotes: { largeurPx: number; hauteurPx: number }): {
  boite: { aspectRatio: string };
  image: { width: string; transform: string };
} {
  const valide = cotes.largeurPx > 0 && cotes.hauteurPx > 0;
  return {
    boite: { aspectRatio: valide ? `${cotes.largeurPx / 2} / ${cotes.hauteurPx}` : "3 / 4" },
    image: { width: "200%", transform: "translateX(-50%)" },
  };
}
