/**
 * LES RAPPELS PROGRAMMÉS (docs/15 §3).
 *
 * « Réglage par livre : "me proposer un re-test/refresh tous les N mois" → à l'échéance, le
 * livre affiche le badge "mise à jour disponible" en bibliothèque avec le bouton du run
 * adapté (jamais de lancement automatique — c'est vous qui déclenchez, quota oblige). »
 *
 * Deux mots de cette phrase gouvernent tout ce fichier :
 *
 * - **« proposer »**. Rien ici ne pose de commande. Ce module calcule une ÉCHÉANCE et
 *   propose un type de run ; le déclenchement reste un clic humain. Un rappel qui lancerait
 *   un run consommerait une fenêtre de quota Claude Max que personne n'a demandée, un matin,
 *   pendant que l'utilisateur écrit un autre livre.
 * - **« adapté »**. Le type proposé n'est pas toujours le même : docs/15 §1 réserve
 *   `retest-artifacts` aux livres de prompts/skills (péremption des artefacts) et
 *   `refresh-facts` aux livres à chiffres et actualité.
 *
 * Module PUR, sans `server-only` : l'arithmétique des mois est exactement le genre de
 * calcul qui a l'air trivial et se trompe au 31 janvier. Il est donc testé (D-032 §3).
 */

import type { KindMiseAJour } from "./mises-a-jour";

/** Les rythmes proposés à l'écran. Un choix court, parce qu'un choix long ne se fait pas. */
export const RYTHMES_DE_RAPPEL: readonly { mois: number; libelle: string }[] = [
  { mois: 3, libelle: "tous les 3 mois" },
  { mois: 6, libelle: "tous les 6 mois" },
  { mois: 12, libelle: "tous les ans" },
  { mois: 24, libelle: "tous les deux ans" },
];

/** Bornes du réglage : un rappel mensuel harcèle, un rappel décennal n'existe pas. */
export const RAPPEL_MOIS_MIN = 1;
export const RAPPEL_MOIS_MAX = 60;

export interface EtatRappel {
  /** Le rythme réglé, en mois ; `null` quand aucun rappel n'est programmé. */
  mois: number | null;
  /** La date à laquelle la proposition apparaît ; `null` si rien n'est calculable. */
  du: Date | null;
  /** L'échéance est-elle atteinte ? C'est ce booléen qui allume le badge. */
  echu: boolean;
  /** Le run à proposer au clic (docs/15 §3, « le bouton du run adapté »). */
  kindPropose: KindMiseAJour | null;
  /**
   * Pourquoi il n'y a pas d'échéance, quand il n'y en a pas. Un écran qui affiche « aucune
   * échéance » sans dire pourquoi laisse croire à un réglage cassé.
   */
  raison: "aucun-rappel" | "jamais-produit" | null;
}

export interface EntreeRappel {
  /** `Book.updateReminderMonths` — `null` = l'utilisateur n'a rien programmé. */
  mois: number | null;
  /**
   * Date du dernier run TERMINÉ du livre : c'est l'instant où le contenu a été rafraîchi
   * pour la dernière fois, donc le point de départ honnête du compte à rebours. Prendre la
   * création du livre ferait sonner le rappel pour un livre encore en génération ; prendre
   * la dernière modification de la ligne ferait repousser l'échéance à chaque saisie
   * d'ASIN — une échéance qu'un clic sans rapport fait reculer ne sonne jamais.
   */
  depuis: Date | null;
  /** Le livre porte-t-il des artefacts testables (prompts, skills, automatisations) ? */
  aDesArtefacts: boolean;
  maintenant?: Date;
}

/**
 * Ajoute N mois à une date, en RABATTANT sur le dernier jour du mois d'arrivée.
 *
 * Sans ce rabattement, `setMonth(+1)` sur un 31 janvier rend le 3 mars : l'échéance d'un
 * rappel posé en fin de mois dérive de deux ou trois jours à chaque tour, et un rappel
 * « tous les mois » finit par sonner tous les 33 jours. Le calcul est en UTC pour que le
 * passage à l'heure d'été ne déplace pas une date d'un jour.
 */
