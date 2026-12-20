/** `resumeAvantLancement` : ce que le journal GitHub montre avant la dépense (sans les histoires). */
import {
  ACCORDS,
  MESSAGE_PLAFOND_MAX,
  PLAFOND_TOTAL_MAX_CENTIMES,
  type NomAccord,
} from "@bookforge/shared";
import { MESSAGE_BIOGRAPHIE_MANQUE, normaliser, sha256 } from "./commun";
import { briefDepuisLancer, lireLancer } from "./lancer";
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

/** Le texte du `GITHUB_STEP_SUMMARY` : ni histoires, ni biographie, ni sujet. */
export function texteResume(r: ResumeLancement): string {
  return [
    "## Lancement du livre",
    "",
    `- Titre : ${r.titre}`,
    `- Longueur visée : ${r.longueurVisee} mots`,
    `- Paiement : ${r.paiement === "api" ? "crédits API" : "forfait"}`,
    `- Plafond : ${r.plafondUsd} $`,
    `- Histoires : ${r.nombreHistoires}`,
    `- Points de validation : ${r.pointsValidation.join(", ")}`,
    `- Empreinte de la demande : ${r.empreinteDemande}`,
    ...r.avis.map((a) => `- Avis : ${a}`),
    "",
  ].join("\n");
}

/**
 * Le contrôle de `preparer`, AVANT toute tâche qui a un secret (point C de 3-8B, D-203 §3 point 10) :
 * relit `lancer`, refuse un plafond à 0 ou trop haut, une biographie absente, et rend le résumé. Une
 * commande `lancer` valide vaut confirmation (arbitrage 4). Les autres commandes n'ont rien à contrôler.
 */
export function controlerLancement(
  texteCommande: string,
): { ok: true; resume: string | null } | { ok: false; raison: string } {
  let brut: unknown;
  try {
    brut = JSON.parse(texteCommande);
  } catch {
    return { ok: false, raison: "La demande est illisible." };
  }
  if ((brut as { type?: unknown } | null)?.type !== "lancer") return { ok: true, resume: null };
  const lue = lireLancer(brut);
  if (!lue.ok) return { ok: false, raison: lue.erreurs.join(" ") };
  const c = lue.commande;
  if (c.plafondCentimes <= 0) {
    return {
      ok: false,
      raison: "Le plafond de dépense ne peut pas être de 0 $ : choisis un montant.",
    };
  }
  if (c.plafondCentimes > PLAFOND_TOTAL_MAX_CENTIMES) {
    return { ok: false, raison: MESSAGE_PLAFOND_MAX };
  }
  if (c.biographie === undefined) return { ok: false, raison: MESSAGE_BIOGRAPHIE_MANQUE };
  const r = briefDepuisLancer(c, { biographie: c.biographie });
  if (!r.ok) return { ok: false, raison: r.erreurs.join(" ") };
  return { ok: true, resume: texteResume(resumeAvantLancement(c, r)) };
}
