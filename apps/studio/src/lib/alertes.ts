/**
 * LES ALERTES DU SYSTÈME (docs/18 §3, docs/14 §2).
 *
 * « Alerte UI (bandeau + notification système) sur : run failed, arbitrage requis, disque
 * < 5 Go, sauvegarde en échec, session Claude expirée. »
 *
 * Aucune n'avait de surface. La barre système affichait le nombre de livres et le statut du
 * dernier run — ni quota, ni docker, ni disque, ni dernière sauvegarde, et aucun bouton qui
 * répare, alors que son propre commentaire citait l'exigence mot pour mot. Le déclencheur de
 * sauvegarde quotidienne livré au lot 10 n'avait donc aucun indicateur pour dire qu'il avait
 * fonctionné — la fonction la plus silencieuse du produit, sans témoin.
 *
 * CE MODULE EST PUR, et c'est ce qui rend la règle vérifiable. « Vert = invisible » n'a de
 * sens que si le rouge, lui, sort à coup sûr : une décision d'affichage enfouie dans un
 * composant serveur ne se teste pas, et c'est précisément la moitié qui compte.
 *
 * CE QU'IL NE COUVRE PAS, et pourquoi. La **session Claude** n'est pas sondée ici : la
 * vérifier demande d'exécuter le CLI `claude`, ce qu'un rendu d'écran n'a pas à faire. C'est
 * le travail de `bookforge doctor`, et le bandeau y renvoie. Inventer un état de session
 * depuis le Studio serait pire que ne rien dire.
 */

/** Seuil de docs/18 §3, en gigaoctets. */
export const DISQUE_ALERTE_GO = 5;

/**
 * Au-delà, la dernière sauvegarde est trop vieille. Deux jours et non un : la quotidienne
 * peut légitimement manquer une journée (machine éteinte, disque plein passager), et alerter
 * dès le lendemain apprendrait à ignorer le bandeau.
 */
export const SAUVEGARDE_ALERTE_HEURES = 48;

export interface MesuresSysteme {
  base: boolean;
  /** Espace libre de la racine de données. `undefined` = non mesurable. */
  disqueLibreGo: number | undefined;
  derniereSauvegarde: Date | null;
  runsEnEchec: number;
  /** Runs gelés en attente d'arbitrage humain (docs/08 §2.3). */
  arbitragesEnAttente: number;
  maintenant: Date;
}

export interface AlerteSysteme {
  cle: "base" | "sauvegarde" | "disque" | "run-echec" | "arbitrage";
  ton: "danger" | "alerte";
  /** La cause, en français simple (exigence UX 4). */
  cause: string;
  /** Le geste qui répare, en UNE commande copiable — ou un lien dans le Studio. */
  commande?: string;
  /**
   * Destination dans le Studio. Le type est la LISTE des routes possibles, pas `string` :
   * `typedRoutes` de Next refuse une chaîne libre, et il a raison — un lien d'alerte qui
   * pointerait vers une route supprimée mènerait à un 404 au pire moment, celui où
   * l'utilisateur cherche déjà ce qui ne va pas.
   */
  lien?: "/";
}

/**
 * Les alertes à afficher, de la plus grave à la moins grave.
 *
 * L'ordre compte : le bandeau se lit de haut en bas, souvent sur la première ligne
 * seulement. Une base injoignable passe donc avant un disque qui se remplit, qui passe avant
 * un run à réessayer.
 *
 * Une mesure ABSENTE ne produit jamais d'alerte. Inventer un avertissement sur un chiffre
 * qu'on n'a pas revient à crier au hasard, et au bout de deux fois l'utilisateur cesse de
 * lire le bandeau — y compris le jour où il dit vrai.
 */
export function alertesDuSysteme(mesures: MesuresSysteme): AlerteSysteme[] {
  const alertes: AlerteSysteme[] = [];

  if (!mesures.base) {
    alertes.push({
      cle: "base",
      ton: "danger",
      cause: "La base de données ne répond pas : rien ne peut être lu ni fabriqué.",
      commande: "bookforge up",
    });
  }

  // La sauvegarde AVANT le disque : perdre ses livres est irréversible, un disque qui se
  // remplit ne l'est pas.
  if (mesures.derniereSauvegarde === null) {
    alertes.push({
      cle: "sauvegarde",
      ton: "danger",
      cause:
        "Aucune sauvegarde n'existe. Vos livres sont un actif (docs/18 §2) : une panne de " +
        "disque les emporterait tous.",
      commande: "bookforge backup",
    });
  } else {
    const heures =
      (mesures.maintenant.getTime() - mesures.derniereSauvegarde.getTime()) / 3_600_000;
    if (heures > SAUVEGARDE_ALERTE_HEURES) {
      alertes.push({
        cle: "sauvegarde",
        ton: "alerte",
        cause: `La dernière sauvegarde date de ${Math.floor(heures / 24)} jour(s). La quotidienne automatique n'a pas tourné.`,
        commande: "bookforge backup",
      });
    }
  }

  if (mesures.disqueLibreGo !== undefined && mesures.disqueLibreGo < DISQUE_ALERTE_GO) {
    alertes.push({
      cle: "disque",
      ton: "danger",
      cause:
        `Il reste ${mesures.disqueLibreGo.toFixed(1)} Go sur le disque des données ` +
        `(seuil ${DISQUE_ALERTE_GO} Go). La sauvegarde quotidienne va refuser de tourner, et ` +
        `une fabrication en cours peut échouer à mi-chemin.`,
      commande: "bookforge doctor",
    });
  }

  if (mesures.arbitragesEnAttente > 0) {
    alertes.push({
      cle: "arbitrage",
      ton: "alerte",
      cause:
        `${mesures.arbitragesEnAttente} livre(s) attendent votre arbitrage : le Tribunal n'a ` +
        `pas convergé en trois boucles, et rien ne repartira sans vous (docs/08 §2.3).`,
      lien: "/",
    });
  }

  if (mesures.runsEnEchec > 0) {
    alertes.push({
      cle: "run-echec",
      ton: "alerte",
      cause: `${mesures.runsEnEchec} run(s) en échec. La branche concernée est arrêtée ; le reste a continué.`,
      lien: "/",
    });
  }

  return alertes;
}
