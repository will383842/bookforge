/**
 * PR 61, finitions, point 7 : une police illisible est une PANNE de l'outil, relevée par le VRAI
 * contrôleur (Chromium), jamais un dessin refusé. Retirer le garde (`policeAbsente`) fait rougir ce
 * test : la mesure d'une police de secours passerait pour un dessin sans défaut.
 */
import { schemaModeleSchema } from "@bookforge/shared";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import type { Browser } from "playwright";
import { controlerSchema, dessiner, fermerControle, PoliceNonChargeeError } from "./index.js";
import { utiliserLanceur } from "./controle.js";

const t = (id: string, texte: string) => ({ id, texte });
afterEach(() => utiliserLanceur(undefined));
afterAll(fermerControle);

const svgValide = (): string =>
  dessiner(
    schemaModeleSchema.parse({
      modele: "liste",
      titre: t("titre", "Trois copies"),
      message: t("message", "Une seule idée à retenir."),
      altText: t("alt", "Une liste de trois cases."),
      legende: t("legende", "Figure 1."),
      cases: [t("k0", "Trois copies"), t("k1", "Deux supports"), t("k2", "Une hors site")],
    }),
    { largeurMm: 100, hauteurMaxMm: 100, mode: "imprime" },
  );

function navigateurQuiMesure(mesure: unknown): { browser: Browser; pagesFermees: () => number } {
  let fermees = 0;
  const page = {
    setContent: async () => {},
    evaluate: async () => mesure,
    close: async () => {
      fermees += 1;
    },
  };
  const browser = { on: () => {}, newPage: async () => page, close: async () => {} };
  return { browser: browser as unknown as Browser, pagesFermees: () => fermees };
}

describe("controlerSchema : la police embarquée illisible est une panne, pas un défaut du dessin", () => {
  it("le dessin intact est mesuré sans panne (vrai Chromium)", async () => {
    const r = await controlerSchema(svgValide());
    expect(r.textesMesures).toBeGreaterThan(0);
  }, 30_000);

  it("une police aux données illisibles : le vrai Chromium ne rend JAMAIS de verdict", async () => {
    const abime = svgValide().replace(/base64,[A-Za-z0-9+/=]+/g, "base64,AAAAAAAA");
    expect(abime).not.toBe(svgValide());
    await expect(controlerSchema(abime)).rejects.toThrow();
  }, 30_000);

  it("le navigateur dit « police absente » : PoliceNonChargeeError, jamais un verdict, page fermée", async () => {
    const faux = navigateurQuiMesure({ policeAbsente: true, textes: 0, problemes: [] });
    utiliserLanceur(async () => faux.browser);
    await expect(controlerSchema(svgValide())).rejects.toBeInstanceOf(PoliceNonChargeeError);
    expect(faux.pagesFermees()).toBe(1);
  });

  it("sans « police absente », la même mesure vide est un verdict (le garde est bien ce qui sépare les deux)", async () => {
    const faux = navigateurQuiMesure({ textes: 0, problemes: [] });
    utiliserLanceur(async () => faux.browser);
    await expect(controlerSchema(svgValide())).resolves.toMatchObject({ ok: true });
  });
});
