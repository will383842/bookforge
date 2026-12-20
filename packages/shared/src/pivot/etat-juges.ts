/**
 * L'état de chaque juge BLOQUANT d'un chapitre en « clarte-1 » (PR 64, deuxième passage).
 *
 * UNE fonction pure, partagée par le tribunal (worker), la page qualité du Studio et
 * `scripts/arbitrer-chapitre.ts` : sans cela, trois lectures différentes d'un même refus
 * produisaient un arbitrage demandé sans bouton pour le trancher. Aucune dépendance : le
 * module s'importe aussi bien côté serveur que côté navigateur (import relatif, jamais la
 * racine côté navigateur).
 *
 * Règle fermée, par juge bloquant :
 * - `accepte` : son dernier verdict sur l'empreinte du texte COURANT a passé ou porte l'accord
 *   de Will ; ou, sans verdict sur ce texte, son dernier verdict (toutes empreintes) a passé ;
 * - `refuse` : son dernier verdict (sur ce texte, sinon toutes empreintes) est un refus sans
 *   accord qui vaille pour le texte courant. Un accord donné sur un AUTRE texte ne vaut rien ;
 * - `jamais_entendu` : aucun verdict.
 */
export interface VerdictDeJuge {
  judgeKey: string;
  loop: number;
  passed: boolean;
  humanOverride: boolean;
  /** `null` : verdict d'avant les empreintes, il ne vaut pour aucun texte. */
  textHash?: string | null;
  /** Identifiant et date : le départage final (PR 64, 3e passage, D3). */
  id?: string;
  createdAt?: Date | string | number | null;
}

export type EtatJuge = "accepte" | "refuse" | "jamais_entendu";

function horodatage(valeur: Date | string | number | null | undefined): number {
  if (valeur === undefined || valeur === null) return 0;
  const t = new Date(valeur).getTime();
  return Number.isNaN(t) ? 0 : t;
}

/**
 * LE départage (PR 64, 3e passage, D3) : `a` décide-t-il avant `b` ? Boucle décroissante, puis
 * `createdAt` décroissant, puis `id` décroissant. Utilisé par le tribunal, l'écran, le script
 * d'arbitrage et `arbitrateVerdicts` : l'ordre des lignes ne change JAMAIS le verdict décisif.
 */
export function decideAvant(a: VerdictDeJuge, b: VerdictDeJuge): boolean {
  if (a.loop !== b.loop) return a.loop > b.loop;
  const ta = horodatage(a.createdAt);
  const tb = horodatage(b.createdAt);
  if (ta !== tb) return ta > tb;
  return (a.id ?? "") > (b.id ?? "");
}

/** Le verdict décisif d'une liste (même juge) : le premier au sens de `decideAvant`. */
function dernier<T extends VerdictDeJuge>(liste: readonly T[]): T | undefined {
  let retenu: T | undefined;
  for (const verdict of liste) {
    if (retenu === undefined || decideAvant(verdict, retenu)) retenu = verdict;
  }
  return retenu;
}

/**
 * Le verdict qui décide de l'état d'un juge : l'empreinte du texte courant d'abord, puis le
 * départage de `decideAvant`. `surCeTexte` dit s'il porte sur le texte courant.
 */
export function verdictDecisifDuJuge<T extends VerdictDeJuge>(
  verdicts: readonly T[],
  empreinte: string,
  judgeKey: string,
): { verdict: T; surCeTexte: boolean } | undefined {
  const siens = verdicts.filter((verdict) => verdict.judgeKey === judgeKey);
  const surCeTexte = dernier(siens.filter((verdict) => verdict.textHash === empreinte));
  if (surCeTexte !== undefined) return { verdict: surCeTexte, surCeTexte: true };
  const autre = dernier(siens);
  return autre === undefined ? undefined : { verdict: autre, surCeTexte: false };
}
function etatDe<T extends VerdictDeJuge>(
  verdicts: readonly T[],
  empreinte: string,
  judgeKey: string,
): EtatJuge {
  const decisif = verdictDecisifDuJuge(verdicts, empreinte, judgeKey);
  if (decisif === undefined) return "jamais_entendu";
  const { verdict, surCeTexte } = decisif;
  // L'accord ne vaut que pour le texte sur lequel il a été donné.
  const accord = surCeTexte && verdict.humanOverride;
  return verdict.passed || accord ? "accepte" : "refuse";
}

