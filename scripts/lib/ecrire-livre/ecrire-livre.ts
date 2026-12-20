/**
 * LE PILOTE D'UN PASSAGE : écrire (ou reprendre) un livre dans un job GitHub (tâche 3.1, D-184).
 *
 * Tout ce qui touche la base ou GitHub passe par des PORTS injectés (`Moteur`, `relayer`,
 * `sonde`) : le déroulé se prouve sans base, sans réseau et sans appel payant. Le branchement
 * réel est dans `moteur-prisma.ts` et `scripts/ecrire-livre.ts`.
 *
 * Journaux : clés d'étapes, durées, montants. Jamais un titre, une remarque ni un texte.
 */
import { lireCommande, type Commande } from "@bookforge/shared";
import { LIVRE_RE } from "./entrees";
import { PASSAGES_MAX, type Echeances } from "./echeances";
import type { MotifLivre } from "./garde-livre";
import type { SondeAttente } from "./attente";
import { codeDeRaison, estPauseDeRelais, raisonAvecCode, type CleRaison } from "./raisons";

export type Issue =
  | "termine"
  | "attend_auteur"
  | "a_relancer"
  | "commande_en_attente"
  | "arrete"
  /** Demande refusée ou sans objet (« pas encore disponible », livre introuvable) : le job ÉCHOUE. */
  | "refusee"
  | "plafond"
  | "credits"
  | "fenetre_fermee"
  | "panne";

/** Au plus 30 secondes, après l'arrêt forcé, pour que le pilotage finisse avant la base. */
export const DELAI_FIN_PILOTAGE_MS = 30_000;

export const MESSAGE_DEJA_TRAITEE = "Cette demande a déjà été traitée.";
export const MESSAGE_SAUVEGARDE =
  "La sauvegarde du livre a échoué : je m'arrête sans relais pour ne pas dépenser ce qui ne serait pas gardé.";
export const MESSAGE_OUVERTURE = "La sauvegarde du livre n'est pas prête : aucun appel envoyé.";
export const MESSAGE_RELAIS =
  "Le relais n'a pas pu partir : le livre est en pause, relance « Reprendre » depuis la console.";
export const MESSAGE_PILOTAGE =
  "Le pilotage du livre a échoué : le livre est en pause, relance « Reprendre » depuis la console.";
export const MESSAGE_PANNE = "Le livre n'avance plus : je m'arrête pour ne pas dépenser pour rien.";
const MESSAGE_PASSAGES =
  "Le livre a déjà eu le maximum de passages : je m'arrête pour ne pas dépenser pour rien.";

export interface ResultatPilotage {
  status: "completed" | "failed" | "paused_quota" | undefined;
  interrupted: boolean;
  failed: { stepKey: string; message: string }[];
}

export interface Moteur {
  /** Applique la commande UNE fois (`CommandQueue.id` = identifiant de la commande). */
  appliquer(
    commande: Commande,
    passage: number,
  ): Promise<{ deja: boolean; message: string; runId: string | null; refusee?: boolean }>;
  /** `recoverRun(prisma, runId, { leaseMs: 0 })`, AVANT `driveRun`. */
  recuperer(runId: string): Promise<void>;
  piloter(
    runId: string,
    options: { stopBefore: (stepKey: string) => boolean },
  ): Promise<ResultatPilotage>;
  lireRun(runId: string): Promise<{ status: string; pausedReason: string | null }>;
  /** `updateMany` sur une pause de quota ou un arrêt d'argent : la vraie raison, avec son code. */
  poserRaison(runId: string, raison: string): Promise<void>;
  /**
   * `updateMany` conditionné à `status: "running"` : pose `paused_quota` + la raison. Appelé quand
   * la coupure vient de la sonde ou de la limite d'étape, AVANT le relais : le livre n'est jamais
   * laissé « running » sans passage vivant.
   */
  mettreEnPause(runId: string, raison: string): Promise<void>;
  /** Étapes terminées + verdicts enregistrés du run (croît avec le travail, jamais ailleurs). */
  compterProgres(runId: string): Promise<number>;
}

