/** Jugement des QR relus sur les pages rendues (tâche 6.4-A). Pur. */

import type { EtatControle } from "./juger-pages.js";

export interface QrAttendu {
  code: string;
  url: string;
}
export interface QrLu {
  page: number;
  url: string;
}

/** Adresse normalisée : `new URL().href`, sans barre finale superflue du chemin. */
function normaliser(adresse: string): string {
  try {
    const u = new URL(adresse);
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, "") || "/";
    return u.href;
  } catch {
    return adresse;
  }
}

/** `lus === null` : la relecture n'a pas pu avoir lieu → « non_fait », jamais « reussi ». */
export function jugerQr(
  attendus: readonly QrAttendu[],
  lus: readonly QrLu[] | null,
): { etat: EtatControle; manquants: string[]; inattendus: string[] } {
  if (lus === null) return { etat: "non_fait", manquants: [], inattendus: [] };
  // Comptage : chaque QR attendu consomme une lecture de la même adresse.
  const reste = new Map<string, number>();
  for (const l of lus) {
    const u = normaliser(l.url);
    reste.set(u, (reste.get(u) ?? 0) + 1);
  }
  const manquants: string[] = [];
  for (const a of attendus) {
    const u = normaliser(a.url);
    const n = reste.get(u) ?? 0;
    if (n > 0) reste.set(u, n - 1);
    else manquants.push(a.code);
  }
  const inattendus: string[] = [];
  for (const [u, n] of reste) if (n > 0) inattendus.push(u);
  const etat: EtatControle = manquants.length > 0 || inattendus.length > 0 ? "echoue" : "reussi";
  return { etat, manquants, inattendus };
}
