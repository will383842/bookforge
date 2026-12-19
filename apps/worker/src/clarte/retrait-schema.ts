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
}

/** Légende imprimée sous la figure : « *Figure 3 — …* », « Figure 3 : … » ou « Fig. 3 - … ». */
const LIGNE_LEGENDE = /^\s*[*_]*\s*(?:Figure|Fig\.)\s*\d*\s*[—–:-].*$/u;

function echapper(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Plus de deux sauts de ligne de suite, ou des espaces avant une fin de ligne, après un retrait. */
function recoller(texte: string): string {
  return texte
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+/, "");
}

export function retirerSchemaDetaille(
  texte: string,
  figKey: string,
  phraseDeRenvoi?: string,
): ResultatRetrait {
  figKeySchema.parse(figKey);
  const balise = `{{fig:${figKey}}}`;
  const balisePresente = texte.includes(balise);

  let sortie = texte;
  if (balisePresente) {
    const lignes = sortie.split("\n");
    const resultat: string[] = [];
    for (let i = 0; i < lignes.length; i += 1) {
      const ligne = lignes[i] as string;
      if (!ligne.includes(balise)) {
        resultat.push(ligne);
        continue;
      }
      const reste = ligne.split(balise).join("").replace(/ {2,}/g, " ").trim();
      if (reste === "") {
        // La balise était seule sur sa ligne : sa légende (juste dessous) part avec elle.
        const suivante = lignes[i + 1];
        if (suivante !== undefined && LIGNE_LEGENDE.test(suivante)) i += 1;
      } else {
        // Balise au milieu d'une phrase : on ne retire que la balise.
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
  }

  let renvoiIntrouvable = false;
  if (phraseDeRenvoi !== undefined && phraseDeRenvoi.trim() !== "") {
    const phrase = phraseDeRenvoi.trim();
    if (sortie.includes(phrase)) {
      // Seule dans son paragraphe : le paragraphe disparaît ; sinon, la phrase et un espace.
      const seule = new RegExp(`(^|\\n\\n)${echapper(phrase)}(?=\\n\\n|\\n?$)`);
      if (seule.test(sortie)) {
        sortie = sortie.replace(seule, (_m, debut: string) => debut);
      } else {
        sortie = sortie.replace(new RegExp(`${echapper(phrase)} ?`), "");
      }
    } else if (balisePresente) {
      // Renvoi absent APRÈS une balise présente : on signale. Si la balise était déjà partie,
      // c'est un rejeu, pas une anomalie.
      renvoiIntrouvable = true;
    }
  }

  return { texte: recoller(sortie), balisePresente, renvoiIntrouvable };
}

export function retirerSchema(texte: string, figKey: string, phraseDeRenvoi?: string): string {
  return retirerSchemaDetaille(texte, figKey, phraseDeRenvoi).texte;
}
