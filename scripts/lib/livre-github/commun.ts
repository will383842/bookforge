/**
 * Aides communes de la couche « livre sur GitHub » (tâche 3.3-a). Fonctions pures :
 * ni base, ni réseau, ni horloge, ni accès au disque.
 */
import { createHash } from "node:crypto";

/** Phrase que la console affiche pour une demande qui répond à un texte que le livre a quitté. */
export const MESSAGE_TEXTE_CHANGE = "Ce texte a changé depuis ta lecture. Recharge la page.";

/** Une commande `lancer` sans la biographie de la fiche d'auteur est refusée (D-203 §3 point 2). */
export const MESSAGE_BIOGRAPHIE_MANQUE =
  "La biographie de l'auteur manque : ouvre sa fiche, relis-la, puis relance.";

/** Plafond par défaut d'un livre : 60 $. */
export const PLAFOND_DEFAUT_CENTIMES = 6000;

/** Centimes entiers vers un montant décimal à deux chiffres (Decimal(12,2)), sans flottant. */
export function centimesVersUsd(centimes: number): string {
  if (!Number.isSafeInteger(centimes) || centimes < 0) {
    throw new RangeError("centimes : entier positif ou nul attendu");
  }
  const entier = Math.floor(centimes / 100);
  const reste = centimes % 100;
  return `${entier}.${String(reste).padStart(2, "0")}`;
}

/** Même contenu, même forme : NFC, clés triées, `undefined` retiré. */
export function normaliser(valeur: unknown): unknown {
  if (typeof valeur === "string") return valeur.normalize("NFC");
  if (Array.isArray(valeur)) return valeur.map(normaliser);
  if (valeur !== null && typeof valeur === "object") {
    const sortie: Record<string, unknown> = {};
    for (const cle of Object.keys(valeur).sort()) {
      const v = (valeur as Record<string, unknown>)[cle];
      if (v !== undefined) sortie[cle.normalize("NFC")] = normaliser(v);
    }
    return sortie;
  }
  return valeur;
}

export function sha256(donnees: string | Uint8Array): string {
  return createHash("sha256").update(donnees).digest("hex");
}
