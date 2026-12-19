import { describe, expect, it } from "vitest";
import { ErreurGarde } from "./garde";
import {
  NANO_PAR_DOLLAR,
  JETONS_PAR_RESULTAT_RECHERCHE,
  PRIX_RECHERCHE_WEB_NANO,
  RECHERCHES_MAX,
  coutMaximal,
  coutReel,
  prixDuModele,
} from "./tarifs";

const usage = (i: number, o: number, w = 0, r = 0) => ({
  inputTokens: i,
  outputTokens: o,
  cacheCreationTokens: w,
  cacheReadTokens: r,
});

describe("tarifs : prix par million de jetons, en nano-dollars", () => {
  it("Opus 5.5 : 4 / 5 (5 min) / 8 (1 h) / 0,20 / 20 dollars", () => {
    expect(prixDuModele("claude-opus-5-5")).toEqual({
      entree: 4_000n,
      ecriture5min: 5_000n,
      ecriture1h: 8_000n,
      lecture: 200n,
      sortie: 20_000n,
    });
  });
  it("Sonnet 5.5 : 2 / 2,50 / 4 / 0,10 / 10 dollars", () => {
    expect(prixDuModele("claude-sonnet-5-5")).toEqual({
      entree: 2_000n,
      ecriture5min: 2_500n,
      ecriture1h: 4_000n,
      lecture: 100n,
      sortie: 10_000n,
    });
  });
  it("anciens modèles rendus par resolveModel", () => {
    expect(prixDuModele("claude-opus-5")?.sortie).toBe(25_000n);
    expect(prixDuModele("claude-opus-5")?.ecriture5min).toBe(6_250n);
    for (const m of ["claude-opus-4-5", "claude-opus-4-6", "claude-opus-4-7", "claude-opus-4-8"]) {
      expect(prixDuModele(m)?.entree).toBe(5_000n);
      expect(prixDuModele(m)?.lecture).toBe(500n);
    }
    expect(prixDuModele("claude-sonnet-5")).toEqual({
      entree: 2_000n,
      ecriture5min: 2_500n,
      ecriture1h: 4_000n,
      lecture: 200n,
      sortie: 10_000n,
    });
    for (const m of ["claude-sonnet-4-5", "claude-sonnet-4-6"]) {
      expect(prixDuModele(m)).toEqual({
        entree: 3_000n,
        ecriture5min: 3_750n,
        ecriture1h: 6_000n,
        lecture: 300n,
        sortie: 15_000n,
      });
    }
  });
  it("modèle absent : refus (modele_sans_prix), jamais 0", () => {
    expect(prixDuModele("gpt-x")).toBeUndefined();
    expect(() => coutReel(usage(1, 1), "gpt-x")).toThrow(ErreurGarde);
    try {
      coutMaximal({ max_tokens: 10, messages: [] }, "gpt-x");
      expect.unreachable();
    } catch (e) {
      expect((e as ErreurGarde).motifGarde).toBe("modele_sans_prix");
    }
  });
  it("une recherche web vaut 0,01 $", () => {
    expect(PRIX_RECHERCHE_WEB_NANO).toBe(10_000_000n);
    expect(NANO_PAR_DOLLAR).toBe(1_000_000_000n);
  });
});

describe("coutReel", () => {
  it("1 $ le million = 1 000 nano-dollars le jeton, exact", () => {
    // Opus 5.5 : 1 000 000 d'entrée = 4 $ ; 1 000 000 de sortie = 20 $.
    expect(coutReel(usage(1_000_000, 0), "claude-opus-5-5")).toBe(4n * NANO_PAR_DOLLAR);
    expect(coutReel(usage(0, 1_000_000), "claude-opus-5-5")).toBe(20n * NANO_PAR_DOLLAR);
    expect(coutReel(usage(1, 1), "claude-opus-5-5")).toBe(24_000n);
  });
  it("écriture de cache sans durée connue = tarif 1 h ; lecture au tarif lecture", () => {
    expect(coutReel(usage(0, 0, 1_000_000), "claude-opus-5-5")).toBe(8n * NANO_PAR_DOLLAR);
    expect(coutReel(usage(0, 0, 0, 1_000_000), "claude-opus-5-5")).toBe(200_000_000n);
  });
  it("trois recherches = 0,03 $", () => {
    expect(coutReel({ ...usage(0, 0), recherchesWeb: 3 }, "claude-sonnet-5-5")).toBe(30_000_000n);
  });
  it("somme complète", () => {
    expect(
      coutReel({ ...usage(1000, 2000, 300, 400), recherchesWeb: 1 }, "claude-sonnet-5-5"),
    ).toBe(1000n * 2000n + 2000n * 10_000n + 300n * 4000n + 400n * 100n + 10_000_000n);
  });
});

