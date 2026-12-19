"use server";
import "server-only";
import { identifiantSchema } from "@bookforge/shared";
import { envoyerCommande, verifierEnvoi } from "../source/actions";
import type { ResultatEnvoi } from "../source/types";
import { modeSource, sourceConsole } from "./serveur";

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
