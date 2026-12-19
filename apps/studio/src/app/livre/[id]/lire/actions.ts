"use server";
import "server-only";
import { identifiantSchema } from "@bookforge/shared";
import { lireIssueDepuis, type IssueLue } from "@/lib/lecture/chargement";
import {
  soumettre as soumettreDemande,
  type Demande,
  type RelireChapitre,
  type Soumission,
} from "@/lib/lecture/soumission";
import { envoyerLaCommande } from "@/lib/livres/actions";
import { nouvelIdentifiant, sourceConsole } from "@/lib/livres/serveur";

/** Un identifiant NEUF par intention, créé par le serveur (règle 9) : l'écran le garde tant que l'intention dure. */
export async function nouvelleIntention(): Promise<string> {
  return nouvelIdentifiant();
}

export type { IssueLue };

/** Relit l'état du livre et dit ce qu'est devenue la commande. */
export async function lireIssue(livre: unknown, id: unknown): Promise<IssueLue> {
  const l = identifiantSchema.safeParse(livre);
  const c = identifiantSchema.safeParse(id);
  if (!l.success || !c.success) return { statut: "illisible", message: "Demande invalide." };
  return lireIssueDepuis(sourceConsole(), l.data, c.data);
}

/** Le serveur relit lui-même le chapitre : le texte du navigateur n'est jamais cru. */
const relireChapitre: RelireChapitre = async (livre, numero) => {
  const t = await sourceConsole().lireTexte(livre, { nature: "chapitre", cle: String(numero) });
  return t.ok && !t.depuisCache ? t.valeur : null;
};

/** Prépare puis envoie une demande : la commande est construite ici, côté serveur. */
export async function soumettre(demande: Demande): Promise<Soumission> {
  return soumettreDemande(demande, envoyerLaCommande, relireChapitre);
}
