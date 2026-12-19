/** Fichiers à déposer chez Amazon : nom, empreinte (si le moteur la donne) et téléchargement. */

export interface FichierADeposer {
  nom: string;
  /** SHA-256 donné par le moteur : obligatoire dans le contrat commun (`fichierPublieSchema`). */
  empreinte: string;
  /** « aaaaaaaa…bbbbbbbb ». */
  empreinteCourte: string;
  href: string;
  type: string;
}

export function urlTelechargement(livre: string, nom: string): string {
  return `/livre/${encodeURIComponent(livre)}/amazon/fichier?nom=${encodeURIComponent(nom)}`;
}

const HEX = /^[0-9a-f]{64}$/;

export function listerFichiers(livre: string, publies: readonly unknown[]): FichierADeposer[] {
  const sortie: FichierADeposer[] = [];
  for (const f of publies) {
    if (typeof f !== "object" || f === null) continue;
    const o = f as Record<string, unknown>;
    if (typeof o.nom !== "string" || o.nom.trim() === "") continue;
    if (
      typeof o.chemin !== "string" ||
      o.chemin.startsWith("/") ||
      o.chemin.split(/[\\/]/).includes("..")
    ) {
      continue;
    }
    if (typeof o.empreinte !== "string" || !HEX.test(o.empreinte)) continue;
    const empreinte = o.empreinte;
    sortie.push({
      nom: o.nom,
      empreinte,
      empreinteCourte: `${empreinte.slice(0, 8)}…${empreinte.slice(-8)}`,
      href: urlTelechargement(livre, o.nom),
      type: (o.chemin.split(".").pop() ?? "").toLowerCase(),
    });
  }
  return sortie;
}
