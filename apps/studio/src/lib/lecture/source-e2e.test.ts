import { describe, expect, it } from "vitest";
import { creerSourceE2E, TEXTES_E2E } from "./source-e2e";

const PROD = { NODE_ENV: "production" } as NodeJS.ProcessEnv;

describe("source factice des tests d'interface", () => {
  it("refuse de se construire en production sans BOOKFORGE_E2E=1", () => {
    expect(() => creerSourceE2E(PROD)).toThrow();
    expect(() => creerSourceE2E({ ...PROD, BOOKFORGE_E2E: "1" })).not.toThrow();
  });
  it("sert deux livres valides et le texte de chaque chapitre écrit", async () => {
    const s = creerSourceE2E({ NODE_ENV: "test" });
    const l = await s.listerLivres();
    expect(l.ok && l.valeur.map((x) => x.id)).toEqual(["ex-termine", "ex-en-cours", "ex-cache"]);
    const t = await s.lireTexte("ex-termine", { nature: "chapitre", cle: "0" });
    expect(t.ok && t.valeur.texte).toBe(TEXTES_E2E["0"]);
    expect((await s.lireTexte("ex-termine", { nature: "chapitre", cle: "9" })).ok).toBe(false);
    expect((await s.lireTexte("ex-en-cours", { nature: "chapitre", cle: "1" })).ok).toBe(false);
    expect((await s.lireLivre("nulle-part")).ok).toBe(false);
    const cache = await s.lireLivre("ex-cache");
    expect(cache.ok && cache.depuisCache).toBe(true);
    const texteCache = await s.lireTexte("ex-cache", { nature: "chapitre", cle: "0" });
    expect(texteCache.ok && texteCache.depuisCache).toBe(true);
  });
  it("accepte une commande une fois, la rend « déjà envoyée » ensuite, refuse l'empreinte périmée", async () => {
    const s = creerSourceE2E({ NODE_ENV: "test" });
    const t = await s.lireTexte("ex-termine", { nature: "chapitre", cle: "2" });
    if (!t.ok) throw new Error("texte");
    const cmd = {
      version: 1,
      id: "cmd-0001",
      livre: "ex-termine",
      type: "refaire_chapitre",
      chapitre: 2,
      remarque: "Plus court.",
      empreinte: t.valeur.empreinte,
    };
    expect(await s.envoyer(cmd)).toEqual({ statut: "envoyee", id: "cmd-0001" });
    expect(await s.envoyer(cmd)).toMatchObject({ statut: "deja_envoyee", id: "cmd-0001" });
    expect(await s.verifierEnvoi("cmd-0001")).toMatchObject({ id: "cmd-0001" });
    const vieille = await s.envoyer({ ...cmd, id: "cmd-0002", empreinte: "f".repeat(64) });
    expect(vieille).toMatchObject({ statut: "refusee" });
    expect(await s.envoyer({ rien: 1 })).toEqual({
      statut: "refusee",
      raison: "Commande invalide.",
    });
    expect(await s.verifierEnvoi("cmd-9")).toMatchObject({ statut: "refusee" });
    expect((await s.testerConnexion()).ok).toBe(true);
  });
});
