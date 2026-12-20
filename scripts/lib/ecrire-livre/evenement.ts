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
