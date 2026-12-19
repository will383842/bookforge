/**
 * Configuration globale de l'outil — `~/BookForge/config.json` (docs/03 §4).
 * « Tout paramètre a une valeur par défaut raisonnable » : le fichier peut être absent,
 * vide, ou partiel — la configuration résolue est toujours complète.
 * Aucun secret ici (docs/18 §1) : les secrets vivent dans `~/BookForge/secrets/`.
 */

import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { LLM_MODES, LOCALES } from "./constants";
import { BookForgeError } from "./errors";

/** Formats de fabrication (docs/10 §1, docs/13). `audio` est branché en V1.1. */
export const OUTPUT_FORMATS = ["ebook", "print", "grands-caracteres", "audio"] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

/** Niveaux du toggle de marque Axion-IA (docs/10 §1). */
export const BRAND_LEVELS = ["aucune", "mention-discrete", "livre-de-marque"] as const;
export type BrandLevel = (typeof BRAND_LEVELS)[number];

/** Plafond de mentions par défaut de « mention discrète » (docs/10 §1). */
export const BRAND_MENTIONS_DEFAUT = 2;

/** Plafond maximal acceptable : au-delà, « discrète » ne veut plus rien dire. */
export const BRAND_MENTIONS_MAX = 20;

/**
 * COMBIEN DE FOIS LA MARQUE PEUT PARAÎTRE — UNE SEULE FONCTION, DEUX APPELANTS.
 *
 * Ce nombre était écrit en dur à DEUX endroits qui ne se connaissaient pas : la consigne
 * envoyée au modèle (« au maximum DEUX références », `interdits()` du worker) et le scan
 * mécanique qui refuse le manuscrit (`runBrandControl`). Tant que les deux valaient 2, la
 * duplication ne se voyait pas. Elle se serait vue le jour où l'une des deux bouge — c'est
 * exactement la panne D-109, où un maillon d'une chaîne portait la règle inverse des autres
 * et défaisait leur travail sans qu'aucun test ne s'en aperçoive.
 *
 * `null` signifie « non tranché » et rend le défaut du niveau. `livre-de-marque` n'a pas de
 * plafond : la marque EST le sujet, et le plan ne planifie même pas le contrôle dans ce cas.
 */
export function plafondDeMentions(
  brand: BrandLevel,
  demande?: number | null,
): number | typeof Infinity {
  if (brand === "aucune") return 0;
  if (brand === "livre-de-marque") return Infinity;
  return demande ?? BRAND_MENTIONS_DEFAUT;
}

/** Modes de couverture (ADR-3, docs/11). */
export const COVER_MODES = ["svg", "import", "ia"] as const;
export type CoverMode = (typeof COVER_MODES)[number];

export const configSchema = z
  .object({
    /** Version du format de configuration : permet une migration ultérieure. */
    version: z.literal(1).default(1),

    /**
     * Racine des données utilisateur (docs/02 §4). Absent = `~/BookForge`.
     * Renseigné uniquement si Will déplace ses données (disque externe, etc.).
     */
    dataRoot: z.string().min(1).optional(),

    /** Langue de l'UI (docs/03 §4). */
    uiLocale: z.enum(LOCALES).default("fr"),

    /** Préférences par défaut du wizard (docs/10 §1). */
    defaults: z
      .object({
        moldSlug: z.string().min(1).default("essai"),
        audienceSlug: z.string().min(1).default("grand-public"),
        wordCount: z.number().int().min(5_000).max(50_000).default(25_000),
        locales: z
          .array(z.enum(LOCALES))
          .min(1)
          .default(["fr"])
          .describe("FR seul par défaut ; FR+EN est un choix explicite — il déclenche docs/12"),
        formats: z.array(z.enum(OUTPUT_FORMATS)).min(1).default(["ebook", "print"]),
        brandLevel: z.enum(BRAND_LEVELS).default("aucune"),
        coverMode: z.enum(COVER_MODES).default("svg"),
        /** CHECKPOINT-1 : désactivé par défaut (docs/10 §1). */
        tocCheckpoint: z.boolean().default(false),
      })
      .strict()
      .default({}),

    /** Plafonds / garde-fous quota (docs/03 §4, docs/10 §1). */
    limits: z
      .object({
        /** Temps maximal consacré à un livre, en minutes. */
        maxMinutesPerBook: z.number().int().positive().default(720),
        /** Boucles de réécriture maximales par chapitre avant arbitrage (docs/08). */
        maxLoopsPerChapter: z.number().int().min(1).max(10).default(3),
      })
      .strict()
      .default({}),

    /** Passerelle LLM (docs/05). `mock` par défaut : l'outil démarre sans quota (ADR-8). */
    llm: z
      .object({
        mode: z.enum(LLM_MODES).default("mock"),
        /** Concurrence de la file d'attente — 1 imposé par ADR-10. */
        concurrency: z.literal(1).default(1),
      })
      .strict()
      .default({}),

    /** Sauvegardes automatiques (docs/18 §2). */
    backups: z
      .object({
        autoDaily: z.boolean().default(true),
        keepDaily: z.number().int().min(1).default(7),
        keepWeekly: z.number().int().min(1).default(4),
        keepMonthly: z.number().int().min(1).default(6),
      })
      .strict()
      .default({}),
  })
  .strict();

