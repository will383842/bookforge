/**
 * Le fichier d'événement GitHub (`GITHUB_EVENT_PATH`) et le contrôle du passage par l'exécution
 * EN COURS (PR 48, second passage, points 4 et 6). Pures : l'environnement et la lecture du
 * fichier sont injectés.
 *
 * Les entrées ne passent jamais par `env:` ni par `run:` (GitHub imprime les `env:`). Le numéro de
 * passage vient du fichier d'événement, JAMAIS d'une sortie de la première tâche : une relance
 * partielle réutilise ces sorties et n'est pas une nouvelle exécution.
 */
import { passageAutorise } from "./entrees";

export type Environnement = Record<string, string | undefined>;

export function lireEvenement(
  env: Environnement,
  lire: (chemin: string) => string,
): { commande: string; passage: string } {
  try {
    const chemin = env["GITHUB_EVENT_PATH"];
    if (chemin === undefined || chemin === "") return { commande: "", passage: "" };
    const brut = JSON.parse(lire(chemin)) as {
      inputs?: { commande?: unknown; passage?: unknown };
    };
    const c = brut.inputs?.commande;
    const p = brut.inputs?.passage;
    return {
      commande: typeof c === "string" ? c : "",
      passage: typeof p === "string" ? p : "",
    };
  } catch {
    return { commande: "", passage: "" };
  }
}

/** `passage` > 1 : seulement le bot, à la première tentative DE CETTE exécution. */
export function controlerExecution(
  passage: number,
  env: Environnement,
): { ok: true } | { ok: false; raison: string } {
  return passageAutorise(passage, env["GITHUB_ACTOR"] ?? "", env["GITHUB_RUN_ATTEMPT"] ?? "");
}

/**
 * L'heure de départ du passage, posée par la toute première étape de la tâche d'écriture
 * (`DEBUT_MS`). Absente ou illisible : ERREUR, jamais un repli sur « maintenant » : les échéances
 * de 4 h 45 et 5 h seraient alors comptées depuis un départ faux.
 */
export function lireDebutMs(
  env: Environnement,
): { ok: true; debutMs: number } | { ok: false; raison: string } {
  const brut = env["DEBUT_MS"];
  if (brut === undefined || !/^[0-9]{10,16}$/.test(brut) || Number(brut) <= 0) {
    return { ok: false, raison: "L'heure de départ du passage est absente ou illisible." };
  }
  return { ok: true, debutMs: Number(brut) };
}

/** Nom d'une archive de sauvegarde : `sauvegarde-…tar.gz` ou `finale-…tar.gz`. */
export const NOM_ARCHIVE_RE = /^(sauvegarde|finale)-[A-Za-z0-9._-]{1,150}\.tar\.gz$/;

/**
 * Ce que l'étape « reprendre » a dit à l'étape d'écriture : l'archive restaurée et le commit de
 * départ du livre (3.2-b). Une valeur absente est acceptée (livre tout neuf) ; une valeur qui ne
 * respecte pas sa forme stricte est refusée, jamais corrigée.
 */
export function lireReprise(
  env: Environnement,
):
  | { ok: true; derniere: string | null; commitLivre: string | null }
  | { ok: false; raison: string } {
  const nom = env["REPRISE"] ?? "";
  const commit = env["COMMIT_LIVRE"] ?? "";
  if (nom !== "" && !NOM_ARCHIVE_RE.test(nom)) {
    return { ok: false, raison: "L'archive restaurée est illisible." };
  }
  if (commit !== "" && !/^[0-9a-f]{40}$/.test(commit)) {
    return { ok: false, raison: "Le commit de départ du livre est illisible." };
  }
  return {
    ok: true,
    derniere: nom === "" ? null : nom,
    commitLivre: commit === "" ? null : commit,
  };
}
