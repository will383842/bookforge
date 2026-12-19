"use server";

import { z } from "zod";
import { identifiantSchema, empreinteSchema } from "@bookforge/shared";
import { chargerEtat } from "../../../../lib/couverture-console/donnees";
import { commandeRefaire } from "../../../../lib/couverture-console/schemas";
import { envoyerLaCommande, verifierLaCommande } from "../../../../lib/livres/actions";
import { issueCommande } from "../../../../lib/lecture/issue";

/**
 * « À refaire » : la commande est bâtie ICI, côté serveur, avec l'empreinte que l'écran a
 * affichée (règle 8) ; l'envoi passe seulement par les portes d'écriture de la console
 * (`lib/livres/actions.ts`, règle 4). Une commande envoyée n'est PAS un résultat : le retour
 * dit « attente », jamais « fait » (règle 7). Une commande « incertaine » reste incertaine :
 * l'écran propose de réessayer, avec le MÊME identifiant (règle 9).
 */
export type ResultatRefaire =
  | { statut: "attente"; id: string }
  | { statut: "incertaine"; id: string }
  | { statut: "refusee"; raison: string };

const entreeSchema = z
  .object({
    livre: identifiantSchema,
    schema: identifiantSchema,
    remarque: z.string().max(20_000),
    idCommande: identifiantSchema,
    empreinte: empreinteSchema,
  })
  .strict();

export async function demanderRefaire(brut: unknown): Promise<ResultatRefaire> {
  const entree = entreeSchema.safeParse(brut);
  if (!entree.success)
    return { statut: "refusee", raison: "La demande n'est pas valide : recharge la page." };
  const { livre, schema, remarque, idCommande, empreinte } = entree.data;
  const lecture = await chargerEtat(livre);
  if (lecture.statut !== "ok") {
    return {
      statut: "refusee",
      raison: "Le livre n'est pas lisible pour le moment. Réessaie plus tard.",
    };
  }
  const c = commandeRefaire(lecture.etat, schema, remarque, idCommande, empreinte);
  if (!c.ok) return { statut: "refusee", raison: c.raison };
  let r = await envoyerLaCommande(c.commande);
  if (r.statut === "incertaine") {
    // Une seule vérification : si elle ne confirme pas, l'incertitude reste affichée.
    try {
      r = await verifierLaCommande(r.id);
    } catch {
      return { statut: "incertaine", id: c.commande.id };
    }
  }
  if (r.statut === "refusee") return { statut: "refusee", raison: r.raison };
  if (r.statut === "incertaine") return { statut: "incertaine", id: r.id };
  return { statut: "attente", id: r.id };
}

/** Ce qu'est devenue une commande envoyée, lu dans l'état du livre. */
export type SuiviCommande =
  | { statut: "en_attente" }
  | { statut: "acceptee" }
  | { statut: "refusee"; raison: string }
  /** Le livre n'a pas pu être relu : on ne sait pas, on ne dit jamais « acceptée ». */
  | { statut: "inconnue" };

const suiviSchema = z.object({ livre: identifiantSchema, id: identifiantSchema }).strict();

export async function suivreCommande(brut: unknown): Promise<SuiviCommande> {
  const entree = suiviSchema.safeParse(brut);
  if (!entree.success) return { statut: "inconnue" };
  const lecture = await chargerEtat(entree.data.livre);
  if (lecture.statut !== "ok") return { statut: "inconnue" };
  return issueCommande(lecture.etat, entree.data.id);
}
