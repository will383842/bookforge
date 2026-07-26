/**
 * Journalisation structurée (docs/18 §3) : pino, sortie console + fichier tournant
 * dans `~/BookForge/logs/`. Filtre de rédaction obligatoire : une clé API ne doit
 * JAMAIS apparaître dans un log (docs/18 §1).
 */

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import pino, { type Logger, type LoggerOptions } from "pino";

/**
 * Motifs de secrets masqués dans tous les logs (docs/18 §1).
 *
 * Le dernier motif accepte des sauts de ligne et des espaces entre la clé et sa valeur :
 * un JSON indenté sur plusieurs lignes (`"api_key":\n  "…"`) est le cas le plus fréquent
 * dans un log d'erreur, et c'est exactement celui qui laissait passer le secret.
 */
const SECRET_PATTERNS: readonly RegExp[] = [
  /sk-ant-[A-Za-z0-9_-]{8,}/g, // clés Anthropic (avant le motif générique `sk-`)
  /sk-[A-Za-z0-9_-]{8,}/g, // clés OpenAI et apparentées
  /Bearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi,
  /(?<=(?:password|mot_de_passe|passwd|token|jeton|secret|api[_-]?key|authorization)\s*["']?\s*[:=]\s*["']?)[^\s"',}\]]{6,}/gi,
];

export const REDACTED = "[secret masqué]";

/** Marqueur d'une structure cyclique — un log ne doit jamais boucler. */
export const CYCLIC = "[référence cyclique]";

/** Masque tout secret reconnaissable dans une chaîne. */
export function redactSecrets(text: string): string {
  let out = text;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, REDACTED);
  }
  return out;
}

/**
 * Nombre maximal de nœuds parcourus par appel. Ce n'est PAS une limite de profondeur :
 * un secret enfoui à trente niveaux doit être masqué comme les autres (docs/18 §1).
 * C'est un garde-fou de coût, qui remplace la structure restante par un marqueur au lieu
 * de la recopier telle quelle — donc sans jamais laisser fuir un secret non inspecté.
 */
const MAX_NODES = 20_000;
export const TRUNCATED = "[structure tronquée]";

/**
 * Masque récursivement les secrets d'une valeur destinée au log : chaînes, éléments de
 * tableaux, valeurs d'objets ET **noms de propriétés** (une clé API utilisée comme clé
 * d'objet est un secret comme un autre). Les cycles sont détectés, jamais suivis.
 */
export function redactValue<T>(value: T): T {
  const seen = new WeakSet<object>();
  let budget = MAX_NODES;

  const walk = (input: unknown): unknown => {
    if (budget <= 0) return TRUNCATED;
    budget -= 1;

    if (typeof input === "string") return redactSecrets(input);
    if (input === null || typeof input !== "object") return input;

    if (seen.has(input)) return CYCLIC;
    seen.add(input);

    if (Array.isArray(input)) return input.map(walk);

    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(input as Record<string, unknown>)) {
      out[redactSecrets(key)] = walk(inner);
    }
    return out;
  };

  return walk(value) as T;
}

export interface LoggerConfig {
  /** Nom du composant : `worker`, `studio`, `cli`, `llm`… */
  name: string;
  level?: pino.Level;
  /** Répertoire de logs (docs/02 §4). Omis = console seulement (défaut en test). */
  logDir?: string;
  /** Flux de sortie supplémentaire (tests). */
  destination?: pino.DestinationStream;
}

/** Nom de fichier tournant : un fichier par jour, trié naturellement. */
export function logFileName(date: Date): string {
  const iso = date.toISOString();
  return `bookforge-${iso.slice(0, 10)}.log`;
}

export function createLogger(config: LoggerConfig): Logger {
  const options: LoggerOptions = {
    name: config.name,
    level: config.level ?? (process.env.LOG_LEVEL as pino.Level | undefined) ?? "info",
    base: { component: config.name },
    // Rédaction appliquée à CHAQUE appel, message et objet compris : c'est le seul
    // point de passage garanti (docs/18 §1).
    hooks: {
      logMethod(args, method) {
        method.apply(this, args.map((arg) => redactValue(arg)) as Parameters<typeof method>);
      },
    },
  };

  const streams: pino.StreamEntry[] = [{ stream: process.stdout }];

  if (config.logDir) {
    mkdirSync(config.logDir, { recursive: true });
    streams.push({
      stream: pino.destination({
        dest: join(config.logDir, logFileName(new Date())),
        mkdir: true,
        sync: false,
      }),
    });
  }
  if (config.destination) {
    streams.push({ stream: config.destination });
  }

  return pino(options, streams.length === 1 ? streams[0]!.stream : pino.multistream(streams));
}
