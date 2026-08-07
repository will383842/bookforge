/**
 * Clés des fournisseurs TIERS (docs/18 §1, docs/10 §5).
 *
 * « Clé OpenAI éventuelle : `~/BookForge/secrets/` chmod 600, chargée en mémoire au
 * démarrage, JAMAIS en base, jamais dans les logs, jamais dans les exports ni les
 * rapports » (docs/18 §1). Ce module est le SEUL endroit du dépôt qui lit ces fichiers, et
 * il ne rend jamais rien d'autre que la clé elle-même : ni chemin fautif enrichi de son
 * contenu, ni message reprenant ce qui a été lu.
 *
 * Le cas NOMINAL est l'absence. docs/10 §5 fonde tout le banc d'essai là-dessus : « sans
 * clés, les artefacts sont testés sur Claude uniquement ». Une clé manquante ne fait donc
 * pas d'erreur — elle rend un connecteur indisponible, ce que le livre AFFICHE.
 *
 * Le répertoire est un PARAMÈTRE, jamais `getPaths()` : une bibliothèque qui irait chercher
 * elle-même `~/BookForge` s'y créerait des répertoires au premier import et rendrait les
 * tests dépendants de la machine. C'est l'appelant (le worker, le CLI) qui sait où sont ses
 * données.
 *
 * CONVERGENCE (lot 10, faite). `@bookforge/shared` a livré en parallèle
 * `loadSecrets`/`listSecrets`, qui lisent les mêmes fichiers `.key` avec les mêmes règles.
 * Deux lecteurs de secrets, c'était deux définitions de « clé bien rangée » : celui de
 * `shared` refusait une clé lisible par le groupe, celui-ci la chargeait — et le banc
 * d'essai envoyait donc à un service tiers une clé que le démarrage aurait refusée. Le
 * VERDICT de permissions vient désormais de `shared` (voir `modeParDefaut`), la lecture
 * reste ici parce qu'elle est asynchrone et injectable, ce dont le banc a besoin.
 */

import { readFile as readFileNode } from "node:fs/promises";
import { join } from "node:path";
import { BookForgeError, listSecrets } from "@bookforge/shared";

/** Fournisseurs tiers du banc d'essai (docs/10 §5). Claude n'en fait pas partie : ADR-2. */
export const THIRD_PARTY_PROVIDERS = ["openai", "gemini"] as const;
export type ThirdPartyProvider = (typeof THIRD_PARTY_PROVIDERS)[number];

/**
 * Nom du fichier par fournisseur, aligné sur `anthropic.key` que `bookforge doctor` connaît
 * déjà. Un fichier par clé, et non un `.env` commun : les permissions se posent par
 * fichier, et une clé de trop dans un fichier partagé serait chargée sans qu'on le veuille.
 */
export const PROVIDER_KEY_FILES: Readonly<Record<ThirdPartyProvider, string>> = Object.freeze({
  openai: "openai.key",
  gemini: "gemini.key",
});

export interface ProviderKeyOptions {
  /** `~/BookForge/secrets/` — fourni par l'appelant (`paths.secrets`). */
  secretsDir: string;
  /** Lecture injectable : aucun test ne touche au vrai dossier de secrets. */
  readFile?: (path: string) => Promise<string>;
  /**
   * Permissions POSIX du fichier, ou `undefined` hors POSIX. Injectable, parce que le
   * refus des clés trop ouvertes doit être PROUVÉ, et qu'aucun mode POSIX n'existe sur la
   * machine Windows où ce dépôt est développé.
   */
  fileMode?: (file: string) => number | undefined;
}

/**
 * CONVERGENCE (lot 10) : le verdict de permissions vient de `@bookforge/shared`, qui est
 * l'autorité sur ce que docs/18 §1 appelle « bien rangé ». Réécrire ici un second
 * `mode & 0o077` aurait fait deux définitions de la même règle, appelées à diverger le jour
 * où l'une des deux s'affine.
 *
 * Le périmètre reste celui du fournisseur DEMANDÉ, et pas tout le dossier : `loadSecrets`
 * refuse en bloc dès qu'une clé quelconque est trop ouverte, ce qui est juste au démarrage —
 * mais ferait échouer une fabrication entière parce qu'un `anthropic.key` mal rangé, sans
 * aucun rapport avec le banc d'essai, traîne à côté.
 */
