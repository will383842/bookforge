/**
 * Contrôles MÉCANIQUES de l'essai. Trois états seulement : « réussi », « échec », « non
 * fait ». Un contrôle qui n'a pas tourné (arrêt au plafond, passage non réécrit) vaut
 * « non fait » — jamais « réussi ».
 */

export type EtatControle = "reussi" | "echec" | "non fait";

export interface Controle {
  nom: string;
  etat: EtatControle;
  detail: string;
}

/** Première ligne titre (`# …`) d'un texte, sans le dièse ; `undefined` s'il n'y en a pas. */
export function titreDuTexte(texte: string): string | undefined {
  const ligne = texte.split(/\r?\n/).find((l) => l.trim() !== "");
  const m = ligne === undefined ? null : /^#{1,6}\s+(.*\S)\s*$/.exec(ligne);
  return m?.[1];
}

/** Casse, accents et apostrophes typographiques neutralisés pour la recherche d'un nom. */
export function normaliser(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/** Vrai si `nom` apparaît comme suite de MOTS ENTIERS dans `texte` (déjà normalisés). */
export function contientMotsEntiers(texte: string, nom: string): boolean {
  const n = nom.trim();
  if (n === "") return false;
  const echappe = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${echappe}(?![\\p{L}\\p{N}])`, "u").test(texte);
}

/** Titre jamais changé : le titre du passage ET (s'il y figure) celui du livre. */
export function controleTitre(
  nom: string,
  original: string,
  reecrit: string | undefined,
  titreLivre: string,
): Controle {
  if (reecrit === undefined) {
    return { nom, etat: "non fait", detail: "Passage non réécrit : titre non vérifié." };
  }
  const avant = titreDuTexte(original);
  const apres = titreDuTexte(reecrit);
  if (avant !== apres) {
    return {
      nom,
      etat: "echec",
      detail: `Titre changé : « ${avant ?? "(aucun)"} » devient « ${apres ?? "(aucun)"} ».`,
    };
  }
  if (original.includes(titreLivre) && !reecrit.includes(titreLivre)) {
    return { nom, etat: "echec", detail: `Le titre du livre « ${titreLivre} » a disparu.` };
  }
  return { nom, etat: "reussi", detail: "Titre identique à l'original." };
}

/** Aucun nom d'inspiration dans le texte produit. */
export function controleInspiration(
  nom: string,
  reecrit: string | undefined,
  inspiration: readonly string[],
): Controle {
  if (reecrit === undefined) {
    return { nom, etat: "non fait", detail: "Passage non réécrit : recherche non faite." };
  }
  const texte = normaliser(reecrit);
  const cites = inspiration.filter((n) => contientMotsEntiers(texte, normaliser(n)));
  if (cites.length > 0) {
    return {
      nom,
      etat: "echec",
      detail: `Inspiration citée dans le texte : ${cites.map((c) => `« ${c} »`).join(", ")}.`,
    };
  }
  return { nom, etat: "reussi", detail: "Aucun nom d'inspiration dans le texte." };
}
