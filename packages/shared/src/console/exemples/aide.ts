/** Aides pour bâtir les exemples fictifs : empreintes déterministes, valeurs par défaut. */
import { ETAPES, type EtatLivre, type NomEtape } from "../etat";

/** Fausse empreinte SHA-256 stable : 64 caractères hexadécimaux dérivés d'un seul chiffre. */
export const emp = (c: string): string => c.repeat(64).slice(0, 64);

export type EtatEtape = EtatLivre["etapes"][number]["etat"];

/** Sept étapes : les `n` premières faites, la suivante dans `suivante`, le reste à faire. */
export function etapes(faites: number, suivante: EtatEtape = "en_cours"): EtatLivre["etapes"] {
  return ETAPES.map((nom: NomEtape, i) => ({
    nom,
    etat: i < faites ? "fait" : i === faites ? suivante : "a_faire",
  }));
}

export function depense(
  total: number,
  plafond: number,
  parEtape: Partial<Record<NomEtape, number>> = {},
  parLangue: { langue: string; centimes: number }[] = [],
): EtatLivre["depense"] {
  const detailEtape = Object.entries(parEtape).map(([etape, centimes]) => ({
    etape: etape as NomEtape,
    centimes: centimes ?? 0,
  }));
  return {
    totalCentimes: total,
    plafondCentimes: plafond,
    parEtape: detailEtape,
    parLangue: parLangue.length > 0 ? parLangue : [{ langue: "fr", centimes: total }],
    parCompte: total > 0 ? [{ compte: "A", centimes: total }] : [],
  };
}

/** Champs communs à tous les livres d'exemple. */
export const commun = {
  version: 1 as const,
  sousTitre: null,
  auteur: { nom: "Camille Exemple", versionFiche: 1 },
  type: "guide pratique",
  style: "style de démonstration",
  creeLe: "2026-01-10T09:00:00Z",
  misAJourLe: "2026-01-12T16:30:00Z",
  longueurVisee: 40000,
  formatPapier: "13,34 x 20,32 cm",
  controles: [],
  schemas: [],
  couverture: null,
  fichiersPublies: [],
  commandesTraitees: [],
  causePanne: null,
  phraseEtat: "Rien à faire pour toi.",
  derniereNouvelle: null,
  ficheAmazon: null,
  demandeImage: null,
  defauts: [],
  langues: [],
  accordAttendu: null,
  empreinteLivre: null,
  chapitres: [],
};
