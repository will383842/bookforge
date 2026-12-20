import { describe, expect, it } from "vitest";
import type { Charge } from "@bookforge/shared";
import { choisirCorrections, REPROCHES_MAX, type RefusDeJuge } from "./choix-corrections.js";

const TEXTE =
  "Le port ouvre à six heures. Les barques partent ensemble, une à une. " +
  "La criée commence peu après le lever du jour. Le poisson est pesé puis vendu. " +
  "Chaque caisse porte un numéro. Le dernier camion quitte le quai à midi. " +
  "Le café du coin sert les pêcheurs.";

function charge(quote: string, severity: Charge["severity"], extra: Partial<Charge> = {}): Charge {
  return {
    criterion: "c",
    severity,
    quote,
    location: "chapitre 1",
    explanation: `explication ${quote}`,
    ...extra,
  };
}
const juge = (judgeKey: string, ...charges: Charge[]): RefusDeJuge => ({ judgeKey, charges });

describe("choisirCorrections", () => {
  it("six reproches : cinq retenus, un reporté, aucun perdu", () => {
    const quotes = [
      "Le port ouvre à six heures.",
      "Les barques partent ensemble",
      "La criée commence peu après",
      "Le poisson est pesé",
      "Chaque caisse porte un numéro",
      "Le dernier camion quitte le quai",
    ];
    const r = choisirCorrections(
      [juge("V-voix", ...quotes.map((q) => charge(q, "important")))],
      TEXTE,
    );
    expect(REPROCHES_MAX).toBe(5);
    expect(r.retenus).toHaveLength(5);
    expect(r.reportes).toHaveLength(1);
    expect(r.reportes[0]?.quote).toBe(quotes[5]);
    expect(r.citationsIntrouvables).toEqual([]);
  });

  it("un fait important passe avant un majeur de voix ; un fait mineur passe après", () => {
    const r = choisirCorrections(
      [
        juge("V-voix", charge("Le poisson est pesé", "majeur")),
        juge(
          "X-exactitude",
          charge("Chaque caisse porte un numéro", "important"),
          charge("Le café du coin", "mineur"),
        ),
      ],
      TEXTE,
    );
    expect(r.retenus.map((c) => c.quote)).toEqual([
      "Chaque caisse porte un numéro",
      "Le poisson est pesé",
      "Le café du coin",
    ]);
  });

  it("même passage visé par deux juges : un seul reproche, l'autre dans aussi", () => {
    const r = choisirCorrections(
      [
        juge("V-voix", charge("Le poisson est pesé", "majeur", { suggestion: "s1" })),
        juge("L12-clarte", charge("Le poisson est pesé puis vendu", "majeur")),
      ],
      TEXTE,
    );
    expect(r.retenus).toHaveLength(1);
    expect(r.reportes).toHaveLength(0);
    const garde = r.retenus[0];
    expect(garde?.judgeKey).toBe("L12-clarte");
    expect(garde?.aussi).toHaveLength(1);
    expect(garde?.aussi[0]).toMatchObject({ judgeKey: "V-voix", suggestion: "s1" });
  });

  it("trois citations emboîtées : même résultat quel que soit l'ordre des juges", () => {
    const a = juge(
      "X-exactitude",
      charge("Le poisson est pesé puis vendu. Chaque caisse", "majeur"),
    );
    const b = juge("L12-clarte", charge("Le poisson est pesé puis vendu", "important"));
    const c = juge("V-voix", charge("poisson est pesé", "mineur"));
    const ordres = [
      [a, b, c],
      [c, b, a],
      [b, a, c],
      [c, a, b],
    ];
    const resultats = ordres.map((o) => choisirCorrections(o, TEXTE));
    for (const r of resultats) {
      expect(r.retenus).toHaveLength(1);
      expect(r.retenus[0]?.judgeKey).toBe("X-exactitude");
      expect(r.retenus[0]?.aussi.map((x) => x.judgeKey).sort()).toEqual(["L12-clarte", "V-voix"]);
    }
  });

  it("citation disparue : écartée et signalée", () => {
    const r = choisirCorrections(
      [
        juge(
          "V-voix",
          charge("phrase qui n'existe plus", "majeur"),
          charge("Le poisson est pesé", "mineur"),
        ),
      ],
      TEXTE,
    );
    expect(r.retenus).toHaveLength(1);
    expect(r.citationsIntrouvables).toEqual([
      { judgeKey: "V-voix", quote: "phrase qui n'existe plus" },
    ]);
  });

  it("bloquantsSeulement : seuls les majeurs hors L-lecteur sont retenus", () => {
    const r = choisirCorrections(
      [
        juge("L-lecteur", charge("Le poisson est pesé", "majeur")),
        juge(
          "V-voix",
          charge("Chaque caisse porte un numéro", "majeur"),
          charge("Le café du coin", "important"),
        ),
      ],
      TEXTE,
      { bloquantsSeulement: true },
    );
    expect(r.retenus.map((c) => c.judgeKey)).toEqual(["V-voix"]);
    expect(r.reportes.map((c) => c.judgeKey).sort()).toEqual(["L-lecteur", "V-voix"]);
  });

  it("bloquantsSeulement : la gravité maximale du groupe compte (important hôte + majeur absorbé)", () => {
    const r = choisirCorrections(
      [
        juge("X-exactitude", charge("Le poisson est pesé", "important")),
        juge("V-voix", charge("Le poisson est pesé puis vendu", "majeur")),
      ],
      TEXTE,
      { bloquantsSeulement: true },
    );
    expect(r.retenus).toHaveLength(1);
    expect(r.reportes).toHaveLength(0);
    expect(r.retenus[0]?.judgeKey).toBe("X-exactitude");
    expect(r.retenus[0]?.aussi.map((x) => x.judgeKey)).toEqual(["V-voix"]);
  });

  it("bloquantsSeulement avec maximum : les groupes bloquants dépassant le maximum sont reportés", () => {
    const r = choisirCorrections(
      [
        juge(
          "V-voix",
          charge("Le port ouvre", "majeur"),
          charge("Le café du coin", "majeur"),
          charge("Chaque caisse porte un numéro", "mineur"),
        ),
      ],
      TEXTE,
      { bloquantsSeulement: true, maximum: 1 },
    );
    expect(r.retenus.map((c) => c.quote)).toEqual(["Le port ouvre"]);
    expect(r.reportes.map((c) => c.quote)).toEqual([
      "Le café du coin",
      "Chaque caisse porte un numéro",
    ]);
  });

  it("deux passages qui se recouvrent sans emboîtement sont fusionnés", () => {
    const r = choisirCorrections(
      [
        juge("V-voix", charge("Le poisson est pesé puis", "important")),
        juge("L12-clarte", charge("pesé puis vendu", "important")),
      ],
      TEXTE,
    );
    expect(r.retenus).toHaveLength(1);
    expect(r.retenus[0]?.aussi).toHaveLength(1);
  });

  it("citation courte présente à deux endroits : fusion seulement si les passages se recouvrent", () => {
    const texte = "Le quai sent la mer. Plus loin, la mer est calme. Le port dort.";
    const total = (r: ReturnType<typeof choisirCorrections>): number =>
      [...r.retenus, ...r.reportes].reduce((n, c) => n + 1 + c.aussi.length, 0);
    const r = choisirCorrections(
      [
        juge("V-voix", charge("la mer", "important")),
        juge("L12-clarte", charge("Le port dort", "important")),
      ],
      texte,
    );
    expect(r.retenus).toHaveLength(2);
    const r2 = choisirCorrections(
      [
        juge("V-voix", charge("la mer", "important")),
        juge("L12-clarte", charge("la mer est calme", "important")),
      ],
      texte,
    );
    expect(r2.retenus).toHaveLength(1);
    expect(total(r2)).toBe(2);
  });

  it("une citation C qui contient A et B disjoints : déterministe, aucun reproche perdu", () => {
    const a = juge("X-exactitude", charge("Le port ouvre", "majeur"));
    const b = juge("L12-clarte", charge("Les barques partent", "important"));
    const c = juge(
      "V-voix",
      charge("Le port ouvre à six heures. Les barques partent", "important"),
    );
    const ordres = [
      [a, b, c],
      [c, b, a],
      [b, c, a],
    ];
    const vus = ordres.map((o) => {
      const r = choisirCorrections(o, TEXTE);
      const tous = [...r.retenus, ...r.reportes];
      expect(tous.reduce((n, x) => n + 1 + x.aussi.length, 0)).toBe(3);
      return JSON.stringify(r);
    });
    expect(new Set(vus).size).toBe(1);
  });

  it("entrée vide : trois listes vides", () => {
    expect(choisirCorrections([], TEXTE)).toEqual({
      retenus: [],
      reportes: [],
      citationsIntrouvables: [],
    });
    expect(choisirCorrections([juge("V-voix")], "")).toEqual({
      retenus: [],
      reportes: [],
      citationsIntrouvables: [],
    });
  });

  it("juge inconnu : gardé, classé dernier à gravité égale", () => {
    const r = choisirCorrections(
      [
        juge("Z-inconnu", charge("Le port ouvre", "important")),
        juge("L-lecteur", charge("Le café du coin", "important")),
        juge("V-voix", charge("Le poisson est pesé", "important")),
      ],
      TEXTE,
    );
    expect(r.retenus.map((c) => c.judgeKey)).toEqual(["V-voix", "L-lecteur", "Z-inconnu"]);
  });

  it("à égalité de juge et de gravité : position dans le texte, puis ordre reçu", () => {
    const r = choisirCorrections(
      [
        juge(
          "V-voix",
          charge("Le café du coin", "important"),
          charge("Le port ouvre", "important"),
        ),
      ],
      TEXTE,
    );
    expect(r.retenus.map((c) => c.quote)).toEqual(["Le port ouvre", "Le café du coin"]);
  });

  it("normalise apostrophes et espaces pour retrouver la citation", () => {
    const r = choisirCorrections(
      [juge("V-voix", charge("L’été   est  là", "mineur"))],
      "Voici : l'été est là.",
    );
    expect(r.retenus).toHaveLength(1);
  });

  it("n'altère pas les entrées", () => {
    const refus = [juge("V-voix", charge("Le poisson est pesé", "majeur"))];
    const copie = structuredClone(refus);
    choisirCorrections(refus, TEXTE);
    expect(refus).toEqual(copie);
  });

  it("maximum personnalisé", () => {
    const r = choisirCorrections(
      [juge("V-voix", charge("Le port ouvre", "majeur"), charge("Le café du coin", "mineur"))],
      TEXTE,
      { maximum: 1 },
    );
    expect(r.retenus).toHaveLength(1);
    expect(r.reportes).toHaveLength(1);
  });

  it.each([0, -1, 1.5, Number.NaN])("maximum invalide (%s) : erreur claire", (maximum) => {
    expect(() => choisirCorrections([], TEXTE, { maximum })).toThrow(/maximum/);
  });
});
