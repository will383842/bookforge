/**
 * LE CALCUL DES DÉPENSES de la console (tâche 3.8i, point 1). Pur : il additionne les
 * `depense` des états déjà lus, en centimes ENTIERS de dollar, sans flottant.
 *
 * - Un livre illisible, ou dont un montant n'est pas un entier, n'est PAS compté à 0 :
 *   il est listé dans `manquants` et le total n'est plus présenté comme complet.
 * - L'état ne donne pas la dépense par mois : `parMois` vaut « non mesuré », jamais 0.
 */
import type { EtatLivre } from "@bookforge/shared";

export interface LigneLivre {
  id: string;
  titre: string;
  centimes: number;
  plafondCentimes: number;
}

export interface ResumeDepenses {
  totalCentimes: number;
  parLivre: LigneLivre[];
  parLangue: { langue: string; centimes: number }[];
  parCompte: { compte: "A" | "B" | "C"; centimes: number }[];
  parMois: { mesure: false };
  manquants: string[];
  complet: boolean;
}

const entier = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

function montantsValides(e: EtatLivre): boolean {
  const d = e.depense;
  return (
    entier(d.totalCentimes) &&
    entier(d.plafondCentimes) &&
    d.parLangue.every((x) => entier(x.centimes)) &&
    d.parCompte.every((x) => entier(x.centimes))
  );
}

export function calculerDepenses(
  livres: readonly EtatLivre[],
  illisibles: readonly string[],
): ResumeDepenses {
  const manquants = [...illisibles];
  const parLivre: LigneLivre[] = [];
  const langues = new Map<string, number>();
  const comptes = new Map<"A" | "B" | "C", number>();
  let total = 0;
  for (const e of livres) {
    if (!montantsValides(e)) {
      manquants.push(e.id);
      continue;
    }
    total += e.depense.totalCentimes;
    parLivre.push({
      id: e.id,
      titre: e.titre,
      centimes: e.depense.totalCentimes,
      plafondCentimes: e.depense.plafondCentimes,
    });
    for (const l of e.depense.parLangue)
      langues.set(l.langue, (langues.get(l.langue) ?? 0) + l.centimes);
    for (const c of e.depense.parCompte)
      comptes.set(c.compte, (comptes.get(c.compte) ?? 0) + c.centimes);
  }
  parLivre.sort((a, b) => b.centimes - a.centimes);
  return {
    totalCentimes: total,
    parLivre,
    parLangue: [...langues]
      .map(([langue, centimes]) => ({ langue, centimes }))
      .sort((a, b) => b.centimes - a.centimes),
    parCompte: [...comptes]
      .map(([compte, centimes]) => ({ compte, centimes }))
      .sort((a, b) => a.compte.localeCompare(b.compte)),
    parMois: { mesure: false },
    manquants,
    complet: manquants.length === 0,
  };
}
