/**
 * Les trois accords : construction de la réponse (règles 5 à 9 du cadre commun).
 * Pure : la commande porte l'empreinte DE L'ÉCRAN, jamais une empreinte relue ailleurs.
 */
// Import relatif volontaire : `@bookforge/shared` (index) tire des modules Node (`node:fs`) que le
// navigateur ne peut pas charger, et ce module sert aussi dans un composant client. Le sous-dossier
// `console/` ne dépend que de zod. Voir DECISIONS.md (3.8e).
import {
  commandeSchema,
  type Commande,
} from "../../../../../packages/shared/src/console/commandes";
import type { EtatLivre } from "../../../../../packages/shared/src/console/etat";

export interface DecisionDefaut {
  action: "corriger" | "retirer" | "accepter";
  raison?: string;
}

/** Défauts qui attendent encore une décision de Will. */
export function defautsAEtudier(e: EtatLivre): EtatLivre["defauts"] {
  return e.defauts.filter((d) => d.decision === "en_attente");
}

function decisionComplete(d: DecisionDefaut | undefined): boolean {
  if (d === undefined) return false;
  return d.action !== "accepter" || (d.raison ?? "").trim().length > 0;
}

/**
 * « Oui, continue » : pour le livre fini, chaque défaut en attente est corrigé, retiré ou
 * accepté avec une raison. Pour les deux autres accords, rien d'autre à décider.
 */
export function peutContinuer(e: EtatLivre, decisions: Record<string, DecisionDefaut>): boolean {
  if (e.accordAttendu?.accord !== "livre_fini") return true;
  return defautsAEtudier(e).every((d) => decisionComplete(decisions[d.id]));
}

export type ResultatConstruction = { ok: true; commande: Commande } | { ok: false; raison: string };

export function construireAccord(o: {
  etat: EtatLivre;
  id: string;
  decision: "continuer" | "a_revoir";
  remarque?: string;
  partie?: string;
  decisions?: Record<string, DecisionDefaut>;
}): ResultatConstruction {
  const a = o.etat.accordAttendu;
  if (a === null) return { ok: false, raison: "Ce livre n'attend aucun accord." };
  const remarque = (o.remarque ?? "").trim();
  if (o.decision === "a_revoir" && remarque.length === 0) {
    return { ok: false, raison: "Écris une remarque : dis ce qu'il faut revoir." };
  }
  let empreinte = a.empreinte;
  if (o.partie !== undefined) {
    const p = a.parties.find((x) => x.cle === o.partie);
    if (p === undefined) return { ok: false, raison: "Cette partie n'existe pas." };
    empreinte = p.empreinte;
  }
  let defauts: { id: string; action: DecisionDefaut["action"]; raison?: string }[] | undefined;
  if (o.decision === "continuer" && a.accord === "livre_fini") {
    const decisions = o.decisions ?? {};
    if (!peutContinuer(o.etat, decisions)) {
      return {
        ok: false,
        raison: "Décide de chaque défaut : corriger, retirer, ou accepter avec une raison.",
      };
    }
    defauts = defautsAEtudier(o.etat).map((d) => {
      const x = decisions[d.id]!;
      const raison = (x.raison ?? "").trim();
      return { id: d.id, action: x.action, ...(raison.length > 0 ? { raison } : {}) };
    });
  }
  const brute = {
    version: 1,
    id: o.id,
    livre: o.etat.id,
    type: "accord",
    accord: a.accord,
    ...(o.partie === undefined ? {} : { partie: o.partie }),
    decision: o.decision,
    ...(remarque.length > 0 ? { remarque } : {}),
    ...(defauts === undefined ? {} : { defauts }),
    empreinte,
  };
  const r = commandeSchema.safeParse(brute);
  return r.success
    ? { ok: true, commande: r.data }
    : { ok: false, raison: "La réponse n'est pas valide : relis ce que tu as écrit." };
}
