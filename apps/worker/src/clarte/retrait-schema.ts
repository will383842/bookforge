/**
 * Retrait d'un schéma du texte d'un chapitre (tâche 6.2-B1, `clarte-1`).
 *
 * Module pur : aucune base, aucun appel. Il ôte EN UNE FOIS la balise `{{fig:clé}}`, sa
 * légende imprimée juste dessous et, si on la donne, la phrase qui renvoie au schéma. Une
 * phrase de renvoi qu'on ne retrouve pas mot pour mot n'est jamais devinée : la balise part,
 * la phrase reste, et le résultat le signale.
 *
 * Rejouable : un second passage sur le texte déjà traité ne change rien.
 */

import { figKeySchema } from "@bookforge/shared";

export interface ResultatRetrait {
  texte: string;
  /** La balise était encore dans le texte avant ce retrait. */
  balisePresente: boolean;
  /** Une phrase de renvoi était demandée et n'a pas été retrouvée telle quelle. */
  renvoiIntrouvable: boolean;
  /**
   * Une ligne ressemble à la légende de la figure mais n'est pas au format sûr (« Figure N — »,
   * juste sous une balise seule sur sa ligne) : elle est GARDÉE, à vérifier par l'appelant.
   */
  legendeIncertaine: boolean;
}

/**
 * Légende SÛRE : « Figure 3 — … » ou « *Figure 3 — …* » (numéro, tiret long ou demi-cadratin),
 * collée sous une balise seule sur sa ligne. Seule celle-là part avec la balise.
 */
const LEGENDE_SURE = /^\s*[*_]*\s*(?:Figure|Fig\.)\s*\d+\s*[—–].*$/u;
/** Tout ce qui RESSEMBLE à une légende (deux-points, trait d'union, sans numéro) : un doute. */
const LEGENDE_POSSIBLE = /^\s*[*_]*\s*(?:Figure|Fig\.)\s*\d*\s*[—–:-].*$/u;

/** Plus de deux sauts de ligne de suite, ou des espaces avant une fin de ligne, après un retrait. */
function recoller(texte: string): string {
  return texte
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+/, "");
}

const estLettreOuChiffre = (c: string | undefined): boolean =>
  c !== undefined && /[\p{L}\p{N}]/u.test(c);

/** Numéro de paragraphe (séparés par des lignes vides) du caractère à `index`. */
function paragrapheDe(texte: string, index: number): number {
  return (texte.slice(0, index).match(/\n{2,}/g) ?? []).length;
}

/**
 * Cherche la phrase de renvoi : limites de mot respectées, et au plus un paragraphe de la
 * balise. Rend la position de l'unique candidate, ou `null` (aucune, ou plusieurs : on ne devine pas).
 */
function trouverRenvoi(texte: string, phrase: string, balise: string): number | null {
  const paragraphesBalise: number[] = [];
  for (let i = texte.indexOf(balise); i !== -1; i = texte.indexOf(balise, i + 1)) {
    paragraphesBalise.push(paragrapheDe(texte, i));
  }
  const candidats: number[] = [];
  for (let i = texte.indexOf(phrase); i !== -1; i = texte.indexOf(phrase, i + 1)) {
    const avant = i === 0 ? undefined : texte[i - 1];
    const apres = texte[i + phrase.length];
    if (estLettreOuChiffre(avant) || estLettreOuChiffre(apres)) continue;
    // Une phrase coupée dans un nombre (« 1.5 », « 2,3 ») n'est pas finie.
    if (/\d$/.test(phrase) && /^[.,]\d/.test(texte.slice(i + phrase.length))) continue;
    const p = paragrapheDe(texte, i);
    if (paragraphesBalise.some((pb) => Math.abs(pb - p) <= 1)) candidats.push(i);
  }
  return candidats.length === 1 ? (candidats[0] as number) : null;
}

export function retirerSchemaDetaille(
  texte: string,
  figKey: string,
  phraseDeRenvoi?: string,
): ResultatRetrait {
  figKeySchema.parse(figKey);
  const balise = `{{fig:${figKey}}}`;
  const balisePresente = texte.includes(balise);

  // Balise absente : rien à retirer, donc rien ne change (même empreinte, octet pour octet).
  if (!balisePresente) {
    return { texte, balisePresente: false, renvoiIntrouvable: false, legendeIncertaine: false };
  }

  // 1. Phrase de renvoi (cherchée dans le texte d'origine, près de la balise).
  let sortie = texte;
  let renvoiIntrouvable = false;

  if (phraseDeRenvoi !== undefined && phraseDeRenvoi.trim() !== "") {
    const phrase = phraseDeRenvoi.trim();
    const pos = trouverRenvoi(sortie, phrase, balise);
    if (pos === null) {
      renvoiIntrouvable = true;
    } else {
      const debut = sortie.slice(0, pos);
      const fin = sortie.slice(pos + phrase.length);
      const seule = (debut === "" || debut.endsWith("\n\n")) && (fin === "" || /^\n\n/.test(fin));
      sortie = seule ? debut + fin.replace(/^\n\n/, "") : debut + fin.replace(/^ /, "");
    }
  }

  // 2. Balise, et sa légende SÛRE.
  let legendeIncertaine = false;
  const lignes = sortie.split("\n");
  const resultat: string[] = [];
  for (let i = 0; i < lignes.length; i += 1) {
    const ligne = lignes[i] as string;
    if (!ligne.includes(balise)) {
      resultat.push(ligne);
      continue;
    }
    const reste = ligne.split(balise).join("").replace(/ {2,}/g, " ").trim();
    const suivante = lignes[i + 1];
    if (reste === "") {
      if (suivante !== undefined && LEGENDE_SURE.test(suivante)) {
        i += 1;
      } else if (suivante !== undefined && LEGENDE_POSSIBLE.test(suivante)) {
        legendeIncertaine = true;
      } else if (suivante === "" && LEGENDE_POSSIBLE.test(lignes[i + 2] ?? "")) {
        legendeIncertaine = true;
      }
    } else {
      // Balise au milieu d'une phrase : on ne retire que la balise.
      if (suivante !== undefined && LEGENDE_POSSIBLE.test(suivante)) legendeIncertaine = true;
      resultat.push(
        ligne
          .split(balise)
          .join("")
          .replace(/ {2,}/g, " ")
          .replace(/ +([.,;:!?])/g, "$1"),
      );
    }
  }
  sortie = resultat.join("\n");

  return {
    texte: recoller(sortie),
    balisePresente,
    renvoiIntrouvable,
    legendeIncertaine,
  };
}

export function retirerSchema(texte: string, figKey: string, phraseDeRenvoi?: string): string {
  return retirerSchemaDetaille(texte, figKey, phraseDeRenvoi).texte;
}
