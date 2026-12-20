/**
 * Recherche des noms d'inspiration dans les textes d'un livre (COMMUN-A, `clarte-1`).
 *
 * Module pur : aucune base, aucun appel. Même logique que `controleInspiration` de la CLI
 * (mots entiers, sans casse ni accents, apostrophes unifiées), recopiée ici parce que le
 * worker ne dépend pas de la CLI. La fusion des deux copies viendra plus tard.
 *
 * Limites : un nom écrit dans une image n'est pas détecté ; un prénom seul qui est aussi un
 * mot courant (« marc de café ») donne un faux positif — fournir des noms complets.
 */

import type { RESULTATS_CONTROLE } from "@bookforge/shared";

export type EtatControle = (typeof RESULTATS_CONTROLE)[number];

export interface TexteAControler {
  /** Où se trouve le texte (« chapitre 3 », « quatrième de couverture »…). */
  ou: string;
  texte: string;
}

export interface ResultatInspiration {
  etat: EtatControle;
  trouves: { nom: string; ou: string }[];
  detail: string;
}

/**
 * Casse, accents, apostrophes et tirets neutralisés ; espaces et retours unifiés ;
 * « œ » = « oe », « æ » = « ae ». Les tirets de liaison (‐ ‑ ‒ − et le demi-cadratin entre
 * deux lettres) deviennent « - » ; les tirets de ponctuation (— ―) restent tels quels.
 */
function normaliser(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[’‘`]/g, "'")
    .replace(/[\u2010\u2011\u2012\u2212]/g, "-")
    .replace(/(?<=\p{L})\u2013(?=\p{L})/gu, "-")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae");
}

/**
 * Vrai si `nom` apparaît comme suite de MOTS ENTIERS dans `texte` (déjà normalisés).
 * Les mots du nom se lient par une espace OU un trait d'union (« Jean Paul » = « Jean-Paul »).
 * Un nom qui n'est qu'un morceau d'un nom composé (« Marc » dans « Marc-Antoine ») n'est pas
 * une alerte : la borne refuse une lettre ou un chiffre, ou un trait d'union suivi d'une lettre.
 */
function contientMotsEntiers(texte: string, nom: string): boolean {
  const n = nom.trim();
  if (n === "") return false;
  const corps = n
    .split(/[ -]+/)
    .filter((m) => m !== "")
    .map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("[ -]");
  const lettre = "[\\p{L}\\p{N}]";
  const motif = `(?<!${lettre})(?<!${lettre}-)${corps}(?!${lettre})(?!-${lettre})`;
  return new RegExp(motif, "u").test(texte);
}

export function chercherInspirations(
  textes: readonly TexteAControler[],
  noms: readonly string[] | undefined,
): ResultatInspiration {
  if (noms === undefined) {
    return {
      etat: "non_fait",
      trouves: [],
      detail: "liste des inspirations illisible : recherche non faite",
    };
  }
  if (textes.length === 0 || textes.every((t) => t.texte.trim() === "")) {
    return { etat: "non_fait", trouves: [], detail: "aucun texte fourni : recherche non faite" };
  }
  if (noms.length === 0) {
    return { etat: "reussi", trouves: [], detail: "aucun nom à chercher" };
  }

  const normalises = textes.map((t) => ({ ou: t.ou, texte: normaliser(t.texte) }));
  const trouves: { nom: string; ou: string }[] = [];
  for (const nom of noms) {
    const cherche = normaliser(nom).trim();
    for (const t of normalises) {
      if (contientMotsEntiers(t.texte, cherche)) trouves.push({ nom, ou: t.ou });
    }
  }
  if (trouves.length > 0) {
    return {
      etat: "echoue",
      trouves,
      detail: `inspiration citée : ${trouves.map((x) => `« ${x.nom} » (${x.ou})`).join(", ")}`,
    };
  }
  return { etat: "reussi", trouves: [], detail: "aucun nom d'inspiration dans les textes" };
}