describe("coutMaximal", () => {
  it("entrée = ⌈octets UTF-8 ÷ 2⌉ + max_tokens de sortie", () => {
    const body = {
      max_tokens: 1000,
      system: "abc", // 3 octets
      messages: [{ role: "user", content: "é" }], // 2 octets
    };
    // 5 octets → 3 jetons (arrondi haut) ; 3 × 4 000 + 1 000 × 20 000
    expect(coutMaximal(body, "claude-opus-5-5")).toBe(3n * 4_000n + 1_000n * 20_000n);
  });
  it("blocs texte comptés, 5 000 jetons par image (données non comptées en octets)", () => {
    const body = {
      max_tokens: 10,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "abcd" },
            {
              type: "image",
              source: { type: "base64", media_type: "image/png", data: "A".repeat(10_000) },
            },
          ],
        },
      ],
    };
    expect(coutMaximal(body, "claude-sonnet-5-5")).toBe((2n + 5_000n) * 2_000n + 10n * 10_000n);
  });
  it("recherche web : 5 usages au plus (constante nommée)", () => {
    expect(RECHERCHES_MAX).toBe(5);
    expect(JETONS_PAR_RESULTAT_RECHERCHE).toBe(15_000n);
  });
  it("avec web_search : pire cas = (recherches + 1) × la demande + cumul des résultats à chaque passage", () => {
    const sans = {
      max_tokens: 1_000,
      system: "abc",
      messages: [{ role: "user", content: "é" }],
    };
    const avec = {
      ...sans,
      tools: [{ type: "web_search_20260209", name: "web_search", max_uses: RECHERCHES_MAX }],
    };
    const demande = coutMaximal(sans, "claude-sonnet-5-5");
    const n = BigInt(RECHERCHES_MAX);
    // Passage k (0..n) relit les k résultats déjà reçus : 0 + 1 + … + n = n(n+1)/2 résultats.
    const cumul = (n * (n + 1n)) / 2n;
    const attendu =
      (n + 1n) * demande +
      cumul * JETONS_PAR_RESULTAT_RECHERCHE * 2_000n +
      n * PRIX_RECHERCHE_WEB_NANO;
    expect(coutMaximal(avec, "claude-sonnet-5-5")).toBe(attendu);
    // Garde-fou chiffré : 5 recherches ⇒ 15 × 15 000 = 225 000 jetons de résultats relus.
    expect(cumul * JETONS_PAR_RESULTAT_RECHERCHE).toBe(225_000n);
  });
  it("sans outil de recherche : aucune majoration", () => {
    const body = { max_tokens: 10, messages: [{ role: "user", content: "abcd" }] };
    expect(coutMaximal(body, "claude-sonnet-5-5")).toBe(2n * 2_000n + 10n * 10_000n);
  });
  it("un tour assistant renvoyé (pause_turn) compte au poids de son JSON", () => {
    const bloc = [{ type: "web_search_tool_result", content: "x" }];
    const octets = BigInt(Buffer.byteLength(JSON.stringify(bloc[0]), "utf8"));
    const body = { max_tokens: 0, messages: [{ role: "assistant", content: bloc }] };
    expect(coutMaximal(body, "claude-sonnet-5-5")).toBe(((octets + 1n) / 2n) * 2_000n);
  });
});

describe("conversions décimal ↔ nano-dollars", () => {
  it("aller-retour exact", async () => {
    const { nanoVersDecimal, decimalVersNano } = await import("./tarifs");
    expect(nanoVersDecimal(2_900_000_000n)).toBe("2.9");
    expect(nanoVersDecimal(1n)).toBe("0.000000001");
    expect(nanoVersDecimal(0n)).toBe("0");
    expect(decimalVersNano("60.00")).toBe(60_000_000_000n);
    expect(decimalVersNano("0.000000001")).toBe(1n);
    expect(decimalVersNano("0.0000000011")).toBe(2n); // arrondi vers le haut
    expect(decimalVersNano("abc")).toBeNull();
    expect(decimalVersNano("-1")).toBeNull();
    for (const n of [0n, 1n, 999_999_999n, 1_000_000_000n, 123_456_789_012n]) {
      expect(decimalVersNano(nanoVersDecimal(n))).toBe(n);
    }
  });
});
