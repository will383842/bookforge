/**
 * L'état du code qu'a compilé la console (D-185).
 *
 * `up` ne recompilait jamais quand `BUILD_ID` existait : après une mise à jour du code,
 * l'ancienne console continuait de tourner, correctifs de sécurité compris. On enregistre
 * donc, après chaque compilation réussie, le commit git et une empreinte des fichiers
 * modifiés non enregistrés ; au démarrage, tout écart (ou toute absence) force la
 * recompilation. Ce module est pur : la décision et l'empreinte n'ont aucun effet de bord.
 */

import { createHash } from "node:crypto";

export interface EtatCode {
  commit: string;
  empreinte: string;
}

export interface FichierModifie {
  chemin: string;
  /** `null` : fichier supprimé. */
  contenu: Buffer | null;
}

export interface EntreeDecision {
  buildIdPresent: boolean;
  consoleEnCours: boolean;
  /** État écrit après la dernière compilation réussie ; `null` s'il manque ou est illisible. */
  enregistre: EtatCode | null;
  /** État du code maintenant ; `null` si git est absent ou illisible. */
  actuel: EtatCode | null;
}

export interface Decision {
  action: "garder" | "compiler" | "arreter-d-abord";
  message: string;
}

/** Empreinte indépendante de l'ordre, sans ambiguïté de concaténation (longueurs incluses). */
export function empreinteFichiers(fichiers: readonly FichierModifie[]): string {
  const hash = createHash("sha256");
  const tries = [...fichiers].sort((a, b) =>
    a.chemin < b.chemin ? -1 : a.chemin > b.chemin ? 1 : 0,
  );
  for (const { chemin, contenu } of tries) {
    const nom = Buffer.from(chemin, "utf8");
    hash.update(`${nom.length}:`);
    hash.update(nom);
    if (contenu === null) {
      hash.update("-1:");
    } else {
      hash.update(`${contenu.length}:`);
      hash.update(contenu);
    }
  }
  return hash.digest("hex");
}

export function decisionCompilation(entree: EntreeDecision): Decision {
  const { buildIdPresent, consoleEnCours, enregistre, actuel } = entree;

  let aRecompiler: string | null = null;
  if (!buildIdPresent) {
    aRecompiler = "La console n'a pas encore été compilée.";
  } else if (actuel === null) {
    aRecompiler =
      "Impossible de savoir si le code a changé (git est absent ou ne répond pas) : la console sera recompilée par prudence.";
  } else if (enregistre === null) {
    aRecompiler = "On ne sait pas à partir de quel code la console a été compilée.";
  } else if (enregistre.commit !== actuel.commit || enregistre.empreinte !== actuel.empreinte) {
    aRecompiler = "Le code a été mis à jour depuis la dernière compilation de la console.";
  }

  if (aRecompiler === null) {
    return { action: "garder", message: "console à jour avec le code actuel" };
  }
  if (consoleEnCours) {
    return {
      action: "arreter-d-abord",
      message:
        `${aRecompiler} Mais la console tourne déjà : elle ne sera pas recompilée tant qu'elle ` +
        "fonctionne. Faites son arrêt (fermez la fenêtre ou le processus de la console), " +
        "puis relancez `bookforge up`.",
    };
  }
  return {
    action: "compiler",
    message: `${aRecompiler} Compilation de la console (une à deux minutes)…`,
  };
}
