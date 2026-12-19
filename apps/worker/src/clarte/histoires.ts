/**
 * Histoires du livre avec leur statut d'honnêteté (4a.2-A) : module pur.
 * Les récits de l'auteur ne passent PAS par `trueStorySchema` (source obligatoire, 10 histoires
 * minimum) : ils ont des identifiants stables `auteur-1`, `auteur-2`…
 */
import { faitsUtilisables, type FaitR2, type FaitR3 } from "./faits.js";

export type StatutHistoire = "sourcee" | "racontee" | "inventee";

export interface HistoireR4 {
  id: string;
  title: string;
  summary: string;
  source: { url: string };
  /** Facultatif : identifiants de faits R2 sur lesquels l'histoire repose. */
  factIds?: readonly string[];
}

export interface RecitAuteur {
  texte: string;
  /** « inventee » : exemple imaginé ; absent = récit vécu ou rapporté (« racontee »). */
  nature?: "inventee";
  accordPublication?: boolean;
  nomsChanges?: boolean;
}

export interface HistoirePourPrompt {
  id: string;
  statut: StatutHistoire;
  texte: string;
  consigne: string;
}

function normaliser(url: string): string {
  return url.trim().replace(/#.*$/, "").replace(/\/+$/, "").toLowerCase();
}

function consigneRecit(r: RecitAuteur): string {
  if (r.nature === "inventee") {
    return "Histoire inventée : annonce-la toujours au lecteur (« imagine », « prenons un exemple »). Ne la présente jamais comme réelle.";
  }
  const noms =
    r.accordPublication === true && r.nomsChanges !== true
      ? "L'auteur a donné son accord de publication : les vrais noms sont permis."
      : "Les noms sont changés par défaut : n'emploie aucun vrai nom, invente des prénoms neutres.";
  return `Récit de l'auteur, raconté tel quel : n'ajoute rien, garde l'incertitude de l'auteur (ne précise ni date, ni chiffre, ni détail qu'il n'a pas donnés). ${noms}`;
}

export function histoiresDuLivre(
  r4: { stories: readonly HistoireR4[] } | null | undefined,
  recitsAuteur: readonly RecitAuteur[],
  faits: {
    r2?: { facts: readonly FaitR2[] } | null | undefined;
    r3?: { facts: readonly FaitR3[] } | null | undefined;
  } = {},
): HistoirePourPrompt[] {
  const { ecartes } = faitsUtilisables(faits.r2, faits.r3);
  const refutes = new Set([
    ...ecartes,
    ...(faits.r3?.facts ?? []).filter((v) => v.status === "refute").map((v) => v.factId),
  ]);
  // Lien par identifiant ou par adresse de source identique, jamais par ressemblance.
  const sourcesRefutees = new Set(
    (faits.r2?.facts ?? []).filter((f) => refutes.has(f.id)).map((f) => normaliser(f.source.url)),
  );
  const precautions = new Set(
    (faits.r3?.facts ?? []).filter((v) => v.status === "precaution").map((v) => v.factId),
  );

  const sortie: HistoirePourPrompt[] = [];
  for (const h of r4?.stories ?? []) {
    const ids = h.factIds ?? [];
    if (ids.some((i) => refutes.has(i)) || sourcesRefutees.has(normaliser(h.source.url))) continue;
    const reserve = ids.some((i) => precautions.has(i))
      ? " Réserve : un fait sur lequel elle repose n'est pas pleinement confirmé, présente-le avec prudence."
      : "";
    sortie.push({
      id: h.id,
      statut: "sourcee",
      texte: h.summary,
      consigne: `Histoire sourcée : tu peux la raconter, sans rien inventer au-delà de la source.${reserve}`,
    });
  }
  recitsAuteur.forEach((r, i) => {
    sortie.push({
      id: `auteur-${i + 1}`,
      statut: r.nature === "inventee" ? "inventee" : "racontee",
      texte: r.texte,
      consigne: consigneRecit(r),
    });
  });
  return sortie;
}
