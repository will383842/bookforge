/**
 * Liste unique et courte de corrections (5.3-A, `clarte-1`).
 *
 * Module pur : ni base, ni réseau, ni horloge, ni appel IA. Même entrée, même sortie ;
 * les entrées ne sont jamais modifiées. Il reçoit les reproches de tous les juges qui ont
 * refusé, retire ceux dont la citation a disparu du texte, fusionne les doublons, classe
 * (faits d'abord, puis gravité) et ne retient que les `maximum` premiers.
 *
 * Limites : le module ne compte pas les tours de correction (ce compte se lit en base,
 * partie B). Deux reproches ne fusionnent que si leurs passages se recouvrent au même
 * endroit du texte normalisé (toutes les positions de chaque citation sont comparées). Un reproche dont la citation est trop courte pour ancrer quoi que ce soit
 * (moins de 3 caractères significatifs) est traité comme introuvable.
 */

import type { Charge } from "@bookforge/shared";
import { findUnverifiableQuotes, normalizeForQuoteSearch } from "@bookforge/tribunal";

export interface RefusDeJuge {
  judgeKey: string;
  charges: readonly Charge[];
}

export interface ReprocheChoisi extends Charge {
  judgeKey: string;
  aussi: { judgeKey: string; explanation: string; suggestion?: string }[];
}

export interface ChoixCorrections {
  retenus: ReprocheChoisi[];
  reportes: ReprocheChoisi[];
  citationsIntrouvables: { judgeKey: string; quote: string }[];
}

export const REPROCHES_MAX = 5;

const JUGE_FAITS = "X-exactitude";
const JUGE_LECTEUR = "L-lecteur";
const ORDRE_JUGES = [JUGE_FAITS, "L12-clarte", "H-harmonie", "V-voix", JUGE_LECTEUR];
const RANG_GRAVITE: Record<Charge["severity"], number> = { majeur: 0, important: 1, mineur: 2 };

interface Candidat {
  judgeKey: string;
  charge: Charge;
  citation: string;
  position: number;
  /** Toutes les positions de la citation dans le texte normalisé. */
  positions: number[];
  ordre: number;
  groupe: number;
  gravite: number;
  rangJuge: number;
}

function rangJuge(cle: string): number {
  const i = ORDRE_JUGES.indexOf(cle);
  return i === -1 ? ORDRE_JUGES.length : i;
}

function toutesPositions(texte: string, citation: string): number[] {
  const positions: number[] = [];
  if (citation === "") return positions;
  for (let i = texte.indexOf(citation); i !== -1; i = texte.indexOf(citation, i + 1)) {
    positions.push(i);
  }
  return positions;
}

/** Vrai si une occurrence de `a` recouvre une occurrence de `b` au même endroit du texte. */
function seRecouvrent(a: Candidat, b: Candidat): boolean {
  return a.positions.some((pa) =>
    b.positions.some((pb) => pa < pb + b.citation.length && pb < pa + a.citation.length),
  );
}

function comparer(a: Candidat, b: Candidat): number {
  return (
    a.groupe - b.groupe ||
    a.gravite - b.gravite ||
    a.rangJuge - b.rangJuge ||
    a.position - b.position ||
    a.ordre - b.ordre
  );
}

export function choisirCorrections(
  refus: readonly RefusDeJuge[],
  texte: string,
  options: { maximum?: number; bloquantsSeulement?: boolean } = {},
): ChoixCorrections {
  const maximum = options.maximum ?? REPROCHES_MAX;
  if (!Number.isInteger(maximum) || maximum < 1) {
    throw new RangeError(
      `maximum doit être un entier supérieur ou égal à 1 (reçu : ${String(maximum)})`,
    );
  }

  const cible = normalizeForQuoteSearch(texte);
  const candidats: Candidat[] = [];
  const citationsIntrouvables: ChoixCorrections["citationsIntrouvables"] = [];
  let ordre = 0;

  for (const { judgeKey, charges } of refus) {
    for (const charge of charges) {
      const introuvable = findUnverifiableQuotes([charge], texte).length > 0;
      if (introuvable) {
        citationsIntrouvables.push({ judgeKey, quote: charge.quote });
        continue;
      }
      const citation = normalizeForQuoteSearch(charge.quote);
      const faitsPrioritaire =
        judgeKey === JUGE_FAITS &&
        (charge.severity === "majeur" || charge.severity === "important");
      candidats.push({
        judgeKey,
        charge,
        citation,
        position: cible.indexOf(citation),
        positions: toutesPositions(cible, citation),
        ordre: ordre++,
        groupe: faitsPrioritaire ? 0 : 1,
        gravite: RANG_GRAVITE[charge.severity],
        rangJuge: rangJuge(judgeKey),
      });
    }
  }

  candidats.sort(comparer);

  // Doublons : le mieux classé garde le reproche, les autres vont dans `aussi`.
  const gardes: { candidat: Candidat; choisi: ReprocheChoisi; bloquant: boolean }[] = [];
  const estBloquant = (c: Candidat): boolean =>
    c.charge.severity === "majeur" && c.judgeKey !== JUGE_LECTEUR;
  for (const candidat of candidats) {
    const hote = gardes.find(({ candidat: g }) => seRecouvrent(g, candidat));
    if (hote) {
      const { judgeKey, charge } = candidat;
      if (estBloquant(candidat)) hote.bloquant = true;
      hote.choisi.aussi.push({
        judgeKey,
        explanation: charge.explanation,
        ...(charge.suggestion !== undefined ? { suggestion: charge.suggestion } : {}),
      });
    } else {
      gardes.push({
        candidat,
        choisi: { ...candidat.charge, judgeKey: candidat.judgeKey, aussi: [] },
        bloquant: estBloquant(candidat),
      });
    }
  }

  const retenus: ReprocheChoisi[] = [];
  const reportes: ReprocheChoisi[] = [];
  for (const { choisi, bloquant } of gardes) {
    // Éligibilité : gravité maximale du groupe (hôte et `aussi`), pas celle de l'hôte seul.
    const eligible = !options.bloquantsSeulement || bloquant;
    if (eligible && retenus.length < maximum) retenus.push(choisi);
    else reportes.push(choisi);
  }

  return { retenus, reportes, citationsIntrouvables };
}
