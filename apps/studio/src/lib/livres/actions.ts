"use server";
import "server-only";
import { identifiantSchema } from "@bookforge/shared";
import { envoyerCommande, verifierEnvoi } from "../source/actions";
import type { ResultatEnvoi } from "../source/types";
import type { Issue } from "../lecture/issue";
import { issueCommande } from "../lecture/issue";
import { modeSource, nouvelIdentifiant, sourceConsole } from "./serveur";

/**
 * Les deux portes d'écriture des écrans de 3.8e. En production : `envoyerCommande` de
 * `lib/source/actions.ts`, sans rien d'autre. Seule la source d'exemples (tests) passe par
 * la source factice, et `modeSource()` la refuse en production hors `BOOKFORGE_E2E=1`.
 */
export async function envoyerLaCommande(commande: unknown): Promise<ResultatEnvoi> {
  if (modeSource() === "exemples") return sourceConsole().envoyer(commande);
  return envoyerCommande(commande);
}

export async function verifierLaCommande(id: unknown): Promise<ResultatEnvoi> {
  if (modeSource() === "exemples") {
    const r = identifiantSchema.safeParse(id);
    if (!r.success) return { statut: "refusee", raison: "Identifiant invalide." };
    return sourceConsole().verifierEnvoi(r.data);
  }
  return verifierEnvoi(id);
}

/** Un nouvel identifiant de commande, pour une nouvelle intention (règle 9). */
export async function nouvelIdentifiantDeCommande(): Promise<string> {
  return nouvelIdentifiant();
}

/**
 * Où en est une commande ? Lit l'état actuel du livre et rapproche `commandesTraitees` par
 * identifiant. Une lecture impossible laisse la commande « en attente » : jamais acceptée
 * par défaut, jamais d'erreur brute.
 */
export async function suivreLaCommande(livre: unknown, id: unknown): Promise<Issue> {
  const l = identifiantSchema.safeParse(livre);
  if (!l.success || typeof id !== "string") return { statut: "en_attente" };
  const r = await sourceConsole().lireLivre(l.data);
  return r.ok ? issueCommande(r.valeur, id) : { statut: "en_attente" };
}