function modeParDefaut(secretsDir: string, file: string): number | undefined {
  return listSecrets(secretsDir).find((info) => info.file === file)?.mode;
}

/**
 * Codes système signifiant « ce fichier n'est pas là ». Eux seuls valent « pas de clé » :
 * tout le reste (EACCES, EISDIR, EIO…) est une clé DÉPOSÉE mais illisible, et la traiter en
 * silence comme une absence ferait imprimer « non testé sur ChatGPT » alors que le
 * connecteur est configuré — un périmètre affiché faux, ce que docs/10 §5 interdit.
 */
const ABSENT_CODES = new Set(["ENOENT", "ENOTDIR"]);

/**
 * Lit la clé d'un fournisseur. `undefined` = pas de clé, et ce n'est PAS une erreur.
 *
 * Lève `CONFIG_INVALID` si le fichier existe mais reste illisible : c'est exactement le cas
 * de permissions que surveille `bookforge doctor` (docs/18 §1), et il doit se voir.
 */
export async function loadProviderKey(
  provider: ThirdPartyProvider,
  options: ProviderKeyOptions,
): Promise<string | undefined> {
  const read = options.readFile ?? ((path: string) => readFileNode(path, "utf8"));
  const file = join(options.secretsDir, PROVIDER_KEY_FILES[provider]);

  // Les permissions AVANT le contenu : charger en avertissant reviendrait à valider une clé
  // déjà compromise, et le fait qu'elle marche n'y change rien (docs/18 §1).
  const mode = (options.fileMode ?? ((f: string) => modeParDefaut(options.secretsDir, f)))(file);
  if (mode !== undefined && (mode & 0o077) !== 0) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `La clé « ${PROVIDER_KEY_FILES[provider]} » est lisible au-delà de son propriétaire ` +
        `(mode 0${mode.toString(8)}) : chargement refusé. La refermer avec ` +
        `« chmod 600 ${file} » (docs/18 §1).`,
      { file, mode },
    );
  }

  let contenu: string;
  try {
    contenu = await read(file);
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException)?.code;
    if (code !== undefined && ABSENT_CODES.has(code)) return undefined;
    // Le message d'origine n'est PAS recopié : sur certains systèmes il embarque des
    // extraits du fichier ou l'URL complète d'un montage. Seuls le chemin et le code
    // système sortent d'ici — assez pour agir, rien qui puisse contenir un secret.
    throw new BookForgeError(
      "CONFIG_INVALID",
      `La clé « ${PROVIDER_KEY_FILES[provider]} » existe mais n'a pas pu être lue (${code ?? "erreur système"}) : ` +
        `vérifier les permissions du dossier des secrets (docs/18 §1).`,
      { file, code },
    );
  }

  // Un fichier vide ou blanc vaut ABSENCE : le connecteur est optionnel, et une clé vide ne
  // peut rien authentifier. Le livre dira « connecteur non configuré », ce qui est vrai.
  const clef = contenu.trim();
  return clef === "" ? undefined : clef;
}

/** Charge les clés tierces présentes. Un objet vide est le cas nominal (docs/10 §5). */
export async function loadProviderKeys(
  options: ProviderKeyOptions,
): Promise<Partial<Record<ThirdPartyProvider, string>>> {
  const clefs: Partial<Record<ThirdPartyProvider, string>> = {};
  // Séquentiel et non `Promise.all` : l'ordre de lecture est observable (un test le
  // vérifie) et deux lectures de fichier ne gagnent rien à être parallèles.
  for (const provider of THIRD_PARTY_PROVIDERS) {
    const clef = await loadProviderKey(provider, options);
    if (clef !== undefined) clefs[provider] = clef;
  }
  return clefs;
}
