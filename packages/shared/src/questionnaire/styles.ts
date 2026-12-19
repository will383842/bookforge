/**
 * Les styles d'écriture proposés à l'auteur (tâche 4a.1).
 *
 * `cle` est stable (elle est copiée dans le bref du livre). `libelle` n'existe que pour
 * l'écran de l'auteur : il n'entre dans aucune consigne. `profil` est le NOM du profil de
 * narration seedé (`NarrationProfile.name`) qui porte la mécanique.
 *
 * Le choix « d'après un livre » exige le titre ET l'auteur du livre modèle : ils servent à
 * l'écran, jamais à une consigne ni au livre (voir `controleInspiration`).
 */

export const STYLE_D_APRES_UN_LIVRE = "d-apres-un-livre" as const;

export const STYLES = [
  {
    cle: "fable-a-deux-mentors",
    libelle: "Une fable à deux mentors",
    profil: "Fable à deux mentors",
  },
  {
    cle: "frontal-provocateur",
    libelle: "Direct et provocateur",
    profil: "Frontal provocateur",
  },
  {
    cle: "anecdotes-bienveillantes",
    libelle: "Des anecdotes qui s'enchaînent, bienveillantes",
    profil: "Anecdotes en rafale bienveillantes",
  },
  {
    cle: "voix-de-l-auteur",
    libelle: "Ma propre voix",
    profil: "Williams Jullin",
  },
  {
    // Tant qu'aucune recette n'est dérivée du livre modèle (4a.3-B), le profil par défaut
    // sert de base : la recette du profil choisi.
    cle: STYLE_D_APRES_UN_LIVRE,
    libelle: "D'après un livre que j'aime",
    profil: "Anecdotes en rafale bienveillantes",
  },
] as const;

export type StyleCle = (typeof STYLES)[number]["cle"];

export const STYLE_CLES = STYLES.map((s) => s.cle) as [StyleCle, ...StyleCle[]];

export function styleParCle(cle: string): (typeof STYLES)[number] | undefined {
  return STYLES.find((s) => s.cle === cle);
}
