/**
 * Où en est une commande envoyée ? Une commande envoyée n'est PAS un résultat : tant que le
 * moteur ne l'a pas inscrite dans `commandesTraitees`, elle est « en attente ». La liste est
 * lue de façon défensive (elle arrive avec le contrat 3.8b) : toute entrée mal formée est
 * ignorée.
 */

export type StatutCommande =
  | { statut: "en_attente" }
  | { statut: "acceptee"; le: string }
  | { statut: "refusee"; raison: string };

export function statutCommande(etat: unknown, id: string): StatutCommande {
  if (typeof etat !== "object" || etat === null) return { statut: "en_attente" };
  const liste = (etat as { commandesTraitees?: unknown }).commandesTraitees;
  if (!Array.isArray(liste)) return { statut: "en_attente" };
  for (const entree of liste as unknown[]) {
    if (typeof entree !== "object" || entree === null) continue;
    const e = entree as Record<string, unknown>;
    if (e.id !== id) continue;
    if (e.resultat === "acceptee") {
      return { statut: "acceptee", le: typeof e.le === "string" ? e.le : "" };
    }
    if (e.resultat === "refusee") {
      const raison =
        typeof e.raison === "string" && e.raison.trim() !== ""
          ? e.raison.trim().slice(0, 300)
          : "Le moteur a refusé, sans dire pourquoi.";
      return { statut: "refusee", raison };
    }
  }
  return { statut: "en_attente" };
}
