/**
 * Première tâche du workflow, SANS AUCUN SECRET (arbitrage 3) : elle lit les deux seules
 * entrées (`commande`, `passage`), les valide, et n'écrit dans `GITHUB_OUTPUT` que des valeurs
 * d'une liste fermée ou conformes à une expression stricte. Rien du JSON n'est recopié.
 */
import {
  MAX_ENVOI_GITHUB,
  MAX_LANCER_JSON,
  MESSAGE_ENVOI_TROP_LONG,
  MESSAGE_PLAFOND_MAX,
  PLAFOND_TOTAL_MAX_CENTIMES,
  lireCommande,
  tailleEnvoiGithub,
} from "@bookforge/shared";
import { PASSAGES_MAX } from "./echeances";

export const LIVRE_RE = /^[a-z0-9-]{1,40}$/;
export const COMMIT_RE = /^[0-9a-f]{40}$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/;
const TYPE_RE = /^[a-z_]{1,40}$/;
export const PAIEMENTS = ["api", "forfait", "simule"] as const;
export type Paiement = (typeof PAIEMENTS)[number];

export type ResultatEntrees =
  | {
      ok: true;
      livre: string;
      type: string;
      idCommande: string;
      passage: number;
      paiement: Paiement | null;
    }
  | { ok: false; raison: string };

const refus = (raison: string): ResultatEntrees => ({ ok: false, raison });

export function lireEntrees(entrees: { commande: string; passage: string }): ResultatEntrees {
  if (entrees.commande.length === 0 || entrees.commande.length > MAX_LANCER_JSON + 5_000) {
    return refus("La demande est vide ou trop longue.");
  }
  // La règle unique de l'envoi (D-203 §6) : GitHub refuse au-delà de 65 535 caractères d'entrées.
  if (tailleEnvoiGithub(entrees.commande) > MAX_ENVOI_GITHUB) return refus(MESSAGE_ENVOI_TROP_LONG);
  const passageTexte = entrees.passage.trim();
  let passage = 1;
  if (passageTexte !== "") {
    if (!/^[0-9]{1,2}$/.test(passageTexte)) return refus("Numéro de passage illisible.");
    passage = Number(passageTexte);
    if (passage < 1 || passage > PASSAGES_MAX) return refus("Numéro de passage hors limites.");
  }
  let brut: unknown;
  try {
    brut = JSON.parse(entrees.commande);
  } catch {
    return refus("La demande est illisible.");
  }
  const c = lireCommande(brut);
  if (c === null) return refus("La demande est invalide.");
  if (!("livre" in c)) return refus("Cette demande ne concerne aucun livre.");
  if (!LIVRE_RE.test(c.livre)) return refus("Identifiant de livre refusé.");
  if (!ID_RE.test(c.id)) return refus("Identifiant de demande refusé.");
  if (!TYPE_RE.test(c.type)) return refus("Type de demande refusé.");
  // Contrôle sans secret (point C de 3-8B) : jamais de dépense à 0 ni au-dessus du maximum.
  if (c.type === "lancer") {
    if (c.plafondCentimes <= 0) return refus("Le plafond de dépense ne peut pas être de 0 $.");
    if (c.plafondCentimes > PLAFOND_TOTAL_MAX_CENTIMES) return refus(MESSAGE_PLAFOND_MAX);
  }
  let paiement: Paiement | null = null;
  if (c.type === "lancer") paiement = c.paiement === "credits_api" ? "api" : "forfait";
  return { ok: true, livre: c.livre, type: c.type, idCommande: c.id, passage, paiement };
}

/**
 * `passage` est réservé au relais : au-delà du premier, seul le jeton du workflow
 * (`github-actions[bot]`) peut le poser, et jamais lors d'une relance manuelle (`run_attempt` > 1).
 */
export function passageAutorise(
  passage: number,
  acteur: string,
  tentative: string,
): { ok: true } | { ok: false; raison: string } {
  if (passage <= 1) return { ok: true };
  if (acteur !== "github-actions[bot]" || tentative !== "1") {
    return { ok: false, raison: "Le numéro de passage est réservé au relais." };
  }
  return { ok: true };
}

/** Le `paiement` d'une demande ne peut pas différer de celui du bref enregistré du livre. */
export function verifierPaiement(
  demande: Paiement | null,
  enregistre: Paiement | null,
): { ok: true; paiement: Paiement } | { ok: false; raison: string } {
  const choisi = enregistre ?? demande;
  if (choisi === null) return { ok: false, raison: "Le mode de paiement du livre est inconnu." };
  if (demande !== null && enregistre !== null && demande !== enregistre) {
    return { ok: false, raison: "Le mode de paiement demandé n'est pas celui du livre." };
  }
  return { ok: true, paiement: choisi };
}

/** Le livre garde son `commit` de départ d'un passage à l'autre (empreintes des gabarits). */
export function choisirCommit(options: {
  passage: number;
  commitCourant: string;
  commitEnregistre: string | null;
}): { ok: true; commit: string } | { ok: false; raison: string } {
  if (options.commitEnregistre !== null) {
    return COMMIT_RE.test(options.commitEnregistre)
      ? { ok: true, commit: options.commitEnregistre }
      : { ok: false, raison: "Le commit enregistré du livre est illisible." };
  }
  if (options.passage > 1) {
    return { ok: false, raison: "Le commit de départ du livre est introuvable." };
  }
  return COMMIT_RE.test(options.commitCourant)
    ? { ok: true, commit: options.commitCourant }
    : { ok: false, raison: "Le commit courant est illisible." };
}

/** Lignes `cle=valeur` pour `GITHUB_OUTPUT`. Chaque valeur est contrôlée une dernière fois. */
export function sortiesSures(e: Extract<ResultatEntrees, { ok: true }>): string {
  const valeurs: [string, string | null][] = [
    ["livre", e.livre],
    ["type", e.type],
    ["commande", e.idCommande],
    ["passage", String(e.passage)],
    ["paiement", e.paiement],
  ];
  const lignes: string[] = [];
  for (const [cle, valeur] of valeurs) {
    if (valeur === null) continue;
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(valeur)) throw new Error("valeur de sortie refusée");
    lignes.push(`${cle}=${valeur}`);
  }
  return `${lignes.join("\n")}\n`;
}
