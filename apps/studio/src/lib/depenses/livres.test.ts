import { beforeEach, describe, expect, it, vi } from "vitest";
import { EXEMPLES, enCours } from "../../../../../packages/shared/src/console/exemples";

vi.mock("server-only", () => ({}));
const listerLivres = vi.fn();
vi.mock("../source", () => ({ source: () => ({ listerLivres }) }));

import { chargerLivres } from "./livres";

const base = { lueLe: "2026-12-19T10:00:00.000Z", depuisCache: false };

beforeEach(() => {
  listerLivres.mockReset();
  delete process.env.BOOKFORGE_CONSOLE_SOURCE;
  delete process.env.BOOKFORGE_EXEMPLES_NON_LUS;
});

describe("chargerLivres", () => {
  it("transmet les livres non lus avec leur raison", async () => {
    listerLivres.mockResolvedValue({
      ok: true,
      valeur: [enCours],
      problemes: [{ livre: "ex-casse", code: "reponse_invalide", message: "illisible" }],
      ...base,
    });
    const r = await chargerLivres();
    expect(r.ok && r.nonLus).toEqual([{ livre: "ex-casse", raison: "illisible" }]);
    expect(r.ok && r.livres).toHaveLength(1);
  });
  it("limite_atteinte n'est PAS une coupure d'internet", async () => {
    listerLivres.mockResolvedValue({
      ok: true,
      valeur: [enCours],
      alerte: "limite_atteinte",
      ...base,
    });
    const r = await chargerLivres();
    expect(r.ok && r.limiteAtteinte).toBe(true);
    expect(r.ok && r.horsLigne).toBe(false);
  });
  it("hors_ligne est une coupure", async () => {
    listerLivres.mockResolvedValue({
      ok: true,
      valeur: [],
      alerte: "hors_ligne",
      ...base,
    });
    const r = await chargerLivres();
    expect(r.ok && r.horsLigne).toBe(true);
    expect(r.ok && r.limiteAtteinte).toBe(false);
  });
  it("un échec de la source donne un message, jamais une exception", async () => {
    listerLivres.mockRejectedValue(new Error("boom /home/x"));
    const r = await chargerLivres();
    expect(!r.ok && r.message).not.toContain("boom");
  });
  it("source factice : les exemples passent par lib/source, sans appeler GitHub", async () => {
    process.env.BOOKFORGE_CONSOLE_SOURCE = "exemples";
    process.env.BOOKFORGE_EXEMPLES_NON_LUS = "ex-casse";
    const r = await chargerLivres();
    expect(r.ok && r.livres).toHaveLength(EXEMPLES.length);
    expect(r.ok && r.nonLus.map((x) => x.livre)).toEqual(["ex-casse"]);
    expect(listerLivres).not.toHaveBeenCalled();
  });
});
