import { describe, expect, it } from "vitest";
import {
  Intentions,
  datePourEcran,
  messageDonneeAncienne,
  resoudreEnvoi,
  type EnvoiLangue,
} from "./suivi";

function fabrique(): () => string {
  let n = 0;
  return () => `cmd-${++n}`;
}

describe("Intentions : un identifiant par intention", () => {
  it("double clic : la même intention garde le même identifiant", () => {
    const i = new Intentions(fabrique());
    expect(i.idPour("ajout:de")).toBe(i.idPour("ajout:de"));
  });
  it("deux envois identiques successifs APRÈS une issue : deux identifiants", () => {
    const i = new Intentions(fabrique());
    const premier = i.idPour("ajout:de");
    i.oublier("ajout:de");
    expect(i.idPour("ajout:de")).not.toBe(premier);
  });
  it("une intention par ensemble ou par mise à jour : l'une n'efface pas l'autre", () => {
    const i = new Intentions(fabrique());
    const a = i.idPour("ajout:de");
    const b = i.idPour("maj:no");
    expect(a).not.toBe(b);
    i.oublier("ajout:de");
    expect(i.idPour("maj:no")).toBe(b);
  });
  it("oublier une intention inconnue ne fait rien", () => {
    const i = new Intentions(fabrique());
    expect(() => i.oublier("rien")).not.toThrow();
  });
  it("fabrique par défaut : forme cmd-<uuid>", () => {
    expect(new Intentions().idPour("x")).toMatch(/^cmd-[0-9a-f-]{36}$/);
  });
});

describe("resoudreEnvoi : lire commandesTraitees", () => {
  const attente: EnvoiLangue = { etat: "attente", id: "cmd-1", incertaine: false };
  it("absente : reste en attente, intention gardée", () => {
    expect(resoudreEnvoi(attente, {})).toEqual({ envoi: attente, definitive: false });
  });
  it("acceptée : état accepté, issue définitive", () => {
    const r = resoudreEnvoi(attente, {
      commandesTraitees: [{ id: "cmd-1", resultat: "acceptee", raison: null }],
    });
    expect(r).toEqual({ envoi: { etat: "acceptee" }, definitive: true });
  });
  it("refusée avec sa raison : issue définitive", () => {
    const r = resoudreEnvoi(attente, {
      commandesTraitees: [{ id: "cmd-1", resultat: "refusee", raison: "Trop cher." }],
    });
    expect(r).toEqual({ envoi: { etat: "refuse", raison: "Trop cher." }, definitive: true });
  });
  it("autre état que l'attente : inchangé", () => {
    const repos: EnvoiLangue = { etat: "repos" };
    expect(resoudreEnvoi(repos, {})).toEqual({ envoi: repos, definitive: false });
  });
});

describe("date de la donnée ancienne (règle 11)", () => {
  it("donne la date ET l'heure, même un autre jour", () => {
    const t = datePourEcran("2026-12-01T14:05:00Z");
    expect(t).toMatch(/2026/);
    expect(t).toMatch(/décembre/);
    expect(t).toMatch(/\d{2}:\d{2}/);
  });
  it("date illisible : jamais d'exception ni « Invalid Date »", () => {
    expect(datePourEcran("n'importe quoi")).toBe("date inconnue");
  });
  it("cache en ligne : GitHub injoignable, pas « Pas d'internet »", () => {
    const m = messageDonneeAncienne("2026-12-01T14:05:00Z", {
      depuisCache: true,
      horsLigne: false,
    });
    expect(m.titre).toBe("GitHub injoignable");
    expect(m.derniere).toMatch(/décembre/);
  });
  it("réseau de l'utilisateur coupé : « Pas d'internet »", () => {
    const m = messageDonneeAncienne("2026-12-01T14:05:00Z", {
      depuisCache: false,
      horsLigne: true,
    });
    expect(m.titre).toBe("Pas d'internet");
  });
});

describe("empreinte périmée : la phrase fermée, pas un mot", () => {
  it("une raison contenant « relis » sans être une péremption n'est pas prise pour une péremption", async () => {
    const { estEmpreintePerimee } = await import("../lecture/issue");
    expect(estEmpreintePerimee("Relis ta demande : le plafond est trop haut.")).toBe(false);
    expect(estEmpreintePerimee("Le texte a changé depuis ta lecture.")).toBe(true);
  });
});
