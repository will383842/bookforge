/**
 * Client Prisma — point d'accès unique à la base (docs/02 §2 : `packages/db` ne
 * contient AUCUNE logique métier).
 *
 * Singleton paresseux : `apps/worker` et `apps/studio` partagent un seul pool de
 * connexions par process, et les tests peuvent en créer un isolé sur une autre base.
 */

import { PrismaClient } from "@prisma/client";
import { BookForgeError, loadDotEnv } from "@bookforge/shared";

export type { PrismaClient } from "@prisma/client";
export { Prisma } from "@prisma/client";

let singleton: PrismaClient | undefined;

/** L'URL de la base, lue depuis l'environnement (et du `.env` racine s'il existe). */
export function databaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  if (!env.DATABASE_URL) loadDotEnv({ env });
  const url = env.DATABASE_URL?.trim();
  if (!url) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      "DATABASE_URL est absente. Copier `.env.example` en `.env` (docs/03 §4), " +
        "puis lancer `docker compose up -d`.",
    );
  }
  return url;
}

/** Composants d'une URL Postgres — partagé par la sauvegarde et l'outillage de test. */
export function parsePostgresUrl(url: string): {
  user: string;
  password: string;
  database: string;
  host: string;
  port: number;
} {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch (cause) {
    throw new BookForgeError("CONFIG_INVALID", `URL PostgreSQL illisible : ${url}`, {}, { cause });
  }
  const database = parsed.pathname.replace(/^\//, "");
  if (!database) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      "L'URL PostgreSQL ne désigne aucune base de données.",
    );
  }
  return {
    user: decodeURIComponent(parsed.username || "postgres"),
    password: decodeURIComponent(parsed.password || ""),
    database,
    host: parsed.hostname || "localhost",
    port: parsed.port ? Number.parseInt(parsed.port, 10) : 5432,
  };
}

export interface CreateClientOptions {
  /** Surcharge de l'URL — utilisée par la base de test (docs/16 §1). */
  url?: string;
  /** Journalise chaque requête : bruyant, réservé au diagnostic. */
  logQueries?: boolean;
}

export function createPrismaClient(options: CreateClientOptions = {}): PrismaClient {
  return new PrismaClient({
    datasources: { db: { url: options.url ?? databaseUrl() } },
    log: options.logQueries ? ["query", "warn", "error"] : ["warn", "error"],
  });
}

/** Le client partagé du process. */
export function getPrisma(): PrismaClient {
  singleton ??= createPrismaClient();
  return singleton;
}

/** Ferme le client partagé (arrêt propre du worker, fin de suite de tests). */
export async function disconnectPrisma(): Promise<void> {
  if (!singleton) return;
  await singleton.$disconnect();
  singleton = undefined;
}

/** Vraie vérification de disponibilité : une requête, pas un simple port ouvert. */
export async function pingDatabase(client: PrismaClient): Promise<boolean> {
  try {
    await client.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}
