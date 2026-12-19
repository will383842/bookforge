import { describe, expect, it } from "vitest";
import { lireEtat, type Commande } from "@bookforge/shared";
import { EXEMPLES } from "../../../../../packages/shared/src/console/exemples";
import {
  choisirSource,
  creerSourceDeTest,
  creerSourceExemples,
  PLAFOND_MAXIMAL_FACTICE_CENTIMES,
} from "./index";

const emp = (c: string) => c.repeat(64).slice(0, 64);
const base = { version: 1 as const, livre: "ex-accord-debut" };

describe("source d'exemples", () => {
  it("liste les douze exemples valides", async () => {
    const r = await creerSourceExemples().listerLivres();
    expect(r.ok && r.valeur.length).toBeGreaterThanOrEqual(12);
    if (r.ok) for (const e of r.valeur) expect(lireEtat(e).statut).toBe("valide");
  });

  it("lit un livre, refuse un livre inconnu avec un code, pas une exception", async () => {
    const s = creerSourceExemples();
    expect((await s.lireLivre("ex-termine")).ok).toBe(true);
    const r = await s.lireLivre("ex-inconnu");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("introuvable");
  });

  it("un livre illisible est signalé, les autres restent", async () => {
    const s = creerSourceExemples({ illisibles: [{ id: "ex-abime" }] });
    expect(s.listerIllisibles()).toEqual([{ id: "ex-abime" }]);
    const r = await s.lireLivre("ex-abime");
    expect(r.ok).toBe(false);
    expect((await s.listerLivres()).ok).toBe(true);
  });

  it("rend le texte d'un chapitre et d'une partie, avec l'empreinte de l'état", async () => {
    const s = creerSourceExemples();
    const c = await s.lireTexte("ex-accord-debut", { nature: "chapitre", cle: "1" });
    expect(c.ok && c.valeur.empreinte).toBe(emp("2"));
    const p = await s.lireTexte("ex-accord-sommaire", { nature: "partie", cle: "promesse" });
    expect(p.ok && p.valeur.texte).toContain("# ");
    const vide = await s.lireTexte("ex-en-cours", { nature: "chapitre", cle: "2" });
    expect(vide.ok).toBe(false);
  });

  it("accepte un accord à jour et le note une seule fois (même identifiant)", async () => {
    const s = creerSourceExemples();
    const cmd: Commande = {
      ...base,
      id: "cmd-aaa",
      type: "accord",
      accord: "debut",
      decision: "continuer",
      empreinte: emp("a"),
    };
    expect((await s.envoyer(cmd)).statut).toBe("envoyee");
    expect((await s.envoyer(cmd)).statut).toBe("deja_envoyee");
    expect(s.commandesRecues()).toHaveLength(1);
    expect((await s.verifierEnvoi("cmd-aaa")).statut).toBe("envoyee");
  });

  it("refuse une empreinte périmée, avec sa raison", async () => {
    const r = await creerSourceExemples().envoyer({
      ...base,
      id: "cmd-bbb",
      type: "accord",
      accord: "debut",
      decision: "continuer",
      empreinte: emp("f"),
    });
    expect(r).toMatchObject({ statut: "refusee" });
    if (r.statut === "refusee") expect(r.raison).toMatch(/texte a changé/);
  });

  it("refuse une commande invalide, un livre inconnu et un état incompatible", async () => {
    const s = creerSourceExemples();
    expect((await s.envoyer({ nimporte: "quoi" })).statut).toBe("refusee");
    expect(
      (await s.envoyer({ version: 1, id: "cmd-ccc", livre: "ex-nul", type: "arreter" })).statut,
    ).toBe("refusee");
    expect(
      (await s.envoyer({ version: 1, id: "cmd-ddd", livre: "ex-termine", type: "arreter" })).statut,
    ).toBe("refusee");
  });

  it("refuse un plafond trop haut, avec la raison du moteur", async () => {
    const r = await creerSourceExemples().envoyer({
      version: 1,
      id: "cmd-eee",
      livre: "ex-en-cours",
      type: "changer_plafond",
      plafondCentimes: PLAFOND_MAXIMAL_FACTICE_CENTIMES + 1,
    });
    expect(r.statut).toBe("refusee");
  });

  it("n'écrit jamais dans les exemples partagés", async () => {
    const avant = JSON.stringify(EXEMPLES);
    const s = creerSourceExemples();
    await s.envoyer({ version: 1, id: "cmd-fff", livre: "ex-en-cours", type: "arreter" });
    expect(JSON.stringify(EXEMPLES)).toBe(avant);
  });
});

