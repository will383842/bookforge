/** Décisions pures de l'écran Lire : ce que Will peut faire, et la touche qui choisit un bloc. */
export type PhaseEnvoi = "libre" | "envoi" | "attente" | "acceptee" | "refusee" | "perimee";

export interface Possibilite {
  possible: boolean;
  /** Pourquoi l'action est coupée, en français ; nulle si elle est permise. */
  raison: string | null;
}

/**
 * Seul l'envoi EN COURS verrouille (le double clic est déjà porté par l'identifiant
 * d'intention). Une commande « en attente » peut durer des heures : elle ne bloque rien.
 */
export function actionsPossibles(e: {
  enLigne: boolean;
  depuisCache: boolean;
  phase: PhaseEnvoi;
}): Possibilite {
  if (e.depuisCache)
    return { possible: false, raison: "Donnée ancienne : tu peux lire, pas répondre." };
  if (!e.enLigne) return { possible: false, raison: "Pas d'internet. Tu peux lire, pas répondre." };
  if (e.phase === "envoi") return { possible: false, raison: null };
  return { possible: true, raison: null };
}

/** Entrée choisit un bloc, sauf sur un lien : le clavier doit pouvoir suivre un lien. */
export function toucheChoisitBloc(touche: string, surUnLien: boolean): boolean {
  return touche === "Enter" && !surUnLien;
}
