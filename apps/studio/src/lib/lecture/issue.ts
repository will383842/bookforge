/**
 * Ce qu'est devenue une commande envoyée. Une commande envoyée n'est PAS un résultat
 * (règle 7) : tant que l'état du livre ne la mentionne pas, elle est « en attente ».
 * La liste `commandesTraitees` est lue de façon tolérante : absente ou de forme inattendue,
 * la commande reste en attente, jamais acceptée.
 */
export type Issue =
  { statut: "en_attente" } | { statut: "acceptee" } | { statut: "refusee"; raison: string };

const RAISON_PAR_DEFAUT = "Le moteur n'a pas pris cette demande en compte.";

export function issueCommande(etat: object, id: string): Issue {
  const liste = (etat as { commandesTraitees?: unknown }).commandesTraitees;
  if (!Array.isArray(liste)) return { statut: "en_attente" };
  for (const x of liste as unknown[]) {
    if (typeof x !== "object" || x === null) continue;
    const t = x as { id?: unknown; resultat?: unknown; raison?: unknown };
    if (t.id !== id) continue;
    if (t.resultat === "acceptee") return { statut: "acceptee" };
    if (t.resultat === "refusee") {
      const raison =
        typeof t.raison === "string" && t.raison.trim() !== "" ? t.raison : RAISON_PAR_DEFAUT;
      return { statut: "refusee", raison };
    }
  }
  return { statut: "en_attente" };
}

/** Identifiant cuid d'un livre de la base locale (anciens livres). Les livres GitHub n'en ont jamais la forme. */
export function estAncienLivre(id: string): boolean {
  return /^c[a-z0-9]{24}$/.test(id);
}

/** La source refuse une commande dont l'empreinte est périmée avec cette phrase fermée. */
export function estEmpreintePerimee(raison: string): boolean {
  return raison.startsWith("Le texte a changé");
}
