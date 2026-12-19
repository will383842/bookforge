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

/** En-têtes : 15 s. Corps : délai d'INACTIVITÉ (un gros fichier lent mais vivant n'est pas coupé). */
export const DELAI_MS = 15_000;
export const INACTIVITE_MS = 30_000;
/** Liste des livres : 100 par page, au plus 10 pages (1 000 livres), sinon échec clair. */
export const PAR_PAGE_REFS = 100;
export const MAX_PAGES_REFS = 10;
/** Marge réservée à « arrêter » : hors budget de lecture et hors plafond de commandes. */
export const RESERVE_APPELS = 20;
export const RESERVE_ARRETS_HEURE = 10;
/** Une attente au-delà de 24 h n'est jamais crue (réponse mal formée). */
export const ATTENTE_MAX_MS = 24 * 3_600_000;
export const BUDGET_HEURE = 600;
export const SEUIL_RESTANT = 500;
export const INTERVALLE_REFS_MS = 10_000;

export const MAX_ETAT = 2 * 1024 * 1024;
export const MAX_TEXTE = 5 * 1024 * 1024;
export const MAX_IMAGE = 20 * 1024 * 1024;
export const MAX_PIECE = 200 * 1024 * 1024;

export const MAX_COMMANDE_CARACTERES = 60_000;
