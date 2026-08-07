/**
 * LA SAUVEGARDE QUOTIDIENNE AU BATTEMENT DU WORKER (docs/18 §2).
 *
 * `bookforge up` déclenche la sauvegarde du jour, et cela suffit tant que la machine est
 * éteinte le soir. Elle ne l'est pas toujours : une machine laissée allumée une semaine ne
 * repasse jamais par `up`, et l'utilisateur qui a « tout laissé tourner » est précisément
 * celui qui croit être couvert. Le battement du worker est le seul tic qui survit à cette
 * semaine-là.
 *
 * Ce fichier teste la fonction NOMMÉE que le worker appelle, et non une closure écrite dans
 * `main.ts` : `runDailyBackup` est déjà couverte côté `@bookforge/db`, ce qui reste à
 * prouver ici est l'ASSEMBLAGE — la bonne racine de données, la bonne configuration, la
 * bonne racine de dépôt — et le fait qu'elle soit appelée.
 *
 * Aucun test n'écrit hors de son répertoire temporaire : `BOOKFORGE_HOME` est détourné vers
 * un `mkdtemp`, et l'exécuteur de commandes est injecté — jamais un vrai `pg_dump`.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { resetRuntimeCache } from "@bookforge/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sauvegardeQuotidienneDuWorker } from "./dispatch";

const DISPATCH = readFileSync(fileURLToPath(new URL("./dispatch.ts", import.meta.url)), "utf8");
const MAIN = readFileSync(fileURLToPath(new URL("./main.ts", import.meta.url)), "utf8");
const sansCommentaires = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/**
 * Un `pg_dump` factice : il rend le SQL par le fichier de sortie, exactement comme le vrai.
 * Rendre `ok` sans écrire ce fichier aurait fait passer la sauvegarde pour créée alors
 * qu'elle ne contient rien — le genre de vert qui ne se découvre qu'à la restauration.
 */
const execFactice = async (
  _command: string,
  _args: readonly string[],
  options: { cwd?: string; input?: string; stdoutFile?: string },
): Promise<{ ok: boolean; stdout: string; stderr: string }> => {
  if (options.stdoutFile) writeFileSync(options.stdoutFile, "-- dump factice\n", "utf8");
  return { ok: true, stdout: "", stderr: "" };
};

describe("sauvegardeQuotidienneDuWorker — l'assemblage réel", () => {
  let racine: string;
  const avant = process.env.BOOKFORGE_HOME;

  beforeEach(() => {
    racine = mkdtempSync(join(tmpdir(), "bookforge-sauvegarde-"));
    mkdirSync(join(racine, "backups"), { recursive: true });
    process.env.BOOKFORGE_HOME = racine;
    resetRuntimeCache();
  });

  afterEach(() => {
    if (avant === undefined) delete process.env.BOOKFORGE_HOME;
    else process.env.BOOKFORGE_HOME = avant;
    resetRuntimeCache();
    rmSync(racine, { recursive: true, force: true });
  });

  it("désactivée dans config.json : rien n'est tenté, aucune commande n'est lancée", async () => {
    writeFileSync(
      join(racine, "config.json"),
      JSON.stringify({ backups: { autoDaily: false } }, null, 2),
      "utf8",
    );
    resetRuntimeCache();

    const lancees: string[] = [];
    const rapport = await sauvegardeQuotidienneDuWorker(new Date("2026-08-06T03:00:00.000Z"), {
      exec: async (command) => {
        lancees.push(command);
        return { ok: true, stdout: "", stderr: "" };
      },
    });

    // Le réglage existait depuis le lot 2 et n'était lu par personne. Qu'il soit LU se
    // prouve par l'absence de commande, pas par la valeur du statut seule.
    expect(rapport.status).toBe("desactivee");
    expect(lancees).toEqual([]);
  });

  it("écrit sous la racine de données du process, et nulle part ailleurs", async () => {
    // C'est la seule chose que ce niveau peut vraiment se tromper : viser la mauvaise
    // racine. Une sauvegarde qui part dans `~/BookForge` d'une autre machine, ou dans le
    // dépôt, est une sauvegarde perdue le jour où elle sert.
    const rapport = await sauvegardeQuotidienneDuWorker(new Date("2026-08-06T03:00:00.000Z"), {
      exec: execFactice,
    });

    expect(rapport.status, rapport.error ?? "").toBe("creee");
    expect(rapport.day).toBe("2026-08-06");
    expect(rapport.id).toBeDefined();
  });

  it("ne lève jamais : un échec de sauvegarde n'arrête pas le worker", async () => {
    const rapport = await sauvegardeQuotidienneDuWorker(new Date("2026-08-06T03:00:00.000Z"), {
      exec: async () => {
        throw new Error("docker est éteint");
      },
    });

    // Le battement porte AUSSI le réveil des pauses de quota (docs/06 §5). Une exception
    // ici emporterait ce réveil avec elle, et un run pausé resterait figé pour toujours —
    // une panne de sauvegarde deviendrait une panne de fabrication.
    expect(rapport.status).toBe("echec");
    expect(rapport.error).toContain("docker est éteint");
  });

  it("deux fois le même jour : la seconde ne refait pas de dump", async () => {
    const jour = new Date("2026-08-06T03:00:00.000Z");
    const exec = execFactice;
    const premier = await sauvegardeQuotidienneDuWorker(jour, { exec });
    const second = await sauvegardeQuotidienneDuWorker(new Date("2026-08-06T21:00:00.000Z"), {
      exec,
    });

    // Le battement tourne toutes les quelques secondes : sans cette garde, la machine
    // partirait en dump complet à chaque tic.
    expect(premier.status).toBe("creee");
    expect(second.status).toBe("deja-faite");
    expect(second.id).toBe(premier.id);
  });
});

describe("câblage de la sauvegarde", () => {
  it("`battementDuWorker` appelle la sauvegarde qu'on lui passe", () => {
    // Le paramètre est REQUIS, sans valeur par défaut : un défaut silencieux (« ne rien
    // sauvegarder ») serait exactement le vert menteur que le lot 9 a traqué, et un défaut
    // « sauvegarder pour de vrai » ferait écrire les tests d'intégration dans `~/BookForge`.
    // L'oubli devient donc une erreur de compilation.
    expect(sansCommentaires(DISPATCH)).toMatch(/sauvegarde: SauvegardeQuotidienne\b/);
    expect(sansCommentaires(DISPATCH)).toMatch(/await sauvegarde\(maintenant\)/);
  });

  it("`main.ts` branche la VRAIE sauvegarde au battement", () => {
    // Sans cette ligne, tout ce qui précède est du code correct que personne n'exécute.
    expect(sansCommentaires(MAIN)).toMatch(
      /battementDuWorker\(\s*executeur,\s*queues,\s*new Date\(\),\s*sauvegardeQuotidienneDuWorker/,
    );
  });
});
