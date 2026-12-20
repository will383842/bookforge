import { describe, expect, it } from "vitest";
import { lireBaseLocale, MESSAGE_LECTURE_SEULE, refuserEcritureAncienne } from "./local";

describe("lecture de la base locale (anciens livres)", () => {
  it("rend les lignes lues, et dit « vide » pour une liste vide", async () => {
    expect(await lireBaseLocale(async () => [1, 2])).toEqual({
      ok: true,
      valeur: [1, 2],
      vide: false,
    });
    expect(await lireBaseLocale(async () => [])).toEqual({ ok: true, valeur: [], vide: true });
  });
  it("base éteinte : message simple, aucune erreur brute (ni hôte, ni chemin, ni code)", async () => {
    const r = await lireBaseLocale(async () => {
      throw new Error("connect ECONNREFUSED 127.0.0.1:1 at /home/x/node_modules/pg/lib.js");
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.code).toBe("base_eteinte");
    expect(r.message).not.toMatch(/ECONNREFUSED|127\.0|node_modules|\/home|Error/);
    expect(r.message).toMatch(/base/i);
  });
  it("base qui ne répond pas : abandon après le délai, même message", async () => {
    const r = await lireBaseLocale(() => new Promise<number[]>(() => undefined), 20);
    expect(r).toMatchObject({ ok: false, code: "base_eteinte" });
  });
});

describe("refus d'écriture sur les anciens livres", () => {
  it("dit que c'est en lecture seule et où lancer un livre", () => {
    const r = refuserEcritureAncienne();
    expect(r.erreur).toBe(MESSAGE_LECTURE_SEULE);
    expect(MESSAGE_LECTURE_SEULE).toMatch(/lecture seule/);
    expect(MESSAGE_LECTURE_SEULE).toMatch(/Nouveau livre/);
    expect("message" in r).toBe(false);
  });
});