export type BookForgeConfig = z.output<typeof configSchema>;
export type BookForgeConfigInput = z.input<typeof configSchema>;

/** Configuration entièrement par défaut — utilisée quand `config.json` est absent. */
export function defaultConfig(): BookForgeConfig {
  return configSchema.parse({});
}

/**
 * Valide un objet de configuration brut. Lève `CONFIG_INVALID` avec le détail des
 * champs fautifs : une configuration silencieusement corrigée serait pire qu'une erreur.
 */
export function parseConfig(raw: unknown, source = "config.json"): BookForgeConfig {
  // Pas de `raw ?? {}` : un fichier contenant `null` est un JSON valide mais dépourvu de
  // sens, et le remplacer en silence par les défauts masquerait un fichier corrompu.
  // Seul un fichier ABSENT ou VIDE vaut « défauts » (cf. loadConfigFile).
  const result = configSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues.map(
      (i) => `${i.path.join(".") || "(racine)"} : ${i.message}`,
    );
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Configuration invalide (${source}) :\n  - ${issues.join("\n  - ")}`,
      { source, issues },
    );
  }
  return result.data;
}

/** Lit `config.json` s'il existe ; renvoie les défauts sinon. */
export function loadConfigFile(file: string): BookForgeConfig {
  if (!existsSync(file)) return defaultConfig();
  let raw: unknown;
  const text = readFileSync(file, "utf8");
  if (text.trim() === "") return defaultConfig();
  try {
    raw = JSON.parse(text);
  } catch (cause) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Le fichier de configuration n'est pas un JSON valide : ${file}`,
      { file },
      { cause },
    );
  }
  return parseConfig(raw, file);
}

/** Écrit la configuration (crée le répertoire au besoin). Idempotent. */
export function saveConfigFile(file: string, config: BookForgeConfig): void {
  const validated = parseConfig(config, file);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
}

/* ==================================================== secrets — docs/18 §1 ==== */

/**
 * LES SECRETS, ET CE QUE docs/18 §1 APPELLE EXACTEMENT LEUR PROTECTION.
 *
 * Le document ne demande NI coffre-fort, NI chiffrement au repos, NI dérivation de clé
 * depuis une phrase de passe. Il demande, mot pour mot : un fichier dans
 * `~/BookForge/secrets/` **en chmod 600**, **chargé en mémoire au démarrage**, **JAMAIS en
 * base**, **jamais dans les logs**, **jamais dans les exports ni les rapports** — et un
 * dépôt qui ne contient aucun secret. C'est cela, le « chiffrement pratique » du lot 10
 * (docs/17 §4) : sur une machine personnelle mono-utilisateur, un chiffrement au repos dont
 * la clé dort à côté du coffre n'ajoute rien à la permission du fichier — mais une clé
 * recopiée dans un log, un rapport JSON ou un export, elle, part réellement chez un tiers.
 * On durcit donc ce qui protège pour de vrai, et on ne mime pas ce qui ne protège pas.
 *
 * Ce module en tient les quatre garanties mécaniques :
 * 1. `loadSecrets` REFUSE une clé lisible par le groupe ou par les autres — l'inverse,
 *    « avertir et charger quand même », revient à valider une clé déjà compromise ;
 * 2. la valeur chargée est TAILLÉE : un fichier écrit par `echo` finit par un saut de
 *    ligne, et un `Authorization: Bearer sk-…\n` se fait rejeter en 401 sans explication ;
 * 3. un fichier vide vaut ABSENT — jamais une clé vide, qui partirait en en-tête ;
 * 4. le conteneur `Secrets` ne sait pas se sérialiser : `JSON.stringify`, l'interpolation
 *    de chaîne et `console.log` en rendent tous `[secrets masqués]`. C'est la garantie du
 *    « jamais dans les rapports » : elle ne dépend plus de la vigilance de l'appelant.
 *
 * Le module vit dans `config.ts` par contrainte de lot (`packages/shared` est zone à
 * écrivain unique) ; sa place naturelle est `packages/shared/src/secrets.ts`, et il s'y
 * déplacera sans changer une ligne d'appel — tout passe par `@bookforge/shared`.
 */

/** Suffixe des fichiers de secret : `openai.key`, `gemini.key`, `anthropic.key`. */
export const SECRET_SUFFIX = ".key";

