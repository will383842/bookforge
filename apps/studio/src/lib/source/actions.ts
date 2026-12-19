"use server";
import "server-only";
import { identifiantSchema } from "@bookforge/shared";
import { source } from "./index";
import type { CodeErreur, ProblemeLivre, ResultatEnvoi } from "./types";

/**
 * LES PORTES PUBLIQUES de la source (règle : seulement ces quatre exports). Chacune est
 * appelable par n'importe quel formulaire : le proxy a déjà contrôlé `Host` et `Origin`,
 * et chaque entrée est revalidée ici. Aucune ne rend un jeton, un en-tête ni une erreur brute.
 */

export async function envoyerCommande(commande: unknown): Promise<ResultatEnvoi> {
  return source().envoyer(commande);
}

/**
 * « Renvoyer » : seulement pour une commande « incertaine », après une vérification fraîche
 * qui ne trouve aucun passage. Jamais appelée automatiquement : c'est un bouton explicite.
 */
export async function renvoyerCommande(commande: unknown): Promise<ResultatEnvoi> {
  return source().renvoyer(commande);
}

export async function verifierEnvoi(id: unknown): Promise<ResultatEnvoi> {
  const r = identifiantSchema.safeParse(id);
  if (!r.success) return { statut: "refusee", raison: "Identifiant invalide." };
  return source().verifierEnvoi(r.data);
}

export type ResumeActualisation =
  | {
      ok: true;
      livres: number;
      lueLe: string;
      depuisCache: boolean;
      alerte?: CodeErreur;
      /** Livres illisibles, avec la raison : jamais retirés en silence. */
      problemes?: ProblemeLivre[];
    }
  | { ok: false; code: CodeErreur; message: string; reessayerLe?: string };

/** Actualisation manuelle : la source limite à une lecture par 10 s. */
export async function actualiser(): Promise<ResumeActualisation> {
  const r = await source().listerLivres();
  if (!r.ok) return r;
  return {
    ok: true,
    livres: r.valeur.length,
    lueLe: r.lueLe,
    depuisCache: r.depuisCache,
    ...(r.alerte ? { alerte: r.alerte } : {}),
    ...(r.problemes ? { problemes: r.problemes } : {}),
  };
}

export type ResumeTest =
  { ok: true; expireLe: string | null } | { ok: false; code: CodeErreur; message: string };

export async function testerConnexion(): Promise<ResumeTest> {
  const r = await source().testerConnexion();
  return r.ok
    ? { ok: true, expireLe: r.valeur.expireLe }
    : { ok: false, code: r.code, message: r.message };
}
