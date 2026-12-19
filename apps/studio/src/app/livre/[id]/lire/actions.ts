"use server";
import "server-only";
import { identifiantSchema } from "@bookforge/shared";
import { issueCommande, type Issue } from "@/lib/lecture/issue";
import { identifiantCommande, source } from "@/lib/source";

/** Un identifiant NEUF par intention, créé par le serveur (règle 9) : l'écran le garde tant que l'intention dure. */
export async function nouvelleIntention(): Promise<string> {
  return identifiantCommande();
}

export type IssueLue = (Issue & { lueLe: string }) | { statut: "illisible"; message: string };

/** Relit l'état du livre et dit ce qu'est devenue la commande. Jamais un « c'est fait » deviné. */
export async function lireIssue(livre: unknown, id: unknown): Promise<IssueLue> {
  const l = identifiantSchema.safeParse(livre);
  const c = identifiantSchema.safeParse(id);
  if (!l.success || !c.success) return { statut: "illisible", message: "Demande invalide." };
  const r = await source().lireLivre(l.data);
  if (!r.ok) return { statut: "illisible", message: r.message };
  return { ...issueCommande(r.valeur, c.data), lueLe: r.lueLe };
}
