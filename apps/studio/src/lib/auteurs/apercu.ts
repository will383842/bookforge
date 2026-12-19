/**
 * L'APERÇU des trois textes tirés de la fiche (tâche 3.8m, point 4) : dos, fin de livre,
 * Amazon. Découpage SIMPLE des phrases saisies : aucun modèle, aucun mot ajouté, aucune
 * reformulation. Une phrase de l'aperçu est une phrase de la fiche, mot pour mot.
 * Module PUR.
 */

import type { SaisieAuteur } from "./fiche";

export const RIEN_A_AFFICHER = "Rien à afficher pour l'instant";

/** Abréviations après lesquelles le point ne termine PAS la phrase. */
const ABREVIATIONS =
  /(?:^|[\s«("'])(?:M|MM|Mme|Mmes|Mlle|Mlles|Mr|Dr|Drs|Pr|Prof|Me|Mgr|St|Ste|Cie)\.$/u;

/**
 * Découpe en phrases sur . ! ? … suivis d'un espace ou d'un saut de ligne, sans couper après
 * « M. », « Dr. », « Pr. »… : la phrase de l'auteur reste entière.
 */
export function phrases(texte: string): string[] {
  const resultat: string[] = [];
  for (const ligne of texte.replace(/\r\n?/g, "\n").split(/\n+/)) {
    let courante = "";
    for (const morceau of ligne.split(/(?<=[.!?…])\s+/u)) {
      courante = courante === "" ? morceau : `${courante} ${morceau}`;
      if (!ABREVIATIONS.test(courante.trim())) {
        if (courante.trim() !== "") resultat.push(courante.trim());
        courante = "";
      }
    }
    if (courante.trim() !== "") resultat.push(courante.trim());
  }
  return resultat;
}

const prendre = (texte: string, n: number): string[] => phrases(texte).slice(0, n);

export interface Apercu {
  dos: string | null;
  fin: string | null;
  amazon: string | null;
}

/** Limite choisie pour le texte Amazon (phrases entières) ; la limite d'Amazon est « à confirmer ». */
export const AMAZON_CARACTERES_MAX = 700;

/**
 * `aRelire` : biographie reprise d'un ancien livre et pas encore validée par l'auteur.
 * Aucun texte n'est alors servi, ni pour l'aperçu ni pour l'impression.
 */
export function apercu(s: SaisieAuteur, aRelire = false): Apercu {
  if (aRelire) return { dos: null, fin: null, amazon: null };
  const nom = s.nom.trim();
  const structure = [s.phrase, s.parcours, s.creations, s.moments, s.pourquoi].some(
    (t) => t.trim() !== "",
  );
  // Sans champ guidé, le texte en vrac tient lieu de matière (mêmes phrases, même ordre).
  const vrac = structure ? [] : phrases(s.vrac);

  const dosPhrases = structure
    ? [...prendre(s.phrase, 1), ...prendre(s.parcours, 2)]
    : vrac.slice(0, 2);
  const finPhrases = structure
    ? [
        ...prendre(s.phrase, 1),
        ...prendre(s.parcours, 3),
        ...prendre(s.creations, 2),
        ...prendre(s.moments, 2),
      ]
    : vrac.slice(0, 6);
  const amazonBrut = structure
    ? [...prendre(s.phrase, 1), ...prendre(s.parcours, 3), ...prendre(s.creations, 2)]
    : vrac;

  const amazonPhrases: string[] = [];
  let longueur = 0;
  for (const p of amazonBrut) {
    if (longueur + p.length > AMAZON_CARACTERES_MAX && amazonPhrases.length > 0) break;
    amazonPhrases.push(p);
    longueur += p.length + 1;
  }

  const avecNom = (liste: string[], signature: boolean): string | null => {
    if (liste.length === 0) return null;
    const corps = liste.join(" ");
    return signature && nom !== "" ? `${corps}\n— ${nom}` : corps;
  };

  const fin =
    finPhrases.length === 0
      ? null
      : `${nom !== "" ? `${nom}\n\n` : ""}${finPhrases.join(" ")}${
          s.site.trim() !== "" ? `\n\n${s.site.trim()}` : ""
        }`;
  return {
    dos: avecNom(dosPhrases, true),
    fin,
    amazon: amazonPhrases.length === 0 ? null : amazonPhrases.join(" "),
  };
}