/**
 * La sauvegarde automatique d'un passage (3.2-b, D-194). Facultative : sans elle, le pilote se
 * comporte comme en 3.1 (les tests du déroulé n'ont pas besoin d'archive).
 */
export interface PortSauvegarde {
  /**
   * AVANT le premier appel : première sauvegarde (livre neuf) puis marque d'ouverture. Échec = aucun
   * appel. `etatNouveau` : la base a changé depuis la dernière archive (refus conservé dans la file) :
   * une archive fraîche d'abord, pour que ce refus ne soit pas rejoué après une coupure.
   */
  ouvrir(options?: { etatNouveau?: boolean }): Promise<void>;
  /** Lance la sauvegarde toutes les 20 minutes. */
  demarrer(): void;
  /** Arrête le minuteur et attend la sauvegarde en cours. */
  arreter(): Promise<void>;
  /** Deux échecs de suite : le passage s'arrête proprement. */
  abandonnee(): boolean;
  /**
   * Sauvegarde de fin (pause, relais, livre fini). `propre` : aucun appel en vol, l'ouverture du
   * passage est alors fermée. Rend faux si la sauvegarde a échoué (même après ses essais).
   */
  sauvegarderFin(options: { finale: boolean; propre: boolean }): Promise<boolean>;
}

export interface DepsEcrireLivre {
  moteur: Moteur;
  garde: { dernierMotif(): MotifLivre | null; reinitialiser?(): void };
  sonde: SondeAttente;
  maintenant: () => number;
  /** `gh workflow run livre.yml` avec `passage`. */
  relayer: (passage: number) => Promise<void>;
  /** Sauvegarde automatique (3.2-b). */
  sauvegarde?: PortSauvegarde;
  /** Se résout à l'arrêt forcé (5 h 35). */
  force: Promise<void>;
  /** Attente en millisecondes (défaut : `setTimeout`) ; injectable pour les tests. */
  attendre?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
}

export interface EntreePassage {
  livre: string;
  commande: string;
  echeance: Echeances;
  passage: number;
  /** Mode de paiement du livre : « forfait » dit « fenêtre fermée », pas « crédits épuisés ». */
  paiement?: "api" | "forfait";
}

export interface SortiePassage {
  issue: Issue;
  progres: boolean;
  message?: string;
}

/** « panne » et « refusee » font échouer le job ; toute autre issue est une fin normale (PR 48, point 5). */
export function codeDeSortie(issue: Issue): 0 | 1 {
  return issue === "panne" || issue === "refusee" ? 1 : 0;
}

const TEXTES: Record<CleRaison, string> = {
  plafond: "Plafond de dépense atteint : augmente le plafond pour reprendre.",
  plafond_absent: "Aucun plafond n'est défini pour ce livre : fixe un plafond pour reprendre.",
  echeance: "Passage terminé à l'échéance : le livre reprend seul au passage suivant.",
  echeance_sans_relais:
    "Le passage s'est arrêté sans relais : le livre ne reprendra pas seul. Clique sur « Reprendre » pour continuer.",
  sauvegarde_impossible:
    "La sauvegarde du livre a échoué : rien n'a été relancé. Clique sur « Reprendre » pour continuer depuis la dernière sauvegarde.",
  commande_en_attente: "Une demande attend : ce passage s'est arrêté pour la laisser passer.",
  reserve_impossible: "La réserve d'argent n'a pas pu être enregistrée : aucun appel envoyé.",
  modele_sans_prix: "Un modèle n'a pas de prix connu : aucun appel envoyé.",
  credits: "Crédits épuisés chez le fournisseur : recharge-les pour reprendre.",
  fenetre_fermee: "La fenêtre du forfait est fermée : relance « reprendre » quand elle se rouvre.",
};
const RAISONS = Object.fromEntries(
  (Object.keys(TEXTES) as CleRaison[]).map((k) => [k, raisonAvecCode(k, TEXTES[k])]),
) as Record<CleRaison, string>;

/** La raison d'une pause d'échéance dont le relais n'est finalement pas parti (étape « relayer »). */
export const RAISON_SANS_RELAIS = RAISONS.echeance_sans_relais;

