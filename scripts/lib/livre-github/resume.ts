/** `resumeAvantLancement` : ce que le journal GitHub montre avant la dépense (sans les histoires). */
import { ACCORDS, type NomAccord } from "@bookforge/shared";
import { normaliser, sha256 } from "./commun";
import { lireLancer } from "./lancer";
import type { ResultatLancer } from "./lancer";

export interface ResumeLancement {
  titre: string;
  longueurVisee: number;
  paiement: "api" | "forfait";
  plafondUsd: string;
  nombreHistoires: number;
  pointsValidation: readonly NomAccord[];
  /** 12 premiers caractères du SHA-256 de la demande normalisée. */
  empreinteDemande: string;
  avis: string[];
}

/** Empreinte de la demande : indépendante de l'identifiant, de l'ordre des clés et de la forme Unicode. */
export function empreinteDemande(commande: unknown): string {
  const lue = lireLancer(commande);
  if (!lue.ok) throw new Error(lue.erreurs[0]);
  const { id: _id, ...demande } = lue.commande;
  return sha256(JSON.stringify(normaliser(demande))).slice(0, 12);
}

export function resumeAvantLancement(
  commande: unknown,
  resultat: Extract<ResultatLancer, { ok: true }>,
): ResumeLancement {
  return {
    titre: resultat.options.titre,
    longueurVisee: resultat.options.longueurVisee,
    paiement: resultat.options.paiement,
    plafondUsd: resultat.options.plafondUsd,
    nombreHistoires: resultat.brief.histoires.length,
    pointsValidation: ACCORDS,
    empreinteDemande: empreinteDemande(commande),
    avis: resultat.avis,
  };
}
