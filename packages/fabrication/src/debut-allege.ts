/**
 * Le DÉBUT ALLÉGÉ des nouveaux livres (tâche 6.3) : titre, page légale, sommaire, puis le
 * premier texte. Le lecteur doit arriver au texte en 6 pages au plus.
 *
 * Cette fonction ne fait que RANGER les pièces : elle n'écrit, ne résume et n'invente
 * rien. Une pièce avant le premier texte est gardée en tête seulement si elle a un contenu
 * utile ; sinon elle passe à la fin du livre, intacte.
 */

/** Les pièces qui SONT le texte du livre : la première d'entre elles ferme le début. */
export const KINDS_TEXTE: ReadonlySet<string> = new Set(["introduction", "preambule", "chapitre"]);

/** Gardées en tête si elles ont un contenu à elles ; le reste du liminaire va à la fin. */
const KINDS_GARDABLES: Readonly<Record<string, number>> = {
  /** Une dédicace est courte par nature : un mot suffit. */
  dedicace: 1,
  /** Une préface qui ne dit presque rien n'a pas sa place devant le texte. */
  preface: 40,
  /**
   * Le mot de l'auteur aux lecteurs (« page 5 ») reste au début, même court : c'est lui qui
   * porte l'invitation de la page 5 quand elle existe.
   */
  "message-aux-lecteurs": 1,
};

/**
 * Au-delà, une préface n'est plus un seuil mais un chapitre : elle passe en fin de livre
 * (intacte) plutôt que de repousser le texte au-delà de la page 6. ~350 mots = une page.
 */
export const PREFACE_MOTS_MAX = 350;

export interface PieceRangeable {
  kind: string;
  content: string;
}

export function motsDe(texte: string): number {
  return texte.split(/\s+/).filter((mot) => mot !== "").length;
}

/** Une pièce de tête a-t-elle un contenu utile ? Faux pour tout kind non listé. */
export function contenuUtile(piece: PieceRangeable): boolean {
  const seuil = KINDS_GARDABLES[piece.kind];
  if (seuil === undefined) return false;
  const mots = motsDe(piece.content);
  if (piece.kind === "preface" && mots > PREFACE_MOTS_MAX) return false;
  return mots >= seuil;
}

/**
 * Range les pièces : tout ce qui précède le premier texte et n'est pas utile est repris
 * dans l'ordre à la fin du livre, après le dernier élément existant (avant le lexique que
 * le générateur compose lui-même). L'ordre relatif de chaque groupe est conservé.
 */
export function ordonnerDebutAllege<T extends PieceRangeable>(pieces: readonly T[]): T[] {
  const premierTexte = pieces.findIndex((piece) => KINDS_TEXTE.has(piece.kind));
  // Pas de texte du tout : rien à alléger, on ne déplace rien.
  if (premierTexte === -1) return [...pieces];
  const tete = pieces.slice(0, premierTexte);
  const gardees = tete.filter(contenuUtile);
  const deplacees = tete.filter((piece) => !contenuUtile(piece));
  return [...gardees, ...pieces.slice(premierTexte), ...deplacees];
}

/** Le numéro de page de la première page de texte ne dépasse pas ce plafond. */
export const PAGES_MAX_AVANT_TEXTE = 6;
