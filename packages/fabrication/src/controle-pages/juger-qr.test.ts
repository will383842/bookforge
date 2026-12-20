import { describe, expect, it } from "vitest";
import { jugerQr } from "./juger-qr.js";

const attendus = [
  { code: "a1", url: "https://axion-ia.com/r/a1" },
  { code: "b2", url: "https://axion-ia.com/r/b2" },
];

describe("jugerQr", () => {
  it("tous les QR attendus lus : réussi", () => {
    const r = jugerQr(attendus, [
      { page: 3, url: "https://axion-ia.com/r/a1" },
      { page: 9, url: "https://axion-ia.com/r/b2" },
    ]);
    expect(r).toEqual({ etat: "reussi", manquants: [], inattendus: [] });
  });

  it("lecture impossible (null) : non_fait, jamais réussi", () => {
    expect(jugerQr(attendus, null).etat).toBe("non_fait");
  });

  it("QR attendu absent des pages : échoue et nomme le code", () => {
    const r = jugerQr(attendus, [{ page: 3, url: "https://axion-ia.com/r/a1" }]);
    expect(r.etat).toBe("echoue");
    expect(r.manquants).toEqual(["b2"]);
  });

  it("QR inconnu : échoue", () => {
    const r = jugerQr(attendus, [
      { page: 3, url: "https://axion-ia.com/r/a1" },
      { page: 9, url: "https://axion-ia.com/r/b2" },
      { page: 12, url: "https://example.org/x" },
    ]);
    expect(r.etat).toBe("echoue");
    expect(r.inattendus).toEqual(["https://example.org/x"]);
  });

  it("aucun QR attendu et aucun lu : réussi", () => {
    expect(jugerQr([], []).etat).toBe("reussi");
  });

  it("adresses normalisées : casse de l'hôte et barre finale superflue", () => {
    const r = jugerQr(
      [{ code: "a1", url: "https://axion-ia.com/r/a1" }],
      [{ page: 1, url: "https://AXION-IA.com/r/a1/" }],
    );
    expect(r).toEqual({ etat: "reussi", manquants: [], inattendus: [] });
  });

  it("deux QR attendus à la même adresse : lus deux fois, sinon échoue", () => {
    const deux = [
      { code: "a", url: "https://axion-ia.com/r/x" },
      { code: "b", url: "https://axion-ia.com/r/x" },
    ];
    const une = jugerQr(deux, [{ page: 1, url: "https://axion-ia.com/r/x" }]);
    expect(une.etat).toBe("echoue");
    expect(une.manquants).toEqual(["b"]);
    const deuxLus = jugerQr(deux, [
      { page: 1, url: "https://axion-ia.com/r/x" },
      { page: 2, url: "https://axion-ia.com/r/x" },
    ]);
    expect(deuxLus.etat).toBe("reussi");
  });

  it("un QR lu en trop à une adresse attendue : inattendu", () => {
    const r = jugerQr(
      [{ code: "a", url: "https://axion-ia.com/r/x" }],
      [
        { page: 1, url: "https://axion-ia.com/r/x" },
        { page: 2, url: "https://axion-ia.com/r/x" },
      ],
    );
    expect(r.etat).toBe("echoue");
    expect(r.inattendus).toEqual(["https://axion-ia.com/r/x"]);
  });
});
