import { describe, expect, it } from "vitest";
import { COMMANDE_CONNEXION, decrireConnexion } from "./connexion";

const MAINTENANT = Date.parse("2026-12-19T12:00:00Z");

describe("decrireConnexion", () => {
  it("connexion bonne avec date d'expiration lointaine", () => {
    const d = decrireConnexion({ ok: true, expireLe: "2027-03-01T00:00:00Z" }, MAINTENANT);
    expect(d.ton).toBe("succes");
    expect(d.texte).toMatch(/1(er)? mars 2027/);
  });
  it("expire bientôt : alerte avec le nombre de jours", () => {
    const d = decrireConnexion({ ok: true, expireLe: "2026-12-25T12:00:00Z" }, MAINTENANT);
    expect(d.ton).toBe("alerte");
    expect(d.texte).toMatch(/6 jours/);
  });
  it("expire dans moins d'un jour : « expire aujourd'hui », jamais « dans 0 jour »", () => {
    const d = decrireConnexion({ ok: true, expireLe: "2026-12-19T20:00:00Z" }, MAINTENANT);
    expect(d.texte).toMatch(/expire aujourd'hui/);
    expect(d.texte).not.toMatch(/0 jour/);
  });
  it("déjà expirée : refus", () => {
    expect(decrireConnexion({ ok: true, expireLe: "2026-12-01T00:00:00Z" }, MAINTENANT).ton).toBe(
      "danger",
    );
  });
  it("pas de date : le dit, sans inventer", () => {
    expect(decrireConnexion({ ok: true, expireLe: null }, MAINTENANT).texte).toMatch(
      /date d'expiration.*inconnue|non mesuré/i,
    );
  });
  it("échec : seulement le message français fermé, jamais d'hôte ni de chemin", () => {
    const d = decrireConnexion(
      { ok: false, code: "hors_ligne", message: "GitHub est injoignable." },
      MAINTENANT,
    );
    expect(d.ton).toBe("danger");
    expect(d.texte).not.toMatch(/https?:|\/|\\/);
  });
  it("jamais testée : « non fait »", () => {
    expect(decrireConnexion(null, MAINTENANT).texte).toMatch(/non fait/i);
  });
  it("la commande du terminal est indiquée, sans valeur secrète", () => {
    expect(COMMANDE_CONNEXION).toMatch(/connexion:github/);
    expect(COMMANDE_CONNEXION).not.toMatch(/ghp_|github_pat_|sk-/);
  });
});

describe("cas limites de la date", () => {
  it("date illisible : le dit", () => {
    expect(decrireConnexion({ ok: true, expireLe: "pas une date" }, MAINTENANT).texte).toMatch(
      /illisible/,
    );
  });
  it("un seul jour : singulier", () => {
    expect(
      decrireConnexion({ ok: true, expireLe: "2026-12-20T12:00:01Z" }, MAINTENANT).texte,
    ).toMatch(/dans 1 jour /);
  });
});
