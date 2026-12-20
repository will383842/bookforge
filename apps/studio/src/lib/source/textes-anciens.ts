/**
 * 3.8k (D-178) — phrases des anciens livres. Lecture seule : aucune ne promet un geste fermé.
 */
export type NaturePauseAncienne = "validation" | "arbitrage" | "utilisateur";

/** Ce que dit la bannière d'un ancien run en pause. Jamais « valide », « tranche » ni « reprends ». */
export function phraseDeReprise(statut: string, nature: NaturePauseAncienne): string {
  if (statut !== "paused_user") return "";
  return nature === "utilisateur"
    ? "en pause, consultable seulement"
    : "en attente, consultable seulement";
}
