/**
 * Configuration globale de l'outil — `~/BookForge/config.json` (docs/03 §4).
 * « Tout paramètre a une valeur par défaut raisonnable » : le fichier peut être absent,
 * vide, ou partiel — la configuration résolue est toujours complète.
 * Aucun secret ici (docs/18 §1) : les secrets vivent dans `~/BookForge/secrets/`.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { LLM_MODES, LOCALES } from "./constants";
import { BookForgeError } from "./errors";

/** Formats de fabrication (docs/10 §1, docs/13). `audio` est branché en V1.1. */
export const OUTPUT_FORMATS = ["ebook", "print", "grands-caracteres", "audio"] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

/** Niveaux du toggle de marque Axion-IA (docs/10 §1). */
export const BRAND_LEVELS = ["aucune", "mention-discrete", "livre-de-marque"] as const;
export type BrandLevel = (typeof BRAND_LEVELS)[number];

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
          .default(["fr", "en"])
          .describe("FR seul ou FR+EN — FR+EN déclenche docs/12"),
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
