import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  PAPIERS,
  REGLAGES_PAR_DEFAUT,
  enregistrerReglages,
  lireReglages,
  reglagesSchema,
} from "./reglages";

let dossier = "";
beforeAll(() => {
  dossier = mkdtempSync(join(tmpdir(), "bf-reglages-"));
  process.env.BOOKFORGE_CONSOLE_DIR = dossier;
});
afterAll(() => {
  delete process.env.BOOKFORGE_CONSOLE_DIR;
  rmSync(dossier, { recursive: true, force: true });
});

describe("schéma des réglages", () => {
  it("refuse un champ inconnu (aucun champ pour une clé)", () => {
    expect(
      reglagesSchema.safeParse({ ...REGLAGES_PAR_DEFAUT, cleApi: "sk-ant-xxxxxxxx" }).success,
    ).toBe(false);
  });
  it("plafond en centimes entiers, borné", () => {
    for (const mauvais of [0, -5, 12.5, 100_000_001, "60"]) {
      expect(
        reglagesSchema.safeParse({ ...REGLAGES_PAR_DEFAUT, plafondCentimes: mauvais }).success,
      ).toBe(false);
    }
    expect(
      reglagesSchema.safeParse({ ...REGLAGES_PAR_DEFAUT, plafondCentimes: 6000 }).success,
    ).toBe(true);
  });
  it("papier pris dans la liste, paiement dans deux choix", () => {
    expect(PAPIERS.length).toBeGreaterThan(1);
    expect(reglagesSchema.safeParse({ ...REGLAGES_PAR_DEFAUT, papier: "A0" }).success).toBe(false);
    expect(reglagesSchema.safeParse({ ...REGLAGES_PAR_DEFAUT, paiement: "cheque" }).success).toBe(
      false,
    );
  });
  it("défaut : crédits API, plafond 60 $", () => {
    expect(REGLAGES_PAR_DEFAUT.paiement).toBe("credits_api");
    expect(REGLAGES_PAR_DEFAUT.plafondCentimes).toBe(6000);
  });
});

describe("dépôt des réglages", () => {
  it("fichier absent : valeurs par défaut", async () => {
    const r = await lireReglages();
    expect(r).toMatchObject({ etat: "defaut", valeur: REGLAGES_PAR_DEFAUT });
  });
  it("enregistre puis relit, la version augmente", async () => {
    const a = await enregistrerReglages({ ...REGLAGES_PAR_DEFAUT, plafondCentimes: 4500 }, 0);
    expect(a).toMatchObject({ ok: true });
    const r = await lireReglages();
    expect(r).toMatchObject({ etat: "ok" });
    if (r.etat === "ok") {
      expect(r.valeur.plafondCentimes).toBe(4500);
      expect(r.valeur.version).toBe(1);
    }
  });
  it("version périmée refusée, rien d'écrasé", async () => {
    const b = await enregistrerReglages({ ...REGLAGES_PAR_DEFAUT, plafondCentimes: 9000 }, 0);
    expect(b).toMatchObject({ ok: false, code: "conflit" });
    const r = await lireReglages();
    if (r.etat === "ok") expect(r.valeur.plafondCentimes).toBe(4500);
  });
  it("saisie invalide refusée avec une phrase française, pas une erreur brute", async () => {
    const r = await enregistrerReglages({ ...REGLAGES_PAR_DEFAUT, plafondCentimes: 7.5 }, 1);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/plafond/i);
  });
});
