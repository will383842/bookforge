/** Ce que l'écran dit quand la relecture de l'état ne donne pas de réponse nette (règle 11). */
import { quand } from "./dates";
import type { IssueLue } from "./chargement";

export interface SuiviSondage {
  /** Date de la dernière lecture réussie, ou nulle. */
  derniere: string | null;
  /** Phrase à afficher, nulle si tout va bien. */
  message: string | null;
}

export function suivreSondage(r: IssueLue, derniere: string | null): SuiviSondage {
  const verifiee = derniere === null ? "" : ` Dernière vérification le ${quand(derniere)}.`;
  if (r.statut === "illisible") {
    return {
      derniere,
      message: `Lecture impossible pour le moment. On réessaie.${derniere === null ? "" : verifiee.replace(" Dernière", " dernière")}`,
    };
  }
  if (r.statut === "hors_ligne") {
    const d = r.lueLe ?? derniere;
    return {
      derniere: d,
      message:
        d === null
          ? "Hors ligne, aucune vérification n'a encore réussi."
          : `Hors ligne, dernière vérification le ${quand(d)}.`,
    };
  }
  return { derniere: r.lueLe, message: null };
}
