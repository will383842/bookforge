/** Phrases de l'écran Amazon, en français simple. Pures : testées sans rendu. */
import type { ChampFiche } from "./fiche";
import type { StatutCommande } from "./etat-commande";

export interface Phrase {
  texte: string;
  ton: "normal" | "alerte";
}

const pluriel = (n: number, un: string, plusieurs: string): string => (n > 1 ? plusieurs : un);

export function phraseLimite(c: ChampFiche): Phrase {
  const mot = pluriel(c.nombre, "caractère", "caractères");
  if (c.limite.statut === "a_confirmer") {
    return { texte: `${c.nombre} ${mot} · limite à confirmer`, ton: "normal" };
  }
  if (c.depasse) {
    return {
      texte: `${c.nombre} ${mot} sur ${c.limite.max} : ${c.nombre - c.limite.max} de trop, Amazon coupera la fin`,
      ton: "alerte",
    };
  }
  return { texte: `${c.nombre} ${mot} sur ${c.limite.max}`, ton: "normal" };
}

export function phraseElements(c: ChampFiche): Phrase | null {
  if (c.elements === null || c.attendu === null) return null;
  const n = c.elements.length;
  const nom = c.cle === "mots-cles" ? ["mot-clé", "mots-clés"] : ["catégorie", "catégories"];
  const mot = pluriel(n, nom[0]!, nom[1]!);
  if (c.cle === "categories") {
    // docs/chantiers/2026-12-19/fabrication.md : « 3 catégories maximum ».
    if (n <= c.attendu) return { texte: `${n} ${mot} sur ${c.attendu} au plus`, ton: "normal" };
    return {
      texte: `${n} ${mot} sur ${c.attendu} au plus : ${n - c.attendu} de trop`,
      ton: "alerte",
    };
  }
  if (n === c.attendu) return { texte: `${n} ${mot} sur ${c.attendu}`, ton: "normal" };
  if (n < c.attendu) {
    return { texte: `${n} ${mot} sur ${c.attendu} : il en manque ${c.attendu - n}`, ton: "alerte" };
  }
  return { texte: `${n} ${mot} sur ${c.attendu} : ${n - c.attendu} de trop`, ton: "alerte" };
}

export function phraseStatut(s: StatutCommande): string {
  switch (s.statut) {
    case "en_attente":
      return "En attente de prise en compte.";
    case "acceptee":
      return "Prise en compte : ta publication est notée.";
    case "refusee":
      return `Refusée : ${s.raison}`;
  }
}

/** Le titre de la fiche doit être celui du livre (couverture). Jamais réécrit, seulement signalé. */
export function avertissementTitre(
  champs: readonly ChampFiche[],
  titreLivre: string,
): Phrase | null {
  const t = champs.find((c) => c.cle === "titre");
  if (t === undefined) return null;
  if (t.valeur.normalize("NFC").trim() === titreLivre.normalize("NFC").trim()) return null;
  return {
    texte: `Le titre de la fiche (« ${t.valeur} ») n'est pas celui du livre (« ${titreLivre} »). Il doit être identique à celui de la couverture.`,
    ton: "alerte",
  };
}
