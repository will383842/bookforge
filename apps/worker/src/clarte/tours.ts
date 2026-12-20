/**
 * Décider des tours de correction (lot A3). Module pur : ni base, ni réseau,
 * ni horloge, ni IA. Les entrées ne sont jamais modifiées.
 */

export type Etage = "chapitre" | "groupe" | "final";

/** Nombre maximal de corrections par étage. Jamais de tour supplémentaire. */
export const TOURS_MAX: Readonly<Record<Etage, number>> = { chapitre: 1, groupe: 1, final: 2 };

/**
 * Suite à donner à un jugement.
 * `passer-au-groupe` n'existe qu'à l'étage chapitre. Un appelant sans groupe
 * (le chapitre 1) le traite comme `demander`.
 */
export type Suite =
  | { faire: "accepter" }
  | { faire: "corriger"; bloquantsSeulement: boolean }
  | { faire: "passer-au-groupe" }
  | { faire: "demander" };

function entierPositif(valeur: number, nom: string): void {
  if (!Number.isInteger(valeur) || valeur < 0) {
    throw new RangeError(`${nom} doit être un entier positif ou nul (reçu ${String(valeur)})`);
  }
}

/**
 * `refus` ne compte que les juges bloquants : `bloquants` = défauts « majeur »,
 * `autres` = le reste. `L-lecteur` conseille, il ne lance jamais une correction seul.
 */
export function suiteApresJugement(
  etage: Etage,
  correctionsFaites: number,
  refus: { bloquants: number; autres: number },
): Suite {
  entierPositif(correctionsFaites, "correctionsFaites");
  entierPositif(refus.bloquants, "bloquants");
  entierPositif(refus.autres, "autres");
  if (refus.bloquants + refus.autres === 0) return { faire: "accepter" };

  if (etage === "final") {
    if (correctionsFaites === 0) return { faire: "corriger", bloquantsSeulement: false };
    // Tour 2 : défauts bloquants seulement. Jamais de tour 3.
    if (refus.bloquants === 0) return { faire: "accepter" };
    if (correctionsFaites < TOURS_MAX.final) return { faire: "corriger", bloquantsSeulement: true };
    return { faire: "demander" };
  }
  if (correctionsFaites < TOURS_MAX[etage]) return { faire: "corriger", bloquantsSeulement: false };
  return etage === "chapitre" ? { faire: "passer-au-groupe" } : { faire: "demander" };
}

export interface VersionJugee {
  version: number;
  textHash: string;
  bloquants: number;
  moyenne: number;
}

/**
 * Moins de bloquants, puis meilleure moyenne ; à égalité, la plus ANCIENNE.
 * Une note illisible lève `RangeError` : elle ne doit jamais faire gagner une version.
 */
export function meilleureVersion(versions: readonly VersionJugee[]): VersionJugee | undefined {
  let meilleure: VersionJugee | undefined;
  for (const v of versions) {
    entierPositif(v.bloquants, "bloquants");
    if (!Number.isFinite(v.moyenne)) {
      throw new RangeError(`moyenne doit être un nombre (reçu ${String(v.moyenne)})`);
    }
    if (
      meilleure === undefined ||
      v.bloquants < meilleure.bloquants ||
      (v.bloquants === meilleure.bloquants && v.moyenne > meilleure.moyenne) ||
      (v.bloquants === meilleure.bloquants &&
        v.moyenne === meilleure.moyenne &&
        v.version < meilleure.version)
    ) {
      meilleure = v;
    }
  }
  return meilleure;
}

export interface VersionEcrite {
  version: number;
  producedBy: string;
}

const PREFIXE_CORRECTION = "correction:";
const PREFIXE_RESTAURATION = "restauration:";

/** `numero` commence à 1 : un autre numéro ne serait pas compté par `correctionsFaites`. */
export function marqueCorrection(etage: Etage, numero: number, runId: string): string {
  if (!Number.isInteger(numero) || numero < 1) {
    throw new RangeError(`numero doit être un entier à partir de 1 (reçu ${String(numero)})`);
  }
  return `${PREFIXE_CORRECTION}${etage}:${String(numero)}:${runId}`;
}

export function marqueRestauration(runId: string): string {
  return `${PREFIXE_RESTAURATION}${runId}`;
}

function estCorrectionOuRestauration(producedBy: string): boolean {
  return producedBy.startsWith(PREFIXE_CORRECTION) || producedBy.startsWith(PREFIXE_RESTAURATION);
}

/** Corrections d'un étage, pour ce run, depuis la dernière ÉCRITURE du chapitre. */
export function correctionsFaites(
  versions: readonly VersionEcrite[],
  etage: Etage,
  runId: string,
): number {
  let derniereEcriture = Number.NEGATIVE_INFINITY;
  for (const v of versions) {
    if (!estCorrectionOuRestauration(v.producedBy) && v.version > derniereEcriture) {
      derniereEcriture = v.version;
    }
  }
  const debut = `${PREFIXE_CORRECTION}${etage}:`;
  const fin = `:${runId}`;
  let total = 0;
  for (const v of versions) {
    if (v.version <= derniereEcriture) continue;
    const m = v.producedBy;
    if (!m.startsWith(debut) || !m.endsWith(fin)) continue;
    const numero = m.slice(debut.length, m.length - fin.length);
    if (/^[1-9]\d*$/.test(numero)) total++;
  }
  return total;
}

/** Même juge et même critère dans trois chapitres différents au moins. */
export function defautRepete(
  refus: readonly { position: number; judgeKey: string; critere: string }[],
): { judgeKey: string; critere: string; positions: number[] } | undefined {
  const groupes = new Map<string, { judgeKey: string; critere: string; positions: Set<number> }>();
  for (const r of refus) {
    const cle = JSON.stringify([r.judgeKey, r.critere]);
    const g = groupes.get(cle) ?? {
      judgeKey: r.judgeKey,
      critere: r.critere,
      positions: new Set(),
    };
    g.positions.add(r.position);
    groupes.set(cle, g);
  }
  let retenu: { judgeKey: string; critere: string; positions: number[] } | undefined;
  for (const g of groupes.values()) {
    if (g.positions.size < 3) continue;
    const c = {
      judgeKey: g.judgeKey,
      critere: g.critere,
      positions: [...g.positions].sort((a, b) => a - b),
    };
    if (
      retenu === undefined ||
      c.positions.length > retenu.positions.length ||
      (c.positions.length === retenu.positions.length &&
        `${c.judgeKey}\u0000${c.critere}` < `${retenu.judgeKey}\u0000${retenu.critere}`)
    ) {
      retenu = c;
    }
  }
  return retenu;
}
