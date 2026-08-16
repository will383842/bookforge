/**
 * NORMALISATION TYPOGRAPHIQUE MÉCANIQUE (D-127).
 *
 * Les règles 4 à 12 de `W6-polisseur-typographique` sont TOUTES déterministes : apostrophe
 * courbe, points de suspension, espaces insécables devant la ponctuation double, guillemets
 * français avec leurs insécables. Aucune ne demande un jugement — elles demandent une
 * substitution de caractères. Les faire faire par un modèle est le mauvais outil pour la
 * tâche, et ce n'est pas une question de goût : c'est mesuré.
 *
 * Sur la prose réellement produite par E3 (fixtures du livre d'or), 4 441 mots contenaient
 * 338 occurrences corrigibles, dont **230 apostrophes droites** — 68 % du total. Rapporté au
 * livre visé (20 000 mots), cela fait ~1 500 corrections, chacune coûtant ~146 octets de JSON
 * ancré : **~222 000 caractères de sortie en un seul appel**. Aucune réponse observée dans ce
 * dépôt n'a dépassé 47 000. W6 se serait donc fait couper, et il referme le manuscrit
 * (`plan.ts` : `manuscriptComplete` en dépend) — donc plus de double jury, plus de
 * fabrication, plus de traduction.
 *
 * Ce module fait la part mécanique. W6 reste dans le plan et garde ce qui lui revient : les
 * cas qui demandent de LIRE — un tiret d'incise contre un trait d'union, une capitale
 * accentuée, un séparateur de milliers dans une référence légale — et le rapport des défauts
 * repérés sans être corrigés.
 *
 * **CE QU'IL NE FAIT PAS, ET POURQUOI.** Il ne touche ni aux tirets, ni aux nombres, ni aux
 * capitales accentuées : ces trois-là exigent de savoir de quoi parle la phrase. Un
 * normaliseur qui devine est pire qu'un normaliseur incomplet — il introduit des fautes que
 * personne ne relira, dans un texte que le Tribunal a déjà jugé.
 */

/** Les balises du pivot, ouvrantes comme fermantes — recopiées telles quelles. */
const BALISE = /\{\{\s*\/?\s*[a-zA-Z]+\s*(?::\s*[^}]*?\s*)?\}\}/g;

/** Espace fine insécable — devant `;`, `!` et `?` (Imprimerie nationale). */
const FINE = " ";
/** Espace insécable — devant `:` et dans les guillemets français. */
const INSECABLE = " ";

/**
 * Toutes les espaces qui « comptent » comme séparateur devant une ponctuation : l'espace
 * ordinaire, mais aussi les insécables déjà posées — sinon une fine déjà correcte devant
 * `?` empêcherait de normaliser une insécable devant `:` dans la même phrase.
 */
const ESPACES = "[ \\t\\u00A0\\u202F\\u2009]";

function normaliserSegmentFr(texte: string): string {
  return (
    texte
      // L'apostrophe typographique. 68 % du volume à elle seule.
      .replace(/'/g, "’")
      // Les points de suspension : le caractère unique, jamais trois points.
      .replace(/\.{3}/g, "…")
      // Ponctuation double : fine insécable devant `;`, `!`, `?`. Le caractère précédent ne
      // doit être ni une espace (sinon on doublerait) ni un chiffre — `10?` n'existe pas,
      // mais une plage `1?2` mal formée ne doit pas être « corrigée » au hasard.
      .replace(new RegExp(`([^\\s\\d])${ESPACES}*([;!?])`, "g"), `$1${FINE}$2`)
      // `:` prend une insécable PLEINE, et seulement quand il sépare vraiment — suivi d'une
      // espace ou de la fin. La condition exclut `12:30` et `https://`, que la règle
      // typographique ne vise pas et qu'une substitution aveugle casserait.
      .replace(new RegExp(`([^\\s\\d])${ESPACES}*:(\\s|$)`, "g"), `$1${INSECABLE}:$2`)
      // Guillemets français : insécable APRÈS l'ouvrant, AVANT le fermant.
      .replace(new RegExp(`«${ESPACES}*`, "g"), `«${INSECABLE}`)
      .replace(new RegExp(`${ESPACES}*»`, "g"), `${INSECABLE}»`)
  );
}

function normaliserSegmentEn(texte: string): string {
  return (
    texte
      .replace(/'/g, "’")
      .replace(/\.{3}/g, "…")
      // L'anglais ne met AUCUNE espace devant la ponctuation double : on retire celles
      // qu'une traduction depuis le français aurait laissées, insécables comprises.
      .replace(new RegExp(`${ESPACES}+([;:!?])`, "g"), "$1")
  );
}

/**
 * Normalise la typographie d'un texte PIVOT, balises intactes.
 *
 * Le texte est découpé sur les balises et seuls les segments de PROSE sont réécrits : une
 * clé `{{fig:premiere-heure}}` ou un terme `{{lexique:l'assistant}}` gardent leur apostrophe
 * droite, parce que ce sont des identifiants et non du texte lu. Les toucher casserait le
 * lien avec le plan des visuels ou avec le glossaire.
 */
export function normaliserTypographie(texte: string, langue: string): string {
  const normaliser = langue === "en" ? normaliserSegmentEn : normaliserSegmentFr;
  let sortie = "";
  let curseur = 0;
  BALISE.lastIndex = 0;
  let trouve: RegExpExecArray | null;
  while ((trouve = BALISE.exec(texte)) !== null) {
    sortie += normaliser(texte.slice(curseur, trouve.index));
    sortie += trouve[0];
    curseur = trouve.index + trouve[0].length;
  }
  return sortie + normaliser(texte.slice(curseur));
}

/** Combien de corrections la normalisation a réellement appliquées — pour le journal. */
export function compterCorrections(avant: string, apres: string): number {
  if (avant.length !== apres.length) {
    // Une substitution a changé la longueur (`...` → `…`, ou une insécable insérée) : on
    // compte les différences de caractères sur la plus courte, plus l'écart de longueur.
    // C'est une mesure d'ordre de grandeur pour le journal, pas un diff exact.
    return Math.abs(avant.length - apres.length) + differences(avant, apres);
  }
  return differences(avant, apres);
}

function differences(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let compte = 0;
  for (let i = 0; i < n; i += 1) {
    if (a[i] !== b[i]) compte += 1;
  }
  return compte;
}
