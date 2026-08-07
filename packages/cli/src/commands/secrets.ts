/**
 * `bookforge secrets` — le dossier `~/BookForge/secrets/` rendu utilisable (docs/18 §1).
 *
 * docs/18 §1 exige des clés « chmod 600, chargées en mémoire au démarrage, JAMAIS en base,
 * jamais dans les logs, jamais dans les exports ni les rapports ». Rien de tout cela ne
 * tient si la seule façon de déposer une clé est de bricoler un fichier à la main : sur
 * Windows on oublie les permissions, sous POSIX on écrit `echo "sk-…" > openai.key` — la
 * clé part alors DANS L'HISTORIQUE DU SHELL, en clair, pour des mois.
 *
 * D'où les deux règles de ce module :
 *
 * 1. **La valeur ne passe jamais par la ligne de commande.** `secrets set <nom>` la lit sur
 *    l'entrée standard. `bookforge secrets set openai < cle.txt` ou un copier-coller ne
 *    laissent aucune trace dans `~/.bash_history` ni dans `ConsoleHost_history.txt`.
 * 2. **Rien de ce que rend ce module ne contient une valeur.** Les rapports portent des
 *    noms, des tailles et des permissions. Un rapport qu'on ne peut pas remplir avec un
 *    secret ne peut pas le divulguer — c'est plus solide que se souvenir de ne pas le faire.
 *
 * L'écriture, la lecture et le contrôle des permissions vivent dans `@bookforge/shared`
 * (`listSecrets`, `writeSecret`) : la passerelle LLM et le doctor les partagent, il n'y a
 * qu'une seule définition de « bien rangé » dans le produit.
 */

import { join } from "node:path";
import {
  SECRET_SUFFIX,
  errorMessage,
  listSecrets,
  secretFileName,
  writeSecret,
  type BookForgePaths,
  type SecretFileInfo,
} from "@bookforge/shared";

/**
 * Secrets que le produit sait utiliser aujourd'hui — affichés même absents, pour que
 * `bookforge secrets` réponde à la question « qu'est-ce que je PEUX déposer ici ? ».
 * `anthropic` n'est utile qu'en mode de repli `api-key` (ADR-10) : en Claude Max, le jeton
 * est géré par le CLI Claude et la passerelle ne le lit jamais (docs/18 §1).
 */
export const KNOWN_SECRETS: readonly { name: string; usage: string }[] = [
  { name: "openai", usage: "runner OpenAI du banc d'essai (docs/10 §5) — optionnel" },
  { name: "gemini", usage: "runner Gemini du banc d'essai (docs/10 §5) — optionnel" },
  { name: "anthropic", usage: "clé API Anthropic, repli du mode `api-key` (ADR-10)" },
];

export interface SecretsDeps {
  paths: BookForgePaths;
  platform?: NodeJS.Platform;
  /** Lecture des bits POSIX — injectable : la suite tourne aussi sur Windows. */
  fileMode?: (file: string) => number | undefined;
}

/** Une ligne du tableau — jamais de valeur, par construction. */
export interface SecretLine {
  name: string;
  usage?: string;
  present: boolean;
  file: string;
  sizeBytes: number;
  mode: number | undefined;
  /** Lisible par le groupe ou par les autres : docs/18 §1 exige 0600. */
  tooOpen: boolean;
  /** Présent mais vide : une clé absente qui en a l'air. */
  empty: boolean;
}

export interface SecretsListReport {
  directory: string;
  lines: SecretLine[];
  /** Vrai si aucun secret n'est mal rangé (le doctor s'en sert, l'affichage aussi). */
  ok: boolean;
}

export interface SecretsSetReport {
  ok: boolean;
  name?: string;
  file?: string;
  mode?: number;
  /** Vrai si un secret du même nom a été remplacé — l'utilisateur doit le savoir. */
  replaced: boolean;
  error?: string;
}

function toLine(info: SecretFileInfo, usage?: string): SecretLine {
  return {
    name: info.name,
    ...(usage ? { usage } : {}),
    present: true,
    file: info.file,
    sizeBytes: info.sizeBytes,
    mode: info.mode,
    tooOpen: info.tooOpen,
    empty: info.empty,
  };
}

/** `bookforge secrets` : ce qui est déposé, et si c'est bien rangé. */
export function runSecretsList(deps: SecretsDeps): SecretsListReport {
  const source = {
    directory: deps.paths.secrets,
    ...(deps.platform ? { platform: deps.platform } : {}),
    ...(deps.fileMode ? { fileMode: deps.fileMode } : {}),
  };
  const present = listSecrets(source);
  const byName = new Map(present.map((info) => [info.name, info]));

  const lines: SecretLine[] = [];
  for (const known of KNOWN_SECRETS) {
    const info = byName.get(known.name);
    lines.push(
      info
        ? toLine(info, known.usage)
        : {
            name: known.name,
            usage: known.usage,
            present: false,
            file: join(deps.paths.secrets, `${known.name}${SECRET_SUFFIX}`),
            sizeBytes: 0,
            mode: undefined,
            tooOpen: false,
            empty: false,
          },
    );
  }
  // Les secrets que le produit ne connaît pas sont affichés quand même : ils occupent le
  // dossier, et leurs permissions comptent autant que celles des autres.
  for (const info of present) {
    if (KNOWN_SECRETS.some((known) => known.name === info.name)) continue;
    lines.push(toLine(info));
  }

  return {
    directory: deps.paths.secrets,
    lines,
    ok: lines.every((line) => !line.tooOpen && !(line.present && line.empty)),
  };
}

/**
 * `bookforge secrets set <nom>` — dépose une clé lue sur l'entrée standard.
 *
 * La valeur n'est ni renvoyée, ni journalisée, ni réaffichée pour confirmation : le
 * rapport ne porte que le nom, le chemin et les permissions obtenues.
 */
export function runSecretsSet(
  deps: SecretsDeps,
  options: { name: string; value: string },
): SecretsSetReport {
  try {
    // Le nom est validé AVANT toute chose : `secrets set ../../.ssh/id_rsa` écrirait hors
    // du dossier des secrets (docs/18 §4).
    const fileName = secretFileName(options.name);
    // Comparaison sur le CHEMIN complet, pas sur une fin de chaîne : `myopenai.key` se
    // termine par `openai.key`, et le rapport aurait annoncé le remplacement d'une clé
    // qui n'existait pas — donc une perte inventée de toutes pièces.
    const cible = join(deps.paths.secrets, fileName);
    const replaced = listSecrets(deps.paths.secrets).some((info) => info.file === cible);
    const written = writeSecret(deps.paths.secrets, options.name, options.value);
    return {
      ok: true,
      name: written.name,
      file: written.file,
      ...(written.mode === undefined ? {} : { mode: written.mode }),
      replaced,
    };
  } catch (error) {
    return { ok: false, replaced: false, error: errorMessage(error) };
  }
}
