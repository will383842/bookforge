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

/** `lus === null` : la relecture n'a pas pu avoir lieu → « non_fait », jamais « reussi ». */
export function jugerQr(
  attendus: readonly QrAttendu[],
  lus: readonly QrLu[] | null,
): { etat: EtatControle; manquants: string[]; inattendus: string[] } {
  if (lus === null) return { etat: "non_fait", manquants: [], inattendus: [] };
  const urlsLues = new Set(lus.map((l) => l.url));
  const urlsAttendues = new Set(attendus.map((a) => a.url));
  const manquants = attendus.filter((a) => !urlsLues.has(a.url)).map((a) => a.code);
  const inattendus = [...urlsLues].filter((u) => !urlsAttendues.has(u));
  const etat: EtatControle = manquants.length > 0 || inattendus.length > 0 ? "echoue" : "reussi";
  return { etat, manquants, inattendus };
}