/** Permissions exigées par docs/18 §1 pour un fichier de secret. */
export const SECRET_FILE_MODE = 0o600;

/** Permissions du dossier `secrets/` lui-même (docs/02 §4). */
export const SECRET_DIR_MODE = 0o700;

/** Ce qui remplace un secret partout où il pourrait être imprimé. */
export const SECRETS_MASK = "[secrets masqués]";

/**
 * Un nom de secret est un identifiant, pas un chemin : il compose un nom de fichier dans
 * `secrets/`, et `../../.ssh/id_rsa` y ferait lire — ou écrire — n'importe où (docs/18 §4).
 * Minuscules seules : NTFS et APFS sont insensibles à la casse, `OpenAI.key` et
 * `openai.key` y désignent le même fichier (même raison qu'`assertCaseSafeSegment`).
 */
const SECRET_NAME = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

/** Valide un nom de secret et rend le nom de fichier correspondant. */
export function secretFileName(name: string): string {
  const trimmed = name.trim();
  if (!SECRET_NAME.test(trimmed)) {
    throw new BookForgeError(
      "PATH_ESCAPE",
      `Nom de secret invalide : « ${name} ». Attendu : minuscules, chiffres et tirets ` +
        `(par exemple « openai »), sans extension ni séparateur de chemin.`,
      { name },
    );
  }
  return `${trimmed}${SECRET_SUFFIX}`;
}

/** Ce qu'on peut dire d'un secret SANS le lire : son nom, sa taille, ses permissions. */
export interface SecretFileInfo {
  /** `openai` pour `openai.key`. */
  name: string;
  file: string;
  sizeBytes: number;
  /** Bits POSIX (`0o600`…), `undefined` hors POSIX — Windows n'en a pas. */
  mode: number | undefined;
  /** Vrai si le groupe ou les autres ont le moindre droit dessus (docs/18 §1). */
  tooOpen: boolean;
  /** Un fichier vide n'est pas une clé : c'est une clé ABSENTE qui en a l'air. */
  empty: boolean;
}

export interface SecretsSource {
  /** `~/BookForge/secrets/`. */
  directory: string;
  /** Plateforme — les modes POSIX n'existent pas sur Windows. Injectable (tests). */
  platform?: NodeJS.Platform;
  /** Lecture des bits POSIX. Injectable : la suite tourne aussi sur Windows. */
  fileMode?: (file: string) => number | undefined;
}

function modeReader(source: SecretsSource): (file: string) => number | undefined {
  if (source.fileMode) return source.fileMode;
  const platform = source.platform ?? process.platform;
  if (platform === "win32") return () => undefined;
  return (file) => {
    try {
      return statSync(file).mode & 0o777;
    } catch {
      return undefined;
    }
  };
}

/**
 * Inventaire du dossier des secrets — noms, tailles, permissions. **Aucun contenu n'est
 * lu** : c'est ce qui rend cette fonction utilisable par `bookforge doctor` et par
 * l'affichage du CLI sans qu'un secret puisse jamais remonter dans un rapport.
 */
