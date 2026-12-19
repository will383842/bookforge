/**
 * Histoires du livre avec leur statut d'honnêteté (4a.2-A) : module pur.
 * Les récits de l'auteur ne passent PAS par `trueStorySchema` (source obligatoire, 10 histoires
 * minimum) : ils ont des identifiants stables `auteur-1`, `auteur-2`…
 */
import { verdictsLesPlusSeveres, type FaitR2, type FaitR3 } from "./faits.js";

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
  // Schéma, « www. » et barre finale ignorés ; hôte en minuscules, chemin et requête gardés tels quels.
  const nue = url
    .trim()
    .replace(/#.*$/, "")
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
  const i = nue.search(/[/?]/);
  const hote = (i === -1 ? nue : nue.slice(0, i)).toLowerCase().replace(/^www\./, "");
  const reste = (i === -1 ? "" : nue.slice(i)).replace(/\/+$/, "");
  return hote + reste;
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
    r2: { facts: readonly FaitR2[] } | null | undefined;
    r3: { facts: readonly FaitR3[] } | null | undefined;
  },
): HistoirePourPrompt[] {
  const verdicts = verdictsLesPlusSeveres(faits.r3);
  const refutes = new Set([...verdicts].filter(([, v]) => v.status === "refute").map(([id]) => id));
  const precautions = new Set(
    [...verdicts].filter(([, v]) => v.status === "precaution").map(([id]) => id),
  );
  const r2Faits = faits.r2?.facts ?? [];
  // Lien par identifiant ou par adresse de source identique, jamais par ressemblance.
  const sourcesRefutees = new Set(
    r2Faits.filter((f) => refutes.has(f.id)).map((f) => normaliser(f.source.url)),
  );
  const sourcesConnues = new Set(r2Faits.map((f) => normaliser(f.source.url)));

  const sortie: HistoirePourPrompt[] = [];
  for (const h of r4?.stories ?? []) {
    const ids = h.factIds ?? [];
    if (ids.some((i) => refutes.has(i)) || sourcesRefutees.has(normaliser(h.source.url))) continue;
    // Lien incertain : un id absent de R3, ou (des faits réfutés existent) ni id ni source reconnue.
    const incertain =
      ids.some((i) => !verdicts.has(i)) ||
      (ids.length === 0 && refutes.size > 0 && !sourcesConnues.has(normaliser(h.source.url)));
    const reserve =
      ids.some((i) => precautions.has(i)) || incertain
        ? " Réserve : le lien avec les faits recoupés n'est pas pleinement confirmé, présente-la avec prudence."
        : "";
    sortie.push({
      id: h.id,
      statut: "sourcee",
      texte: h.summary,
      consigne: `Histoire sourcée : tu peux la raconter, sans rien inventer au-delà de la source.${reserve}`,
    });
  }
  recitsAuteur.forEach((r, i) => {
    if (r.texte.trim() === "") return; // numérotation d'origine gardée
    sortie.push({
      id: `auteur-${i + 1}`,
      statut: r.nature === "inventee" ? "inventee" : "racontee",
      texte: r.texte,
      consigne: consigneRecit(r),
    });
  });
  return sortie;
}
