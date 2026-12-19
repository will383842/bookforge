"use server";

import { z } from "zod";
import { identifiantSchema, empreinteSchema } from "@bookforge/shared";
import { chargerEtat } from "@/lib/couverture-console/donnees";
import { commandeRefaire } from "@/lib/couverture-console/schemas";
import { envoyerCommande, verifierEnvoi } from "@/lib/source/actions";

/**
 * « À refaire » : la commande est bâtie ICI, côté serveur, avec l'empreinte que l'écran a
 * affichée (règle 8) ; l'envoi passe seulement par `envoyerCommande` (règle 4). Une commande
 * envoyée n'est PAS un résultat : le retour dit « attente », jamais « fait » (règle 7).
 */
export type ResultatRefaire =
  { statut: "attente"; id: string } | { statut: "refusee"; raison: string };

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
  let r = await envoyerCommande(c.commande);
  if (r.statut === "incertaine") r = await verifierEnvoi(r.id);
  return r.statut === "refusee"
    ? { statut: "refusee", raison: r.raison }
    : { statut: "attente", id: r.id };
}