export async function ecrireLivre(
  deps: DepsEcrireLivre,
  entree: EntreePassage,
): Promise<SortiePassage> {
  const log = deps.log ?? (() => {});
  // Le refus d'une demande qui n'a pas empêché l'écriture de continuer est dit dans le message.
  let refus = "";
  const fin = (issue: Issue, progres: boolean, message?: string): SortiePassage => {
    const texte = [refus, message].filter((t) => t !== undefined && t !== "").join(" ");
    return { issue, progres, ...(texte === "" ? {} : { message: texte }) };
  };

  // 1. Valider la commande.
  let brut: unknown;
  try {
    brut = JSON.parse(entree.commande);
  } catch {
    return fin("panne", false, "La demande est illisible.");
  }
  const commande = lireCommande(brut);
  if (commande === null) return fin("panne", false, "La demande est invalide.");
  if (!("livre" in commande) || !LIVRE_RE.test(entree.livre) || commande.livre !== entree.livre) {
    return fin("panne", false, "Cette demande ne concerne pas ce livre.");
  }

  // 2. L'appliquer une seule fois.
  const appliquee = await deps.moteur.appliquer(commande, entree.passage);
  // Livre ou run introuvable, ou demande refusée : le job échoue (jamais vert sans rien avoir fait).
  // Seule une demande déjà traitée reste verte.
  if (appliquee.runId === null) {
    return appliquee.deja
      ? fin("arrete", false, appliquee.message)
      : fin("refusee", false, appliquee.message);
  }
  const runId = appliquee.runId;

  // Une demande en double, refusée ou sans effet ne fige JAMAIS le livre : si le run attend à cause
  // de l'échéance ou d'une demande, ce passage continue l'écriture (le relais de 3.1). Un run en
  // pause utilisateur, ou en pause pour une autre raison, n'est pas touché. Aux passages suivants
  // du relais, la commande est déjà appliquée par construction : on continue.
  const sansEffet = appliquee.refusee === true || (appliquee.deja && entree.passage === 1);
  if (sansEffet) {
    const etat = await deps.moteur.lireRun(runId);
    // Un run « running » au début d'un passage est orphelin (un seul passage par livre) : il se
    // continue, comme une pause de relais.
    const orphelin = etat.status === "running";
    if (!orphelin && !(etat.status === "paused_quota" && estPauseDeRelais(etat.pausedReason))) {
      log(appliquee.deja ? "commande déjà traitée" : "commande sans effet");
      return appliquee.deja
        ? fin("arrete", false, MESSAGE_DEJA_TRAITEE)
        : fin("refusee", false, appliquee.message);
    }
    if (appliquee.refusee === true) refus = appliquee.message;
  }

  // « Arrêter » : la pause est posée dans la base, PUIS sauvegardée (le passage suivant la retrouve).
  const clore = async (
    issue: Issue,
    progres: boolean,
    message?: string,
    options: { finale?: boolean; propre?: boolean } = {},
  ): Promise<SortiePassage> => {
    const sauvee =
      deps.sauvegarde === undefined ||
      (await deps.sauvegarde.sauvegarderFin({
        finale: options.finale === true,
        propre: options.propre ?? true,
      }));
    return sauvee ? fin(issue, progres, message) : fin("panne", progres, MESSAGE_SAUVEGARDE);
  };

  if (commande.type === "arreter") {
    if (appliquee.refusee === true) return fin("refusee", false, appliquee.message);
    if (appliquee.deja) return fin("arrete", false, appliquee.message);
    return clore("arrete", false, appliquee.message);
  }

  // « Changer le plafond » ne relance RIEN (D-203 §4 point 8) : un livre en pause y reste. Continuent
  // seulement un run `running` (orphelin d'un passage mort) et une pause de RELAIS (échéance,
  // demande en attente), que le relais doit reprendre : sinon le livre resterait figé. Une pause
  // `[plafond]` (ou toute autre) reste une pause.
  if (commande.type === "changer_plafond" && appliquee.refusee !== true) {
    const apres = await deps.moteur.lireRun(runId);
    const continuer =
      apres.status === "running" ||
      (apres.status === "paused_quota" && estPauseDeRelais(apres.pausedReason));
    if (!continuer) return clore("arrete", false, appliquee.message);
  }

  // 3. Reprendre les étapes coupées (bail 0 : un seul passage existe par livre), puis piloter.
  await deps.moteur.recuperer(runId);
  const avant = await deps.moteur.compterProgres(runId);

  // 3 bis. La sauvegarde : ouverture AVANT le premier appel (échec = aucun appel), puis minuteur.
  if (deps.sauvegarde !== undefined) {
    try {
      await deps.sauvegarde.ouvrir(refus === "" ? undefined : { etatNouveau: true });
    } catch {
      return fin("panne", false, MESSAGE_OUVERTURE);
    }
    deps.sauvegarde.demarrer();
  }

  const arret: { cause: "etape" | "attente" | "sauvegarde" | null } = { cause: null };
  const stopBefore = (stepKey: string): boolean => {
    void stepKey;
    deps.garde.reinitialiser?.();
    if (deps.sauvegarde?.abandonnee() === true) {
      arret.cause = "sauvegarde";
      return true;
    }
    if (deps.sonde.signal()) {
      arret.cause = "attente";
      return true;
    }
    void deps.sonde.verifier();
    if (deps.maintenant() >= entree.echeance.etape) {
      arret.cause = "etape";
      return true;
    }
    return false;
  };

  const pilotage = deps.moteur.piloter(runId, { stopBefore });
  // Un rejet tardif (base fermée, étape coupée) ne doit JAMAIS rester non géré.
  let pilotageFini = false;
  const fin_pilotage = pilotage.then(
    () => {
      pilotageFini = true;
    },
    () => {
      pilotageFini = true;
    },
  );
  const course: ResultatPilotage | "force" | "rejet" = await Promise.race([
    pilotage,
    deps.force.then((): "force" => "force"),
  ]).catch((): "rejet" => "rejet");
  if (course === "force") {
    // `stopBefore` refuse désormais toute nouvelle étape : on laisse AU PLUS 30 secondes à
    // l'étape en cours pour finir avant que l'appelant ferme la base.
    const attendre = deps.attendre ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    await Promise.race([fin_pilotage, attendre(DELAI_FIN_PILOTAGE_MS)]);
  }
  await deps.sauvegarde?.arreter();
  if (course === "rejet") {
    // PR 63, point 4 : le pilotage a levé (base fermée, étape coupée). Pause propre, puis sauvegarde
    // de fin (un appel a pu rester en vol : l'ouverture reste ouverte), puis sortie en erreur.
    // Jamais le message de l'erreur : il peut citer un chemin ou un jeton.
    await deps.moteur
      .mettreEnPause(runId, RAISONS.echeance_sans_relais)
      .catch(() => log("pause impossible après l'échec du pilotage"));
    await deps.sauvegarde?.sauvegarderFin({ finale: false, propre: false });
    return fin("panne", false, MESSAGE_PILOTAGE);
  }
  const apres = await deps.moteur.compterProgres(runId);
  const progres = apres > avant;
  // Un appel encore en vol (arrêt forcé) : la sauvegarde de fin ne ferme pas l'ouverture.
  const propre = course !== "force" || pilotageFini;

  const terminerLivre = (): Promise<SortiePassage> =>
    clore("termine", progres, undefined, { finale: true, propre });

  /** Pause posée : sur un run « running » (mettre) ou déjà en attente de quota (poser). */
  const pauser = async (via: "mettre" | "poser", raison: string): Promise<void> => {
    if (via === "mettre") await deps.moteur.mettreEnPause(runId, raison);
    else await deps.moteur.poserRaison(runId, raison);
  };

  /**
   * Fin d'un passage qui devrait être relayé. L'ordre est celui de la PR 48 (point 6) :
   * SAUVEGARDER, puis MARQUER EN PAUSE, puis RELAYER. Une sauvegarde ratée empêche le relais ;
   * la raison enregistrée ne promet jamais « le livre reprend seul » quand aucun relais ne part.
   */
  const sortirParRelais = async (via: "mettre" | "poser"): Promise<SortiePassage> => {
    const sauvee =
      deps.sauvegarde === undefined ||
      (await deps.sauvegarde.sauvegarderFin({ finale: false, propre }));
    const relaiera = sauvee && progres && entree.passage < PASSAGES_MAX;
    await pauser(
      via,
      !sauvee
        ? RAISONS.sauvegarde_impossible
        : relaiera
          ? RAISONS.echeance
          : RAISONS.echeance_sans_relais,
    );
    if (!sauvee) return fin("panne", progres, MESSAGE_SAUVEGARDE);
    if (!progres) return fin("panne", false, MESSAGE_PANNE);
    if (entree.passage >= PASSAGES_MAX) return fin("panne", true, MESSAGE_PASSAGES);
    try {
      await deps.relayer(entree.passage + 1);
    } catch {
      // Le relais n'est pas parti : la raison ne promet plus rien (le job échoue, le livre reste reprenable).
      await deps.moteur.poserRaison(runId, RAISONS.echeance_sans_relais);
      return fin("panne", true, MESSAGE_RELAIS);
    }
    return fin("a_relancer", true);
  };

  if (course === "force") {
    log("arrêt forcé à l'échéance");
    // Le livre peut venir de se terminer : c'est alors un succès, jamais « le livre n'avance plus ».
    if ((await deps.moteur.lireRun(runId)).status === "completed") return terminerLivre();
    return sortirParRelais("mettre");
  }
  const r = course;
  if (arret.cause === null && r.interrupted && deps.maintenant() >= entree.echeance.etape)
    arret.cause = "etape";

  if (r.status === "completed") return terminerLivre();
  if (r.status === "failed") {
    return clore("panne", progres, `Une étape a échoué (${r.failed[0]?.stepKey ?? "?"}).`);
  }

  const motif = deps.garde.dernierMotif();
  if (r.status === "paused_quota") {
    if (motif === "commande_en_attente") {
      await deps.moteur.poserRaison(runId, RAISONS.commande_en_attente);
      return clore("commande_en_attente", progres);
    }
    if (motif === "plafond" || motif === "plafond_absent") {
      await deps.moteur.poserRaison(runId, RAISONS[motif]);
      return clore("plafond", progres);
    }
    if (motif === "echeance") return sortirParRelais("poser");
    if (motif !== null) {
      await deps.moteur.poserRaison(
        runId,
        RAISONS[motif as CleRaison] ?? RAISONS.reserve_impossible,
      );
      return clore("panne", progres, MESSAGE_PANNE);
    }
    if (entree.paiement === "forfait") {
      await deps.moteur.poserRaison(runId, RAISONS.fenetre_fermee);
      return clore("fenetre_fermee", progres);
    }
    await deps.moteur.poserRaison(runId, RAISONS.credits);
    return clore("credits", progres);
  }

  // Interrompu : par la limite d'étape, par un passage en attente, par la sauvegarde ou par le run.
  if (arret.cause === "sauvegarde") {
    // Deux échecs de suite : arrêt propre, sans relais (ce qui est payé doit être gardé d'abord).
    await deps.moteur.mettreEnPause(runId, RAISONS.sauvegarde_impossible);
    await deps.sauvegarde?.sauvegarderFin({ finale: false, propre });
    return fin("panne", progres, MESSAGE_SAUVEGARDE);
  }
  if (arret.cause === "attente") {
    await deps.moteur.mettreEnPause(runId, RAISONS.commande_en_attente);
    return clore("commande_en_attente", progres);
  }
  const run = await deps.moteur.lireRun(runId);
  if (run.status === "completed") return terminerLivre();
  if (run.status === "cancelled") return clore("arrete", progres);
  if (run.status === "paused_user")
    // Le CODE seul : jamais `pausedReason` (texte libre, lisible par quiconque lit le journal).
    return clore("attend_auteur", progres, codeDeRaison(run.pausedReason) ?? undefined);
  if (arret.cause === "etape") return sortirParRelais("mettre");
  // Aucun motif connu : le run ne doit pas rester « running » sans passage vivant.
  await deps.moteur.mettreEnPause(runId, RAISONS.echeance_sans_relais);
  return clore("panne", progres, MESSAGE_PANNE);
}
