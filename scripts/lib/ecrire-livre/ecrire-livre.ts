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
  /** AVANT le premier appel : première sauvegarde (livre neuf) puis marque d'ouverture. Échec = aucun appel. */
  ouvrir(): Promise<void>;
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

const TEXTES: Record<CleRaison, string> = {
  plafond: "Plafond de dépense atteint : augmente le plafond pour reprendre.",
  plafond_absent: "Aucun plafond n'est défini pour ce livre : fixe un plafond pour reprendre.",
  echeance: "Passage terminé à l'échéance : le livre reprend seul au passage suivant.",
  commande_en_attente: "Une demande attend : ce passage s'est arrêté pour la laisser passer.",
  reserve_impossible: "La réserve d'argent n'a pas pu être enregistrée : aucun appel envoyé.",
  modele_sans_prix: "Un modèle n'a pas de prix connu : aucun appel envoyé.",
  credits: "Crédits épuisés chez le fournisseur : recharge-les pour reprendre.",
  fenetre_fermee: "La fenêtre du forfait est fermée : relance « reprendre » quand elle se rouvre.",
};
const RAISONS = Object.fromEntries(
  (Object.keys(TEXTES) as CleRaison[]).map((k) => [k, raisonAvecCode(k, TEXTES[k])]),
) as Record<CleRaison, string>;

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
  // « Arrêter » est une pause posée par `appliquer` : rien n'est piloté, rien n'est dépensé.
  if (commande.type === "arreter") {
    return appliquee.refusee === true
      ? fin("refusee", false, appliquee.message)
      : fin("arrete", false, appliquee.message);
  }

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

  // 3. Reprendre les étapes coupées (bail 0 : un seul passage existe par livre), puis piloter.
  await deps.moteur.recuperer(runId);
  const avant = await deps.moteur.compterProgres(runId);

  const arret: { cause: "etape" | "attente" | null } = { cause: null };
  const stopBefore = (stepKey: string): boolean => {
    void stepKey;
    deps.garde.reinitialiser?.();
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
  const fin_pilotage = pilotage.then(
    () => undefined,
    () => undefined,
  );
  const course: ResultatPilotage | "force" = await Promise.race([
    pilotage,
    deps.force.then((): "force" => "force"),
  ]);
  if (course === "force") {
    // `stopBefore` refuse désormais toute nouvelle étape : on laisse AU PLUS 30 secondes à
    // l'étape en cours pour finir avant que l'appelant ferme la base.
    const attendre = deps.attendre ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    await Promise.race([fin_pilotage, attendre(DELAI_FIN_PILOTAGE_MS)]);
  }
  const apres = await deps.moteur.compterProgres(runId);
  const progres = apres > avant;

  const relais = async (raisonPanne: string): Promise<SortiePassage> => {
    if (!progres) return fin("panne", false, MESSAGE_PANNE);
    if (entree.passage >= PASSAGES_MAX) return fin("panne", true, MESSAGE_PASSAGES);
    void raisonPanne;
    await deps.relayer(entree.passage + 1);
    return fin("a_relancer", true);
  };

  if (course === "force") {
    log("arrêt forcé à l'échéance");
    return relais("force");
  }
  const r = course;
  if (arret.cause === null && r.interrupted && deps.maintenant() >= entree.echeance.etape)
    arret.cause = "etape";

  if (r.status === "completed") return fin("termine", progres);
  if (r.status === "failed") {
    return fin("panne", progres, `Une étape a échoué (${r.failed[0]?.stepKey ?? "?"}).`);
  }

  const motif = deps.garde.dernierMotif();
  if (r.status === "paused_quota") {
    if (motif === "commande_en_attente") {
      await deps.moteur.poserRaison(runId, RAISONS.commande_en_attente);
      return fin("commande_en_attente", progres);
    }
    if (motif === "plafond" || motif === "plafond_absent") {
      await deps.moteur.poserRaison(runId, RAISONS[motif]);
      return fin("plafond", progres);
    }
    if (motif === "echeance") {
      await deps.moteur.poserRaison(runId, RAISONS.echeance);
      return relais("echeance");
    }
    if (motif !== null) {
      await deps.moteur.poserRaison(
        runId,
        RAISONS[motif as CleRaison] ?? RAISONS.reserve_impossible,
      );
      return fin("panne", progres, MESSAGE_PANNE);
    }
    if (entree.paiement === "forfait") {
      await deps.moteur.poserRaison(runId, RAISONS.fenetre_fermee);
      return fin("fenetre_fermee", progres);
    }
    await deps.moteur.poserRaison(runId, RAISONS.credits);
    return fin("credits", progres);
  }

  // Interrompu : par la limite d'étape, par un passage en attente, ou par le run lui-même.
  if (arret.cause === "attente") {
    await deps.moteur.mettreEnPause(runId, RAISONS.commande_en_attente);
    return fin("commande_en_attente", progres);
  }
  const run = await deps.moteur.lireRun(runId);
  if (run.status === "cancelled") return fin("arrete", progres);
  if (run.status === "paused_user")
    // Le CODE seul : jamais `pausedReason` (texte libre, lisible par quiconque lit le journal).
    return fin("attend_auteur", progres, codeDeRaison(run.pausedReason) ?? undefined);
  if (arret.cause === "etape") {
    // La pause d'abord : si le relais échoue, le livre reste « en pause d'échéance », reprenable.
    await deps.moteur.mettreEnPause(runId, RAISONS.echeance);
    return relais("etape");
  }
  return fin("panne", progres, MESSAGE_PANNE);
}
