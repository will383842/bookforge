/**
 * LE SCRIPT `scripts/ecrire-livre.ts` COMME GITHUB LE LANCE (PR 48, point 5 ; D-194) : un vrai
 * processus, un vrai fichier d'événement, aucune base, aucun réseau, aucun appel payant.
 *
 * Prouvé : le résultat de `controlerExecution` est réellement pris en compte (un acteur ou une
 * tentative qui ne conviennent pas = code de sortie 1, avant toute base, toute clé ou tout relais) ;
 * une entrée illisible fait échouer le job.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const RACINE = resolve(__dirname, "..", "..");
let dossier: string;
beforeAll(() => {
  dossier = mkdtempSync(join(tmpdir(), "bookforge-sortie-"));
});
afterAll(() => {
  rmSync(dossier, { recursive: true, force: true });
});

function commande(extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: 1,
    id: "cmd-sortie-0001",
    livre: "livre-essai",
    type: "reprendre",
    ...extra,
  });
}

function lancer(
  mode: string,
  passage: string,
  env: Record<string, string>,
): { code: number | null; sortie: string } {
  const evenement = join(dossier, `evenement-${mode}-${passage}.json`);
  writeFileSync(evenement, JSON.stringify({ inputs: { commande: commande(), passage } }));
  const r = spawnSync("pnpm", ["exec", "tsx", "scripts/ecrire-livre.ts", mode], {
    cwd: RACINE,
    encoding: "utf8",
    timeout: 120_000,
    env: {
      PATH: process.env["PATH"] ?? "",
      HOME: process.env["HOME"] ?? "",
      GITHUB_EVENT_PATH: evenement,
      GITHUB_SHA: "a".repeat(40),
      // Aucune base : si le script allait jusque-là, il échouerait autrement.
      DATABASE_URL: "postgresql://nul:nul@127.0.0.1:1/nul",
      ...env,
    },
  });
  return { code: r.status, sortie: `${r.stdout}\n${r.stderr}` };
}

const INTRUS = { GITHUB_ACTOR: "will383842", GITHUB_RUN_ATTEMPT: "1" };
const BOT = { GITHUB_ACTOR: "github-actions[bot]", GITHUB_RUN_ATTEMPT: "2" };
const RAISON = "Le numéro de passage est réservé au relais.";

describe("script ecrire-livre : le contrôle de l'exécution est pris en compte", () => {
  it("écriture, passage 2 lancé par une personne : refus, code 1, avant toute base", () => {
    const r = lancer("ecrire", "2", { ...INTRUS, DEBUT_MS: String(Date.now()), PAIEMENT: "api" });
    expect(r.code).toBe(1);
    expect(r.sortie).toContain(RAISON);
    expect(r.sortie).not.toMatch(/ECONNREFUSED|prisma/i);
  }, 130_000);

  it("écriture, passage 2 relancé (tentative 2) : refus, code 1", () => {
    const r = lancer("ecrire", "2", { ...BOT, DEBUT_MS: String(Date.now()), PAIEMENT: "api" });
    expect(r.code).toBe(1);
    expect(r.sortie).toContain(RAISON);
  }, 130_000);

  it("relais, acteur qui ne convient pas : refus, code 1, aucun relais tenté", () => {
    const r = lancer("relayer", "2", { ...INTRUS, PASSAGE_SUIVANT: "3" });
    expect(r.code).toBe(1);
    expect(r.sortie).toContain(RAISON);
    expect(r.sortie).not.toContain("Relais envoyé");
  }, 130_000);

  it("reprise de la sauvegarde, acteur qui ne convient pas : refus, code 1", () => {
    const r = lancer("reprendre", "2", { ...INTRUS });
    expect(r.code).toBe(1);
    expect(r.sortie).toContain(RAISON);
  }, 130_000);

  it("heure de départ absente : l'écriture refuse, code 1", () => {
    const r = lancer("ecrire", "1", { ...INTRUS, PAIEMENT: "api" });
    expect(r.code).toBe(1);
    expect(r.sortie).toContain("L'heure de départ du passage est absente ou illisible.");
  }, 130_000);

  it("mode inconnu : code 2", () => {
    expect(lancer("n-importe-quoi", "1", { ...INTRUS }).code).toBe(2);
  }, 130_000);
});
