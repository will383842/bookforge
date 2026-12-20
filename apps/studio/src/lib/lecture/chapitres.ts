import type { EtatLivre } from "@bookforge/shared";

export interface EntreeSommaire {
  numero: number;
  titre: string;
  etat: EtatLivre["chapitres"][number]["etat"];
  mots: number;
  /** Un texte existe et peut être lu. */
  lisible: boolean;
}

export interface NavigationLecture {
  sommaire: EntreeSommaire[];
  courant: EntreeSommaire | null;
  precedent: EntreeSommaire | null;
  suivant: EntreeSommaire | null;
}

/** Sommaire, chapitre courant et voisins. Numéro absent ou inconnu : premier chapitre lisible. */
export function navigationLecture(etat: EtatLivre, numero: number | null): NavigationLecture {
  const sommaire = [...etat.chapitres]
    .sort((a, b) => a.numero - b.numero)
    .map((c) => ({
      numero: c.numero,
      titre: c.titre,
      etat: c.etat,
      mots: c.mots,
      lisible: c.chemin !== null && c.empreinte !== null,
    }));
  const demande = numero === null ? undefined : sommaire.find((s) => s.numero === numero);
  const courant = demande ?? sommaire.find((s) => s.lisible) ?? sommaire[0] ?? null;
  const i = courant === null ? -1 : sommaire.indexOf(courant);
  return {
    sommaire,
    courant,
    precedent: i > 0 ? (sommaire[i - 1] ?? null) : null,
    suivant: i >= 0 ? (sommaire[i + 1] ?? null) : null,
  };
}
