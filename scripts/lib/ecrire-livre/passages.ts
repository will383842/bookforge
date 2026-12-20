/**
 * Lecture des passages GitHub (`gh run list`), fonctions PURES (PR 48, point 6).
 * `databaseId` croît avec le temps : « inférieur » veut dire « lancé avant ».
 */
export interface LignePassage {
  databaseId: number;
  displayTitle: string;
  conclusion?: string | null;
  status?: string | null;
}

/** Même forme que `run-name` de livre.yml. */
export function nomDePassage(livre: string, idCommande: string): string {
  return `livre ${livre} · ${idCommande}`;
}

const ECHECS = new Set(["failure", "cancelled", "startup_failure", "timed_out"]);

/**
 * Un passage ne compte comme doublon que si un passage de numéro INFÉRIEUR porte le même nom et
 * n'a pas échoué avant d'appliquer la commande. La preuve finale reste la ligne `CommandQueue`.
 */
export function estDoublon(lignes: LignePassage[], propreId: number, nom: string): boolean {
  return lignes.some(
    (l) =>
      l.databaseId < propreId &&
      l.displayTitle === nom &&
      !(l.conclusion !== null && l.conclusion !== undefined && ECHECS.has(l.conclusion)),
  );
}

/**
 * Un passage attend pour CE livre : autre numéro que le nôtre, même livre, et un NOM différent
 * de celui de la commande en cours (un doublon de la demande en cours n'est pas « une autre demande »).
 */
export function passageEnAttenteParmi(
  lignes: LignePassage[],
  options: { livre: string; propreId: number; nom: string },
): boolean {
  return lignes.some(
    (l) =>
      l.databaseId !== options.propreId &&
      l.displayTitle !== options.nom &&
      l.displayTitle.startsWith(`livre ${options.livre} · `),
  );
}
