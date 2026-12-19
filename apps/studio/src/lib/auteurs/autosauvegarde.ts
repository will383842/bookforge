/**
 * L'ENREGISTREMENT AUTOMATIQUE de la fiche, sans React (donc testable) : 800 ms après la
 * dernière frappe, un envoi à la fois. Une frappe faite PENDANT un envoi est enregistrée
 * ensuite, toute seule. `nonEnregistre()` dit s'il reste de la saisie qui n'est pas sur le
 * disque (pour prévenir avant de quitter la page).
 */

export type ResultatEnvoi =
  | { etat: "ok"; cle: string }
  /** Conflit : on n'envoie plus rien tant que `debloquer()` n'a pas été appelé. */
  | { etat: "bloque" }
  /** Erreur : pas de boucle, le prochain essai vient de la frappe suivante. */
  | { etat: "erreur" };

export interface OptionsEnregistreur {
  /** Empreinte de ce qui est déjà enregistré au chargement. */
  cleInitiale: string;
  delaiMs: number;
  /** Empreinte de la saisie actuelle. */
  lireCle: () => string;
  envoyer: (forcer: boolean) => Promise<ResultatEnvoi>;
}

export interface Enregistreur {
  /** À appeler à chaque changement de la saisie. */
  notifier: () => void;
  /** Envoi immédiat (bouton, résolution d'un conflit). */
  envoyerMaintenant: (forcer?: boolean) => Promise<void>;
  debloquer: () => void;
  nonEnregistre: () => boolean;
  arreter: () => void;
}

export function creerEnregistreur(o: OptionsEnregistreur): Enregistreur {
  let derniere = o.cleInitiale;
  let minuterie: ReturnType<typeof setTimeout> | null = null;
  let enVol = false;
  let bloque = false;

  const annuler = (): void => {
    if (minuterie !== null) clearTimeout(minuterie);
    minuterie = null;
  };

  async function envoyer(forcer: boolean): Promise<void> {
    if (enVol) return; // la frappe en cours sera reprise à la fin de cet envoi
    enVol = true;
    try {
      const r = await o.envoyer(forcer);
      if (r.etat === "ok") {
        derniere = r.cle;
        bloque = false;
      } else if (r.etat === "bloque") {
        bloque = true;
      }
      if (r.etat === "ok" && o.lireCle() !== derniere) notifier();
    } catch {
      /* erreur réseau : la saisie reste non enregistrée, la frappe suivante réessaiera */
    } finally {
      enVol = false;
    }
  }

  function notifier(): void {
    annuler();
    if (bloque || o.lireCle() === derniere) return;
    minuterie = setTimeout(() => {
      minuterie = null;
      void envoyer(false);
    }, o.delaiMs);
  }

  return {
    notifier,
    envoyerMaintenant: (forcer = false) => {
      annuler();
      return envoyer(forcer);
    },
    debloquer: () => {
      bloque = false;
    },
    nonEnregistre: () => o.lireCle() !== derniere,
    arreter: annuler,
  };
}
