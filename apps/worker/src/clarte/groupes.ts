/**
 * Groupes de chapitres, vagues d'étapes et arrêts (lot A1, vague 8).
 * Module pur : ni base, ni réseau, ni horloge, ni IA. Les entrées ne sont jamais modifiées.
 */

export const TAILLE_GROUPE = 3;

export interface Groupe {
  numero: number;
  chapitres: readonly number[];
}

function exigerEntierPositif(valeur: number, nom: string): void {
  if (!Number.isInteger(valeur) || valeur < 1) {
    throw new RangeError(`${nom} doit être un entier d'au moins 1`);
  }
}

/** Chapitre 1 seul, hors groupe. Groupe 1 = 2,3,4 ; groupe 2 = 5,6,7 ; le dernier peut être incomplet. */
export function groupesDeChapitres(total: number): Groupe[] {
  exigerEntierPositif(total, "total");
  const groupes: Groupe[] = [];
  for (let debut = 2; debut <= total; debut += TAILLE_GROUPE) {
    const chapitres: number[] = [];
    for (let n = debut; n < debut + TAILLE_GROUPE && n <= total; n++) chapitres.push(n);
    groupes.push({ numero: groupes.length + 1, chapitres });
  }
  return groupes;
}

export function groupeDuChapitre(n: number, total: number): Groupe | undefined {
  return groupesDeChapitres(total).find((g) => g.chapitres.includes(n));
}

/** Positions visibles pour écrire ou juger le chapitre n : tout ce qui précède SON groupe. */
export function chapitresVisibles(n: number, total: number): number[] {
  exigerEntierPositif(n, "n");
  exigerEntierPositif(total, "total");
  if (n > total) throw new RangeError("n dépasse le total");
  const groupe = groupeDuChapitre(n, total);
  const premier = groupe ? (groupe.chapitres[0] ?? n) : 1;
  const visibles: number[] = [];
  for (let i = 1; i < premier; i++) visibles.push(i);
  return visibles;
}

const CLE_GROUPEE = /^(?:E2|E3|E4|TRIBUNAL):chapitre:([1-9][0-9]*)$/;

function chapitreDeCle(cle: string): number | undefined {
  const m = CLE_GROUPEE.exec(cle);
  return m ? Number(m[1]) : undefined;
}

/** Étapes à lancer ensemble, dans l'ordre reçu. Au moins une si la liste n'est pas vide. */
export function choisirVague(pretes: readonly string[], total: number, largeur: number): string[] {
  exigerEntierPositif(total, "total");
  exigerEntierPositif(largeur, "largeur");
  const premiere = pretes[0];
  if (premiere === undefined) return [];
  const n = chapitreDeCle(premiere);
  const groupe = n === undefined ? undefined : groupeDuChapitre(n, total);
  if (n === undefined || !groupe) return [premiere];
  const vague = [premiere];
  const pris = new Set([n]);
  for (const cle of pretes.slice(1)) {
    if (vague.length >= largeur) break;
    const c = chapitreDeCle(cle);
    if (c === undefined || pris.has(c) || !groupe.chapitres.includes(c)) continue;
    pris.add(c);
    vague.push(cle);
  }
  return vague;
}

export type Arret = "argent" | "question" | "attente";

// paused_quota vers paused_user n'est pas une transition permise : on choisit avant d'écrire.
const PRIORITE: readonly Arret[] = ["argent", "question", "attente"];

export function arretPrioritaire(arrets: readonly Arret[]): Arret | undefined {
  return PRIORITE.find((a) => arrets.includes(a));
}
