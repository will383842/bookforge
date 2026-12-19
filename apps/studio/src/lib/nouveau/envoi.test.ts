import { describe, expect, it } from "vitest";
import { brouillonVide } from "./brouillon";
import { TAILLE_MAX_KEEPALIVE, corpsDepart, demandeLocale, reponsesDe, sansRefuses } from "./envoi";

const b = { ...brouillonVide("b-test0001", "2026-12-19T10:00:00.000Z", "c-test0001"), titre: "A" };

describe("envoi des réponses", () => {
  it("« garder mon texte » renvoie TOUTES les réponses, jamais l'identité du brouillon", () => {
    const lot = reponsesDe(b);
    expect(lot.titre).toBe("A");
    expect(lot.plafondCentimes).toBe(6000);
    expect(lot.histoires).toEqual([]);
    for (const interdit of ["id", "idCommande", "version", "schema", "creeLe", "modifieLe"]) {
      expect(Object.keys(lot)).not.toContain(interdit);
    }
  });

  it("retire d'un lot les réponses refusées, pour ne pas les renvoyer sans fin", () => {
    expect(sansRefuses({ titre: "A", longueur: -5 }, { longueur: "Longueur : refusée" })).toEqual({
      titre: "A",
    });
  });

  it("le corps envoyé au départ de la page porte l'identifiant, la version et le lot", () => {
    const corps = corpsDepart("b-test0001", 3, { titre: "A" });
    expect(corps).not.toBeNull();
    expect(JSON.parse(corps ?? "")).toEqual({
      id: "b-test0001",
      version: 3,
      reponses: { titre: "A" },
    });
  });

  it("un lot trop gros pour un envoi de départ n'est pas envoyé (l'alerte prend le relais)", () => {
    const gros = { sujet: "x".repeat(TAILLE_MAX_KEEPALIVE) };
    expect(corpsDepart("b-test0001", 3, gros)).toBeNull();
  });

  it("n'accepte une demande d'enregistrement que du même site", () => {
    const h = (o: Record<string, string>) => new Headers(o);
    expect(demandeLocale(h({ host: "127.0.0.1:4782", origin: "http://127.0.0.1:4782" }))).toBe(
      true,
    );
    expect(demandeLocale(h({ host: "127.0.0.1:4782" }))).toBe(true);
    expect(demandeLocale(h({ host: "127.0.0.1:4782", origin: "http://evil.example" }))).toBe(false);
    expect(demandeLocale(h({ host: "127.0.0.1:4782", "sec-fetch-site": "cross-site" }))).toBe(
      false,
    );
    expect(demandeLocale(h({ host: "127.0.0.1:4782", origin: "null" }))).toBe(false);
  });
});
