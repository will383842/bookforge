import { afterEach, describe, expect, it, vi } from "vitest";
import { termine, brouillon } from "../../../../../packages/shared/src/console/exemples";

vi.mock("server-only", () => ({}));
const lireLivre = vi.fn();
const lireTexte = vi.fn();
vi.mock("../source", () => ({ source: () => ({ lireLivre, lireTexte }) }));
const lireLivreExemples = vi.fn();
vi.mock("../livres/serveur", () => ({ sourceConsole: () => ({ lireLivre: lireLivreExemples }) }));

import { oublierIssuesDeTest, poserIssueDeTest } from "./issues-test";
import { chargerDemande, chargerEtat, urlCouverture, urlSchema } from "./donnees";

afterEach(() => {
  vi.unstubAllEnvs();
  lireLivre.mockReset();
  lireTexte.mockReset();
  lireLivreExemples.mockReset();
  oublierIssuesDeTest();
});

describe("chargerEtat", () => {
  it("un ancien livre n'est pas lu sur GitHub", async () => {
    expect(await chargerEtat("cm1abcdefghijklmnopqrstuv")).toEqual({ statut: "ancien" });
    expect(lireLivre).not.toHaveBeenCalled();
  });
  it("un identifiant douteux est refusé avant tout appel", async () => {
    const r = await chargerEtat("../x");
    expect(r).toMatchObject({ statut: "erreur", code: "identifiant" });
    expect(lireLivre).not.toHaveBeenCalled();
  });
  it("lit par la source : état, date, cache", async () => {
    lireLivre.mockResolvedValue({
      ok: true,
      valeur: termine,
      lueLe: "2026-01-01T10:00:00Z",
      depuisCache: true,
      alerte: "hors_ligne",
    });
    expect(await chargerEtat("ex-termine")).toMatchObject({
      statut: "ok",
      lueLe: "2026-01-01T10:00:00Z",
      depuisCache: true,
      horsLigne: true,
    });
  });
  it("lecture sans alerte : en ligne", async () => {
    lireLivre.mockResolvedValue({ ok: true, valeur: termine, lueLe: "x", depuisCache: false });
    expect(await chargerEtat("ex-termine")).toMatchObject({ horsLigne: false });
  });
  it("une erreur de la source garde sa phrase française, sans détail", async () => {
    lireLivre.mockResolvedValue({ ok: false, code: "jeton_absent", message: "Aucune clé." });
    expect(await chargerEtat("ex-termine")).toEqual({
      statut: "erreur",
      code: "jeton_absent",
      message: "Aucune clé.",
    });
  });
  it("mode exemples : passe par l'unique source factice, jamais par GitHub", async () => {
    vi.stubEnv("BOOKFORGE_CONSOLE_SOURCE", "exemples");
    vi.stubEnv("NODE_ENV", "test");
    lireLivreExemples.mockResolvedValueOnce({
      ok: true,
      valeur: termine,
      lueLe: "x",
      depuisCache: false,
    });
    expect(await chargerEtat("ex-termine")).toMatchObject({
      statut: "ok",
      horsLigne: false,
      lueLe: null,
    });
    lireLivreExemples.mockResolvedValueOnce({
      ok: false,
      code: "introuvable",
      message: "Introuvable.",
    });
    expect(await chargerEtat("ex-inconnu")).toMatchObject({
      statut: "erreur",
      code: "introuvable",
    });
    expect(lireLivre).not.toHaveBeenCalled();
  });
  it("mode exemples : les issues posées par le test sont visibles dans l'état", async () => {
    vi.stubEnv("BOOKFORGE_CONSOLE_SOURCE", "exemples");
    vi.stubEnv("NODE_ENV", "test");
    lireLivreExemples.mockResolvedValue({
      ok: true,
      valeur: termine,
      lueLe: "x",
      depuisCache: false,
    });
    poserIssueDeTest("ex-termine", {
      id: "cmd-z",
      resultat: "acceptee",
      raison: null,
      le: "2026-12-19T10:00:00.000Z",
    });
    const r = await chargerEtat("ex-termine");
    expect(r.statut === "ok" && r.etat.commandesTraitees.some((c) => c.id === "cmd-z")).toBe(true);
  });
});

describe("chargerDemande", () => {
  it("pas de demande écrite : absente", async () => {
    expect(await chargerDemande({ ...termine, demandeImage: null })).toEqual({ statut: "absente" });
  });
  it("lit le texte tel quel et en tire les dimensions", async () => {
    lireTexte.mockResolvedValue({
      ok: true,
      valeur: { texte: "Format : 3900 × 2850 px\nÉté « ok »", empreinte: "a".repeat(64) },
    });
    const r = await chargerDemande(termine);
    expect(r).toEqual({
      statut: "ok",
      texte: "Format : 3900 × 2850 px\nÉté « ok »",
      cotes: { largeurPx: 3900, hauteurPx: 2850 },
    });
    expect(lireTexte).toHaveBeenCalledWith("ex-termine", {
      nature: "demande_image",
      cle: "demande",
    });
  });
  it("texte sans dimensions : cotes nulles, jamais 0", async () => {
    lireTexte.mockResolvedValue({
      ok: true,
      valeur: { texte: "Sobre.", empreinte: "a".repeat(64) },
    });
    expect(await chargerDemande(termine)).toMatchObject({ statut: "ok", cotes: null });
  });
  it("erreur de la source : phrase française", async () => {
    lireTexte.mockResolvedValue({ ok: false, code: "hors_ligne", message: "Injoignable." });
    expect(await chargerDemande(termine)).toEqual({ statut: "erreur", message: "Injoignable." });
  });
  it("mode exemples : demande fictive avec dimensions", async () => {
    vi.stubEnv("BOOKFORGE_CONSOLE_SOURCE", "exemples");
    vi.stubEnv("NODE_ENV", "test");
    const r = await chargerDemande(termine);
    expect(r).toMatchObject({ statut: "ok", cotes: { largeurPx: 3900, hauteurPx: 2850 } });
    expect(lireTexte).not.toHaveBeenCalled();
    expect(await chargerDemande(brouillon)).toEqual({ statut: "absente" });
  });
});

describe("adresses d'images", () => {
  it("passent par /lecture avec une nature et une clé, jamais un chemin", () => {
    expect(urlSchema("ex-termine", "sch-001")).toBe(
      "/lecture?livre=ex-termine&nature=schema&cle=sch-001",
    );
    expect(urlCouverture("ex-termine")).toBe(
      "/lecture?livre=ex-termine&nature=couverture&cle=face",
    );
  });
  it("mode exemples : routes d'exemple", () => {
    vi.stubEnv("BOOKFORGE_CONSOLE_SOURCE", "exemples");
    vi.stubEnv("NODE_ENV", "test");
    expect(urlSchema("ex-termine", "sch-001")).toBe("/livre/ex-termine/schemas/exemple/sch-001");
    expect(urlCouverture("ex-termine")).toBe("/livre/ex-termine/schemas/exemple/couverture");
  });
});
