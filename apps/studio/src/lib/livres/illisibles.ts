import type { Resultat } from "../source/types";

export interface LivreIllisible {
  id: string;
  titre?: string;
}

/** La source d'exemples signale ses livres abîmés ; la vraie source passe par `problemes`. */
export interface AvecIllisibles {
  listerIllisibles?: () => readonly LivreIllisible[];
}

/**
 * Les livres de la liste qui n'ont pas pu être lus, de la vraie source (`problemes`) comme de
 * la source d'exemples : un livre invalide ne disparaît jamais en silence.
 */
export function listerIllisibles(r: Resultat<unknown>, source: AvecIllisibles): LivreIllisible[] {
  const vus = new Set<string>();
  const sortie: LivreIllisible[] = [];
  const ajouter = (i: LivreIllisible): void => {
    if (vus.has(i.id)) return;
    vus.add(i.id);
    sortie.push(i);
  };
  if (r.ok) for (const p of r.problemes ?? []) ajouter({ id: p.livre });
  for (const i of source.listerIllisibles?.() ?? []) ajouter(i);
  return sortie;
}
