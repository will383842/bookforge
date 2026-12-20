/** Construit la commande « déclarer la publication », validée par le schéma partagé. */
/*
 * Import par le fichier, pas par `@bookforge/shared` : ce module est aussi chargé par le
 * navigateur, et l'index du paquet tire des modules Node (fichiers, journal).
 */
import {
  commandeSchema,
  type Commande,
} from "../../../../../packages/shared/src/console/commandes";
import { validerLienAmazon } from "./lien";

export type ResultatDeclaration = { ok: true; commande: Commande } | { ok: false; raison: string };

export function construireDeclaration(entree: {
  id: string;
  livre: string;
  lien: string;
  langue?: string;
}): ResultatDeclaration {
  const lien = validerLienAmazon(entree.lien);
  if (!lien.ok) return lien;
  const r = commandeSchema.safeParse({
    version: 1,
    id: entree.id,
    livre: entree.livre,
    type: "declarer_publication",
    lien: lien.lien,
    ...(entree.langue !== undefined && entree.langue !== "fr" ? { langue: entree.langue } : {}),
  });
  if (!r.success) return { ok: false, raison: "La déclaration n'est pas valide." };
  return { ok: true, commande: r.data };
}
