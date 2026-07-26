/**
 * Journalisation structurée (docs/18 §3) : pino, sortie console + fichier tournant
 * dans `~/BookForge/logs/`. Filtre de rédaction obligatoire : une clé API ne doit
 * JAMAIS apparaître dans un log (docs/18 §1).
 */

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import pino, { type Logger, type LoggerOptions } from "pino";

/** Motifs de secrets masqués dans tous les logs (docs/18 §1). */
const SECRET_PATTERNS: readonly RegExp[] = [
  /sk-[A-Za-z0-9_-]{8,}/g, // clés OpenAI / Anthropic
  /sk-ant-[A-Za-z0-9_-]{8,}/g,
  /Bearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi,
  /(?<=(?:password|mot_de_passe|token|jeton|secret|api[_-]?key)["'\s:=]{1,4})[^\s"',}]{6,}/gi,
];

export const REDACTED = "[secret masqué]";

/** Masque tout secret reconnaissable dans une chaîne. */
export function redactSecrets(text: string): string {
  let out = text;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, REDACTED);
  }
  return out;
}

/** Masque récursivement les secrets d'une valeur quelconque destinée au log. */
export function redactValue<T>(value: T, depth = 0): T {
  if (depth > 6) return value;
  if (typeof value === "string") return redactSecrets(value) as unknown as T;
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, depth + 1)) as unknown as T;
  }
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(source)) {
      out[key] = redactValue(inner, depth + 1);
    }
    return out as unknown as T;
  }
  return value;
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
