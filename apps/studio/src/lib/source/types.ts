/** Types publics de la source GitHub (3.8b) — AUCUNE valeur, donc importables partout. */
import type { EtatLivre } from "@bookforge/shared";
import type { Jeton } from "./jeton";

export type CodeErreur =
  | "jeton_absent"
  | "jeton_refuse"
  | "droit_manquant"
  | "limite_atteinte"
  | "introuvable"
  | "hors_ligne"
  | "reponse_invalide"
  | "version_inconnue"
  | "trop_gros"
  | "depot_public";

export type Resultat<T> =
  | { ok: true; valeur: T; lueLe: string; depuisCache: boolean; alerte?: CodeErreur }
  | { ok: false; code: CodeErreur; message: string; reessayerLe?: string };

export interface Dependances {
  fetch: typeof fetch;
  maintenant(): number;
  lireJeton(): Promise<Jeton | null>;
  /** Dossier de cache (hors du dépôt). */
  dossier: string;
}

export type RefContenu = {
  nature: "chapitre" | "partie" | "schema" | "couverture" | "fiche" | "demande_image" | "publie";
  cle: string;
};

export type ResultatEnvoi =
  | { statut: "envoyee" | "deja_envoyee" | "incertaine"; id: string; passage?: number }
  | { statut: "refusee"; raison: string };

/** Un livre dont l'état n'a pas pu être lu : son identifiant et une raison en français. */
export interface LivreNonLu {
  livre: string;
  raison: string;
}

export interface SourceLivres {
  listerLivres(): Promise<Resultat<EtatLivre[]>>;
  /** Comme `listerLivres`, mais dit aussi quels livres n'ont pas pu être lus (jamais en silence). */
  listerLivresEtNonLus(): Promise<Resultat<{ livres: EtatLivre[]; nonLus: LivreNonLu[] }>>;
  lireLivre(livre: string): Promise<Resultat<EtatLivre>>;
  lireTexte(
    livre: string,
    ref: RefContenu,
  ): Promise<Resultat<{ texte: string; empreinte: string }>>;
  ouvrirFichier(
    livre: string,
    ref: RefContenu,
  ): Promise<Resultat<{ flux: ReadableStream; type: string; nom: string }>>;
  envoyer(commande: unknown): Promise<ResultatEnvoi>;
  verifierEnvoi(id: string): Promise<ResultatEnvoi>;
  testerConnexion(): Promise<Resultat<{ expireLe: string | null }>>;
}

/** Phrases françaises fermées (règle 14) : jamais un message brut d'erreur. */
export const MESSAGES: Record<CodeErreur, string> = {
  jeton_absent: "Aucune clé GitHub enregistrée. Lance « connexion:github » dans un terminal.",
  jeton_refuse: "Clé refusée ou expirée. Enregistre-en une nouvelle puis teste la connexion.",
  droit_manquant: "Droit manquant : la clé n'autorise pas cette opération sur le dépôt.",
  limite_atteinte: "Limite GitHub atteinte : on réessaie plus tard.",
  introuvable: "Introuvable sur GitHub.",
  hors_ligne: "GitHub est injoignable : ce qui s'affiche vient de la dernière lecture.",
  reponse_invalide: "Réponse de GitHub illisible ou inattendue.",
  version_inconnue: "Cet état vient d'une version plus récente du moteur : mets la console à jour.",
  trop_gros: "Fichier trop gros pour être lu.",
  depot_public: "Le dépôt n'est pas privé : connexion refusée par précaution.",
};