export function ajouterMois(depuis: Date, mois: number): Date {
  const jour = depuis.getUTCDate();
  const cible = new Date(depuis.getTime());
  // Le 1er d'abord : sans cela, `setUTCMonth` sur un 31 déborde AVANT qu'on ait pu rabattre.
  cible.setUTCDate(1);
  cible.setUTCMonth(cible.getUTCMonth() + mois);
  const dernierJourDuMois = new Date(
    Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth() + 1, 0),
  ).getUTCDate();
  cible.setUTCDate(Math.min(jour, dernierJourDuMois));
  return cible;
}

/** L'état du rappel d'un livre : quand, quoi, et s'il est temps. */
export function etatDuRappel(entree: EntreeRappel): EtatRappel {
  const maintenant = entree.maintenant ?? new Date();
  const kindPropose = runAdapte(entree.aDesArtefacts);

  if (entree.mois === null || !Number.isInteger(entree.mois) || entree.mois < RAPPEL_MOIS_MIN) {
    return { mois: null, du: null, echu: false, kindPropose: null, raison: "aucun-rappel" };
  }
  if (entree.depuis === null) {
    // Aucun run terminé : le livre n'a jamais rien produit qu'on puisse rafraîchir.
    // Proposer une mise à jour d'un livre non fabriqué enverrait l'utilisateur payer un run
    // partiel sur du vide.
    return {
      mois: entree.mois,
      du: null,
      echu: false,
      kindPropose,
      raison: "jamais-produit",
    };
  }

  const du = ajouterMois(entree.depuis, entree.mois);
  return {
    mois: entree.mois,
    du,
    // `>=` et non `>` : à la seconde de l'échéance, elle est atteinte.
    echu: maintenant.getTime() >= du.getTime(),
    kindPropose,
    raison: null,
  };
}

/**
 * Le run ADAPTÉ (docs/15 §3). La règle vient des cas d'usage de docs/15 §1 : le banc
 * d'essai est pour les livres de prompts/skills, dont les artefacts se périment (annexe 99
 * L.4) ; partout ailleurs, ce qui vieillit ce sont les chiffres et l'actualité.
 */
export function runAdapte(aDesArtefacts: boolean): KindMiseAJour {
  return aDesArtefacts ? "retest-artifacts" : "refresh-facts";
}

export type AnalyseRythme = { ok: true; mois: number | null } | { ok: false; erreur: string };

/**
 * Lit le rythme envoyé par le formulaire. La chaîne vide vaut « aucun rappel » : c'est
 * l'option qui désarme le badge, et elle doit être atteignable — un réglage qu'on ne peut
 * pas retirer est un réglage qu'on n'ose pas poser.
 */
export function analyserRythme(valeur: string): AnalyseRythme {
  const propre = valeur.trim();
  if (propre === "" || propre === "aucun") return { ok: true, mois: null };
  const mois = Number(propre);
  if (!Number.isInteger(mois)) {
    return { ok: false, erreur: "Le rythme du rappel doit être un nombre de mois entier." };
  }
  if (mois < RAPPEL_MOIS_MIN || mois > RAPPEL_MOIS_MAX) {
    return {
      ok: false,
      erreur: `Le rappel se règle entre ${RAPPEL_MOIS_MIN} et ${RAPPEL_MOIS_MAX} mois.`,
    };
  }
  return { ok: true, mois };
}

/** La phrase française d'un état de rappel — une seule fois, pour deux écrans. */
export function phraseDuRappel(etat: EtatRappel): string {
  if (etat.raison === "aucun-rappel") {
    return "Aucun rappel programmé : ce livre ne vous proposera jamais de mise à jour de lui-même.";
  }
  if (etat.raison === "jamais-produit") {
    return `Rappel réglé tous les ${etat.mois} mois. Le compte à rebours démarrera au premier run terminé — il n'y a rien à rafraîchir avant.`;
  }
  if (etat.du === null) return "";
  const date = etat.du.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return etat.echu
    ? `Mise à jour proposée depuis le ${date}. Rien n'a été lancé : c'est vous qui déclenchez.`
    : `Prochaine proposition le ${date}.`;
}
