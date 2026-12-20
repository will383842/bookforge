/**
 * Le contrôle des NOMS D'INSPIRATION (un auteur, un livre qui ne doit pas paraître dans le
 * livre). Une seule règle, partagée : l'outil d'essai (CLI) et le refus d'une remarque de
 * l'auteur (worker) l'appellent, aucun des deux ne la recopie.
 */

export type EtatControle = "reussi" | "echec" | "non fait";

export interface Controle {
  nom: string;
  etat: EtatControle;
  detail: string;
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

/**
 * Les noms propres d'une référence libre (« à la manière de Marc Dupont ») : les suites d'AU
 * MOINS DEUX mots à majuscule. Un mot seul n'est jamais extrait (« Marc », « À »), pour ne pas
 * alerter sur un prénom ou une majuscule de début de phrase.
 */
export function nomsPropres(texte: string): string[] {
  const suites = texte.match(/\p{Lu}[\p{L}'’-]*(?:[ \u00a0]+\p{Lu}[\p{L}'’-]*)+/gu);
  if (suites === null) return [];
  // « Comme Marc Dupont » : le premier mot est peut-être une majuscule de début de phrase.
  // Une suite d'au moins trois mots donne donc aussi sa suite sans son premier mot.
  return suites.flatMap((suite) => {
    const mots = suite.split(/[ \u00a0]+/);
    return mots.length >= 3 ? [suite, mots.slice(1).join(" ")] : [suite];
  });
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
