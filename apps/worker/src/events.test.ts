import { describe, expect, it } from "vitest";
import { buildProgressEvent, traiterMessageDeProgression } from "./events";

function harnais(): {
  diffuses: unknown[];
  avertis: string[];
  diffuser: (e: unknown) => void;
  journal: { warn: (data: object, message: string) => void };
} {
  const diffuses: unknown[] = [];
  const avertis: string[] = [];
  return {
    diffuses,
    avertis,
    diffuser: (e) => diffuses.push(e),
    journal: { warn: (_data, message) => avertis.push(message) },
  };
}

describe("traiterMessageDeProgression — la frontière du canal Redis", () => {
  /**
   * LE TEST QUI TUAIT. `redis-cli PUBLISH bookforge:progress "{"` a fait mourir le worker
   * en production locale le 2026-08-09 : SyntaxError non rattrapée dans le listener ioredis,
   * port 4781 fermé, aucune trace. Ce test échoue sur la version d'avant (le `JSON.parse`
   * hors du `try`) — c'est sa seule raison d'exister.
   */
  it("SURVIT à un message qui n'est pas du JSON, le journalise, ne diffuse rien", () => {
    const h = harnais();
    expect(() => traiterMessageDeProgression("{", h.diffuser, h.journal)).not.toThrow();
    expect(h.diffuses).toEqual([]);
    expect(h.avertis).toHaveLength(1);
    expect(h.avertis[0]).toContain("illisible");
  });

  it("survit à du JSON valide au mauvais schéma, et le distingue du non-JSON", () => {
    const h = harnais();
    traiterMessageDeProgression(JSON.stringify({ nimporte: "quoi" }), h.diffuser, h.journal);
    expect(h.diffuses).toEqual([]);
    // Deux pannes différentes, deux messages différents : « illisible » oriente vers un
    // émetteur cassé, « invalide » vers un schéma qui a divergé entre worker et émetteur.
    expect(h.avertis[0]).toContain("invalide");
  });

  it("diffuse un événement valide, tel quel", () => {
    const h = harnais();
    const event = buildProgressEvent({
      runId: "run-1",
      stepKey: "REDACTION:chapitre:1",
      stepStatus: "running",
      progress: 0.4,
      message: "en cours",
      now: new Date("2026-08-09T12:00:00Z"),
    });
    traiterMessageDeProgression(JSON.stringify(event), h.diffuser, h.journal);
    expect(h.diffuses).toEqual([event]);
    expect(h.avertis).toEqual([]);
  });

  it("tronque le message illisible dans le journal — pas 10 Mo de bruit dans un log", () => {
    const h = harnais();
    const data: object[] = [];
    const journal = {
      warn: (d: object, m: string) => {
        data.push(d);
        h.avertis.push(m);
      },
    };
    traiterMessageDeProgression("x".repeat(100_000), h.diffuser, journal);
    expect((data[0] as { brut: string }).brut.length).toBeLessThanOrEqual(200);
  });
});