export function etatsDesJuges(
  verdicts: readonly VerdictDeJuge[],
  empreinte: string,
  jugesBloquants: readonly string[],
): Record<string, EtatJuge> {
  const etats: Record<string, EtatJuge> = {};
  for (const cle of jugesBloquants) etats[cle] = etatDe(verdicts, empreinte, cle);
  return etats;
}

/**
 * Les verdicts qu'un humain peut accepter : le dernier verdict de chaque juge bloquant dont
 * l'état est `refuse`. C'est la liste de l'écran, du script ET de la demande d'arbitrage.
 */
export function verdictsArbitrables<T extends VerdictDeJuge>(
  verdicts: readonly T[],
  empreinte: string,
  jugesBloquants: readonly string[],
): T[] {
  const retenus: T[] = [];
  for (const cle of jugesBloquants) {
    if (etatDe(verdicts, empreinte, cle) !== "refuse") continue;
    const decisif = verdictDecisifDuJuge(verdicts, empreinte, cle);
    if (decisif !== undefined) retenus.push(decisif.verdict);
  }
  return retenus;
}

export type SuiteApresAccord =
  { kind: "continuer" } | { kind: "converge" } | { kind: "arbitrer"; juges: string[] };

/**
 * Que fait la reprise quand un accord existe ?
 *
 * L'accord ne conclut JAMAIS tant que la dernière boucle permise n'est pas épuisée ET complète
 * (tous les juges bloquants entendus dans la dernière boucle) : le flux normal reprend, et
 * seuls les juges manquants sont appelés. Boucles épuisées et complètes, et tous les juges bloquants
 * entendus SUR CE TEXTE : tous `accepte` avec
 * au moins un accord de Will valable pour ce texte → convergence ; sinon l'arbitrage est
 * redemandé pour les seuls juges `refuse`, sans aucun appel payé.
 */
export function suiteApresAccord(
  verdicts: readonly VerdictDeJuge[],
  empreinte: string,
  jugesBloquants: readonly string[],
  boucleMax: number,
): SuiteApresAccord {
  const derniereBoucle = verdicts.reduce((max, verdict) => Math.max(max, verdict.loop), 0);
  if (derniereBoucle < boucleMax) return { kind: "continuer" };
  const entendusALaFin = new Set(
    verdicts
      .filter((verdict) => verdict.loop === derniereBoucle)
      .map((verdict) => verdict.judgeKey),
  );
  if (!jugesBloquants.every((cle) => entendusALaFin.has(cle))) return { kind: "continuer" };

  // 3e passage, D1 : un texte n'est jugé que par des verdicts portant SON empreinte. Un juge
  // bloquant sans verdict pour ce texte → relecture (flux normal), jamais un arbitrage ni une
  // convergence sur le verdict d'un ancien texte.
  const entendusSurCeTexte = new Set(
    verdicts.filter((verdict) => verdict.textHash === empreinte).map((verdict) => verdict.judgeKey),
  );
  if (!jugesBloquants.every((cle) => entendusSurCeTexte.has(cle))) return { kind: "continuer" };

  const etats = etatsDesJuges(verdicts, empreinte, jugesBloquants);
  const refus = jugesBloquants.filter((cle) => etats[cle] === "refuse");
  if (refus.length > 0) return { kind: "arbitrer", juges: refus };
  // « Aucun refus » n'est jamais « accepté » : il faut la trace d'un accord de Will, sur un
  // juge bloquant, pour CE texte.
  const accorde = verdicts.some(
    (verdict) =>
      jugesBloquants.includes(verdict.judgeKey) &&
      verdict.humanOverride &&
      verdict.textHash === empreinte,
  );
  return accorde ? { kind: "converge" } : { kind: "continuer" };
}