export function listSecrets(directoryOrSource: string | SecretsSource): SecretFileInfo[] {
  const source: SecretsSource =
    typeof directoryOrSource === "string" ? { directory: directoryOrSource } : directoryOrSource;
  if (!existsSync(source.directory)) return [];
  const readMode = modeReader(source);

  const infos: SecretFileInfo[] = [];
  for (const entry of readdirSync(source.directory, { withFileTypes: true })) {
    // Un sous-répertoire nommé `openai.key` n'est pas une clé, et un `README.md` non plus.
    if (!entry.isFile() || !entry.name.endsWith(SECRET_SUFFIX)) continue;
    const file = join(source.directory, entry.name);
    const mode = readMode(file);
    const sizeBytes = statSync(file).size;
    infos.push({
      name: entry.name.slice(0, -SECRET_SUFFIX.length),
      file,
      sizeBytes,
      mode,
      tooOpen: mode !== undefined && (mode & 0o077) !== 0,
      empty: sizeBytes === 0,
    });
  }
  return infos.sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

/**
 * Les secrets chargés en mémoire. Le conteneur est volontairement OPAQUE : il n'expose
 * aucune propriété portant une valeur, et se rend `[secrets masqués]` à la sérialisation
 * JSON, à l'interpolation de chaîne et à l'inspection Node (`console.log`).
 *
 * Ce n'est pas de la coquetterie. docs/18 §1 exige « jamais dans les logs, jamais dans les
 * exports ni les rapports » : un objet nu se serait retrouvé un jour dans un
 * `log.info({ contexte })` ou dans un rapport `--json`, et le filtre de rédaction du logger
 * est un FILET, pas une garantie. Ici, il n'y a rien à masquer parce qu'il n'y a rien à
 * imprimer.
 */
export interface Secrets {
  /** Noms des secrets chargés — jamais leurs valeurs. */
  readonly names: readonly string[];
  /** Valeur d'un secret, ou `undefined` s'il est absent. */
  get(name: string): string | undefined;
  has(name: string): boolean;
  /** Valeur, ou erreur disant exactement quoi faire (frontière d'une passerelle LLM). */
  require(name: string): string;
  toJSON(): string;
  toString(): string;
}

export function createSecrets(
  entries: Iterable<readonly [string, string]>,
  directory: string,
): Secrets {
  const values = new Map<string, string>(entries);
  const secrets: Secrets = {
    get names() {
      return [...values.keys()].sort();
    },
    get(name) {
      return values.get(name.trim());
    },
    has(name) {
      return values.has(name.trim());
    },
    require(name) {
      const value = values.get(name.trim());
      if (value === undefined) {
        throw new BookForgeError(
          "CONFIG_INVALID",
          `Le secret « ${name} » est absent. Le déposer avec ` +
            `« pnpm bookforge secrets set ${name} », ou écrire ` +
            `${join(directory, `${name}${SECRET_SUFFIX}`)} en chmod 600 (docs/18 §1).`,
          { name, directory },
        );
      }
      return value;
    },
    toJSON: () => SECRETS_MASK,
    toString: () => SECRETS_MASK,
  };
  // `console.log(secrets)` et `util.inspect` passent par ce symbole : sans lui, l'objet
  // s'imprimait avec ses méthodes — et surtout, il aurait suffi d'une closure exposée un
  // jour pour que les valeurs suivent. Le symbole est référencé par son nom global, pour
  // ne pas importer `node:util` dans un module chargé partout.
  Object.defineProperty(secrets, Symbol.for("nodejs.util.inspect.custom"), {
    value: () => SECRETS_MASK,
    enumerable: false,
  });
  return Object.freeze(secrets);
}

/**
 * Charge les secrets présents dans `~/BookForge/secrets/` — « chargée en mémoire au
 * démarrage » (docs/18 §1). Le dossier absent n'est pas une erreur : aucune clé n'est
 * obligatoire (le jeton Claude est géré par le CLI Claude, ADR-8/ADR-10).
 */
export function loadSecrets(directoryOrSource: string | SecretsSource): Secrets {
  const source: SecretsSource =
    typeof directoryOrSource === "string" ? { directory: directoryOrSource } : directoryOrSource;
  const entries: [string, string][] = [];

  for (const info of listSecrets(source)) {
    if (info.tooOpen) {
      throw new BookForgeError(
        "CONFIG_INVALID",
        `Le secret « ${info.name} » est lisible au-delà de son propriétaire ` +
          `(mode 0${(info.mode ?? 0).toString(8)}) : chargement refusé. ` +
          `Le refermer avec « chmod 600 ${info.file} » (docs/18 §1).`,
        { name: info.name, file: info.file, mode: info.mode },
      );
    }
    // Taillé : un fichier écrit par `echo` finit par `\n`, et ce saut de ligne parti dans
    // un en-tête `Authorization` donne un 401 que rien n'explique.
    const value = readFileSync(info.file, "utf8").trim();
    // Un fichier vide vaut ABSENT : une clé vide se serait présentée comme une clé
    // valable, et la passerelle aurait envoyé un en-tête vide au lieu de dire son manque.
    if (value === "") continue;
    entries.push([info.name, value]);
  }

  return createSecrets(entries, source.directory);
}

/**
 * Dépose un secret dans `~/BookForge/secrets/<nom>.key` avec les bonnes permissions.
 *
 * `mode` passé à `writeFileSync` ne suffit PAS : il est filtré par l'umask, et il est
 * ignoré quand le fichier existe déjà — écraser une clé jadis en 0644 l'aurait laissée en
 * 0644. Le `chmod` explicite qui suit est donc la seule garantie du « chmod 600 ».
 */
export function writeSecret(directory: string, name: string, value: string): SecretFileInfo {
  const fileName = secretFileName(name);
  const trimmed = value.trim();
  if (trimmed === "") {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Le secret « ${name} » est vide : rien n'a été écrit. Une clé vide serait pire ` +
        `qu'une clé absente, elle partirait telle quelle dans l'en-tête d'appel.`,
      { name },
    );
  }

  mkdirSync(directory, { recursive: true });
  const file = join(directory, fileName);
  const posix = process.platform !== "win32";
  if (posix) chmodSync(directory, SECRET_DIR_MODE);
  writeFileSync(file, `${trimmed}\n`, { encoding: "utf8", mode: SECRET_FILE_MODE });
  if (posix) chmodSync(file, SECRET_FILE_MODE);

  const info = listSecrets(directory).find((entry) => entry.file === file);
  if (!info) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Le secret « ${name} » n'a pas pu être relu après écriture : ${file}.`,
      { name, file },
    );
  }
  return info;
}
