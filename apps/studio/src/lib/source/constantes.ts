/**
 * Constantes de la source GitHub (règle 15) : AUCUNE n'est lue d'un état, d'un formulaire
 * ni de l'environnement. Propriétaire et dépôt viennent de `git remote get-url origin`.
 */
export const BASE_API = "https://api.github.com";
export const PROPRIETAIRE = "will383842";
export const DEPOT = "bookforge";
export const WORKFLOW = "livre.yml";
export const REF_WORKFLOW = "main";
export const VERSION_API = "2026-03-10";
export const PREFIXE_BRANCHE = "lecture/";
export const FICHIER_ETAT = "etat.json";

/** Hôtes autorisés pour l'URL signée d'une pièce de Release (règle 20 ; à confirmer au premier essai). */
export const HOTES_PIECES = [
  "release-assets.githubusercontent.com",
  "objects.githubusercontent.com",
];

export const DELAI_MS = 15_000;
export const BUDGET_HEURE = 600;
export const SEUIL_RESTANT = 500;
export const INTERVALLE_REFS_MS = 10_000;

export const MAX_ETAT = 2 * 1024 * 1024;
export const MAX_TEXTE = 5 * 1024 * 1024;
export const MAX_IMAGE = 20 * 1024 * 1024;
export const MAX_PIECE = 200 * 1024 * 1024;

export const MAX_COMMANDE_CARACTERES = 60_000;
