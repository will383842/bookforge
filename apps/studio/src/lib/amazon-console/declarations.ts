/**
 * Les trois décisions que Will prend seul sur le formulaire d'Amazon. Rien n'est coché
 * d'avance, et la console ne coche jamais à sa place. Les coches restent dans le navigateur
 * de Will (par livre et par langue) : elles n'ont pas d'effet sur le moteur.
 */

export type CleDeclaration = "ia" | "exclusivite" | "epreuve";

export interface Declaration {
  cle: CleDeclaration;
  titre: string;
  explication: string;
  coche: string;
}

export const DECLARATIONS: readonly Declaration[] = [
  {
    cle: "ia",
    titre: "Déclaration sur l'intelligence artificielle",
    explication:
      "Amazon demande si le texte, les images ou la traduction ont été créés avec une IA. Ce livre a été écrit avec une IA : indique-le pour le texte, et pour les images ou la traduction si c'est le cas. Réponds toi-même dans le formulaire d'Amazon, avec honnêteté : c'est toi qui engages ton compte. BookForge ne répond jamais à ta place.",
    coche: "J'ai lu la question d'Amazon et j'y ai répondu moi-même",
  },
  {
    cle: "exclusivite",
    titre: "Exclusivité Kindle (KDP Select)",
    explication:
      "Si tu acceptes, ton livre numérique reste en vente chez Amazon seulement pendant une durée fixée par Amazon, et peut en échange entrer dans Kindle Unlimited. Les conditions exactes (durée, autres boutiques) sont à vérifier sur la page d'aide d'Amazon avant de choisir. C'est un choix à faire pour chaque livre.",
    coche: "J'ai choisi, pour ce livre, d'accepter ou non l'exclusivité",
  },
  {
    cle: "epreuve",
    titre: "Épreuve papier",
    explication:
      "Conseil : commande un exemplaire d'épreuve chez Amazon avant de vendre le livre papier, puis feuillette-le (marges, images, couverture). Ce qui est imprimé peut différer de l'écran. Ce n'est pas une obligation.",
    coche: "J'ai reçu et vérifié l'épreuve papier, ou je n'imprime pas ce livre",
  },
];

export interface Stockage {
  getItem(cle: string): string | null;
  setItem(cle: string, valeur: string): void;
}

export type Coches = Record<CleDeclaration, boolean>;

const VIDE: Coches = { ia: false, exclusivite: false, epreuve: false };

export function cleStockage(livre: string, langue: string): string {
  return `bookforge.amazon.coches.${livre}.${langue}`;
}

/** Lit les coches ; toute valeur douteuse vaut « non coché ». Ne lève jamais. */
export function lireCoches(stockage: Stockage | null, livre: string, langue: string): Coches {
  if (stockage === null) return { ...VIDE };
  try {
    const brut = stockage.getItem(cleStockage(livre, langue));
    if (brut === null) return { ...VIDE };
    const v: unknown = JSON.parse(brut);
    if (typeof v !== "object" || v === null) return { ...VIDE };
    const o = v as Record<string, unknown>;
    return { ia: o.ia === true, exclusivite: o.exclusivite === true, epreuve: o.epreuve === true };
  } catch {
    return { ...VIDE };
  }
}

/** Écrit les trois booléens, rien d'autre. Un stockage bloqué n'est pas une erreur. */
export function ecrireCoches(
  stockage: Stockage | null,
  livre: string,
  langue: string,
  coches: Coches,
): void {
  if (stockage === null) return;
  try {
    stockage.setItem(
      cleStockage(livre, langue),
      JSON.stringify({ ia: coches.ia, exclusivite: coches.exclusivite, epreuve: coches.epreuve }),
    );
  } catch {
    /* navigateur privé ou stockage bloqué : la coche vaut pour cette page seulement */
  }
}
