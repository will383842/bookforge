/**
 * LE SAUVEGARDEUR D'UN PASSAGE (tâche 3.2-b, D-194).
 *
 * - une sauvegarde toutes les 20 minutes pendant l'écriture ;
 * - UNE SEULE à la fois : une demande pendant une sauvegarde en programme une autre (une seule,
 *   quel que soit le nombre de demandes), qui démarre APRÈS et contient donc tout ce qui précède ;
 * - deux échecs de suite : `abandonnee`, le passage s'arrête proprement ;
 * - la sauvegarde de fin (pause, relais, livre fini) réessaie : c'est la dernière chance du travail payé.
 *
 * L'exécuteur est injecté (archive, dépôt, vérification) : rien ici ne touche la base ni le réseau.
 * Aucun avertissement ne cite le message d'une erreur : il peut contenir un chemin ou un jeton.
 */
export const INTERVALLE_SAUVEGARDE_MS = 20 * 60_000;
export const ECHECS_SAUVEGARDE_MAX = 2;
export const ESSAIS_SAUVEGARDE_FIN = 3;

export interface Sauvegardeur {
  /** Lance la sauvegarde périodique (toutes les 20 minutes). */
  demarrer(): void;
  /**
   * Demande une sauvegarde ordinaire. Se résout (vrai = réussie) quand une sauvegarde COMMENCÉE
   * APRÈS la demande est terminée. Abandonnée : faux, sans rien tenter.
   */
  demander(): Promise<boolean>;
  /**
   * Sauvegarde demandée par la garde d'argent (enveloppe de 6 $) : un échec est retenté UNE fois,
   * tout de suite. Deux échecs de suite : `abandonnee`, le passage s'arrête (PR 63, point 6).
   */
  demanderPourGarde(): Promise<boolean>;
  /** Sauvegarde de fin de passage : jusqu'à 3 essais, même si le sauvegardeur est abandonné. */
  fin(options: { finale: boolean }): Promise<boolean>;
  /** Arrête le minuteur et attend la sauvegarde en cours (la suivante, programmée, est annulée). */
  arreter(): Promise<void>;
  readonly abandonnee: boolean;
  readonly echecsDeSuite: number;
}

export interface OptionsSauvegardeur {
  /** Fait UNE sauvegarde vérifiée ; lève si elle échoue. */
  executer: (options: { finale: boolean }) => Promise<void>;
  intervalleMs?: number;
  /** Programme `fn` toutes les `ms` ; rend la fonction qui l'annule (défaut : `setInterval`). */
  programmer?: (fn: () => void, ms: number) => () => void;
  attendre?: (ms: number) => Promise<void>;
  avertir?: (message: string) => void;
}

export function creerSauvegardeur(options: OptionsSauvegardeur): Sauvegardeur {
  const intervalle = options.intervalleMs ?? INTERVALLE_SAUVEGARDE_MS;
  const avertir = options.avertir ?? (() => {});
  const attendre =
    options.attendre ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const programmer =
    options.programmer ??
    ((fn: () => void, ms: number) => {
      const minuteur = setInterval(fn, ms);
      minuteur.unref();
      return () => clearInterval(minuteur);
    });

  let echecs = 0;
  let arretee = false;
  let annuler: (() => void) | null = null;
  let enCours: Promise<boolean> | null = null;
  let suivante: Promise<boolean> | null = null;

  const lancer = (finale: boolean): Promise<boolean> => {
    const p = (async (): Promise<boolean> => {
      try {
        await options.executer({ finale });
        echecs = 0;
        return true;
      } catch {
        echecs += 1;
        avertir(`Sauvegarde du livre impossible (échec ${echecs} de suite).`);
        return false;
      }
    })();
    enCours = p;
    void p.then(() => {
      if (enCours === p) enCours = null;
    });
    return p;
  };

  const abandonnee = (): boolean => echecs >= ECHECS_SAUVEGARDE_MAX;

  return {
    get abandonnee() {
      return abandonnee();
    },
    get echecsDeSuite() {
      return echecs;
    },
    demarrer() {
      if (annuler !== null) return;
      annuler = programmer(() => {
        if (!arretee) void this.demander();
      }, intervalle);
    },
    demander(): Promise<boolean> {
      if (abandonnee() || arretee) return Promise.resolve(false);
      if (enCours === null) return lancer(false);
      if (suivante === null) {
        suivante = enCours.then(() => {
          suivante = null;
          return abandonnee() || arretee ? false : lancer(false);
        });
      }
      return suivante;
    },
    async demanderPourGarde(): Promise<boolean> {
      if (await this.demander()) return true;
      return this.demander();
    },
    async fin({ finale }): Promise<boolean> {
      // Une sauvegarde déjà en route se termine d'abord : jamais deux dépôts en même temps.
      if (enCours !== null) await enCours;
      for (let essai = 1; essai <= ESSAIS_SAUVEGARDE_FIN; essai += 1) {
        if (await lancer(finale)) return true;
        if (essai < ESSAIS_SAUVEGARDE_FIN) await attendre(20_000 * essai);
      }
      return false;
    },
    async arreter(): Promise<void> {
      arretee = true;
      annuler?.();
      annuler = null;
      if (enCours !== null) await enCours;
      if (suivante !== null) await suivante;
    },
  };
}
