import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  PAPIERS,
  REGLAGES_PAR_DEFAUT,
  enregistrerReglages,
  lireReglages,
  reglagesSchema,
  type Reglages,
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
  it("papier : les clés du moteur (poche 11 × 18 cm, 5x8, 5.5x8.5, 6x9), et rien d'autre", () => {
    expect([...PAPIERS]).toEqual(["4.33x7.09", "5x8", "5.5x8.5", "6x9"]);
  });
  it("un ancien fichier (libellé en cm) est relu avec la clé la plus proche, sans être mis de côté", () => {
    const vieux = { ...REGLAGES_PAR_DEFAUT, papier: "15,24 x 22,86 cm" };
    const r = reglagesSchema.safeParse(vieux);
    expect(r.success && r.data.papier).toBe("6x9");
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

describe("cas limites", () => {
  it("phrases françaises pour chaque champ refusé", async () => {
    const v = (await lireReglages()).valeur.version;
    const base = { ...REGLAGES_PAR_DEFAUT };
    const cas: [Partial<Reglages>, RegExp][] = [
      [{ emailAlerte: "pas une adresse" }, /e-mail/i],
      [{ papier: "A0" as never }, /papier/i],
      [{ paiement: "cheque" as never }, /paiement/i],
      [{ auteurNom: "x".repeat(300) }, /nom saisi.*300.*200/i],
      [{ emailAlerte: `${"a".repeat(250)}@x.fr` }, /e-mail.*255.*200/i],
    ];
    for (const [changement, motif] of cas) {
      const r = await enregistrerReglages({ ...base, ...changement }, v);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.code).toBe("invalide");
        expect(r.message).toMatch(motif);
      }
    }
  });

  it("fichier illisible : valeurs par défaut affichées, fichier mis de côté, rien d'effacé", async () => {
    const { writeFileSync, readdirSync } = await import("node:fs");
    writeFileSync(join(dossier, "reglages", "console.json"), "{pas du json");
    const r = await lireReglages();
    expect(r.etat).toBe("abime");
    expect(r.valeur).toEqual(REGLAGES_PAR_DEFAUT);
    expect(readdirSync(join(dossier, "reglages")).some((f) => f.includes("abime"))).toBe(true);
  });
});

describe("conflit et valeur rendue (3.8i points 3 et 6)", () => {
  it("le conflit dit la vérité et rend la version actuelle, sans promettre que la saisie reste après rechargement", async () => {
    const v = (await lireReglages()).valeur.version;
    await enregistrerReglages({ ...REGLAGES_PAR_DEFAUT, plafondCentimes: 5000 }, v);
    const r = await enregistrerReglages({ ...REGLAGES_PAR_DEFAUT, plafondCentimes: 9000 }, v);
    expect(r.ok).toBe(false);
    if (!r.ok && r.code === "conflit") {
      expect(r.message).not.toMatch(/recharge/i);
      expect(r.message).toMatch(/ailleurs/i);
      expect(r.actuel.plafondCentimes).toBe(5000);
      expect(r.actuel.version).toBe(v + 1);
    } else throw new Error("conflit attendu");
  });
});

describe("fichier de réglages illisible pour le moment", () => {
  it("n'est jamais pris pour « valeurs de départ », ni écrasé", async () => {
    const avant = process.env.BOOKFORGE_CONSOLE_DIR;
    const autre = mkdtempSync(join(tmpdir(), "bf-reglages-illisible-"));
    process.env.BOOKFORGE_CONSOLE_DIR = autre;
    try {
      // Un dossier à la place du fichier : la lecture échoue autrement que par « absent ».
      mkdirSync(join(autre, "reglages", "console.json"), { recursive: true });
      await expect(lireReglages()).rejects.toThrow();
      await expect(enregistrerReglages(REGLAGES_PAR_DEFAUT, 0)).rejects.toThrow();
    } finally {
      process.env.BOOKFORGE_CONSOLE_DIR = avant;
      rmSync(autre, { recursive: true, force: true });
    }
  });
});