describe("texte qui change au premier envoi", () => {
  const cmd = (id: string) =>
    ({
      version: 1,
      id,
      livre: "ex-accord-debut",
      type: "accord",
      accord: "debut",
      decision: "continuer",
      empreinte: emp("a"),
    }) as const;
  it("refuse la première réponse (périmée), puis sert la nouvelle version", async () => {
    const s = creerSourceExemples({ changeAuPremierEnvoi: ["ex-accord-debut"] });
    expect((await s.envoyer(cmd("cmd-p-1"))).statut).toBe("refusee");
    const apres = await s.lireLivre("ex-accord-debut");
    const neuve = apres.ok ? (apres.valeur.accordAttendu?.empreinte ?? "") : "";
    expect(neuve).not.toBe(emp("a"));
    expect((await s.envoyer({ ...cmd("cmd-p-2"), empreinte: neuve })).statut).toBe("envoyee");
  });
  it("la liste montre la version courante", async () => {
    const s = creerSourceExemples({ changeAuPremierEnvoi: ["ex-accord-debut"] });
    await s.envoyer(cmd("cmd-p-3"));
    const r = await s.listerLivres();
    const l = r.ok ? r.valeur.find((x) => x.id === "ex-accord-debut") : undefined;
    expect(l?.accordAttendu?.empreinte).not.toBe(emp("a"));
  });
  it("les livres de test valident tous le contrat", async () => {
    const r = await creerSourceDeTest().listerLivres();
    expect(r.ok && r.valeur.every((e) => lireEtat(e).statut === "valide")).toBe(true);
  });
});

describe("choix de la source", () => {
  it("github par défaut", () => {
    expect(choisirSource({})).toBe("github");
    expect(choisirSource({ NODE_ENV: "production" })).toBe("github");
  });
  it("exemples seulement si demandé", () => {
    expect(choisirSource({ BOOKFORGE_CONSOLE_SOURCE: "exemples" })).toBe("exemples");
    expect(choisirSource({ BOOKFORGE_CONSOLE_SOURCE: "exemples", NODE_ENV: "test" })).toBe(
      "exemples",
    );
  });
  it("refusée en production sauf BOOKFORGE_E2E=1", () => {
    const env = { BOOKFORGE_CONSOLE_SOURCE: "exemples", NODE_ENV: "production" };
    expect(() => choisirSource(env)).toThrow();
    expect(choisirSource({ ...env, BOOKFORGE_E2E: "1" })).toBe("exemples");
    expect(() => choisirSource({ ...env, BOOKFORGE_E2E: "oui" })).toThrow();
  });
});

describe("fiche Amazon fictive (3.8h)", () => {
  it("sert une fiche lisible en français et en anglais, rien pour une autre langue", async () => {
    const src = creerSourceExemples();
    const fr = await src.lireTexte("ex-termine", { nature: "fiche", cle: "amazon" });
    expect(fr.ok && fr.valeur.texte).toContain("## Titre\nTenir un petit potager");
    const en = await src.lireTexte("ex-termine", { nature: "fiche", cle: "en" });
    expect(en.ok).toBe(true);
    const de = await src.lireTexte("ex-termine", { nature: "fiche", cle: "de" });
    expect(de.ok).toBe(false);
  });
});

describe("renvoi (source factice)", () => {
  it("n'a jamais de commande incertaine : tout renvoi est refusé, rien n'est enregistré", async () => {
    const src = creerSourceExemples();
    const r = await src.renvoyer({
      version: 1,
      id: "cmd-0099",
      livre: "ex-en-cours",
      type: "arreter",
    });
    expect(r.statut).toBe("refusee");
    expect(src.commandesRecues()).toHaveLength(0);
  });
});
