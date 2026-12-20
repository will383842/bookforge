/**
 * Fonctions pures du branchement des schémas en `clarte-1` (6.2-B2, D-197) : zone de texte du
 * format réel, passage jugé et son empreinte, phrase de renvoi, plafond de huit schémas.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { fermerControle, dessiner } from "@bookforge/visuals";
import { schemaVisuelSchema } from "./schemas.js";
import {
  MAX_REFUS_SCHEMA,
  MAX_SCHEMAS,
  empreintePassage,
  optionsDessinDuLivre,
  passageDeLaFigure,
  phraseDeRenvoiProbable,
  schemaAuDela,
} from "./schemas-livre.js";

const ICI = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(ICI, "..", "..", "..", "..", "packages", "llm", "fixtures", "clarte-1");
const sortie = schemaVisuelSchema.parse(
  JSON.parse(readFileSync(join(FIXTURES, "I2-schema-etapes.json"), "utf8")),
);

afterAll(async () => {
  await fermerControle();
});

describe("constantes", () => {
  it("huit schémas au plus, trois refus avant le retrait", () => {
    expect(MAX_SCHEMAS).toBe(8);
    expect(MAX_REFUS_SCHEMA).toBe(3);
  });
  it("le neuvième schéma est au-delà, le huitième non, aucun minimum", () => {
    expect(schemaAuDela(8)).toBe(false);
    expect(schemaAuDela(9)).toBe(true);
    expect(schemaAuDela(1)).toBe(false);
  });
});

describe("optionsDessinDuLivre : le format de papier RÉEL, jamais un 6×9 supposé", () => {
  it("le poche est plus étroit que le 6×9, en imprimé", () => {
    const poche = optionsDessinDuLivre("4.33x7.09", 200, "imprime");
    const grand = optionsDessinDuLivre("6x9", 200, "imprime");
    expect(poche.largeurMm).toBeLessThan(grand.largeurMm);
    expect(poche.hauteurMaxMm).toBeLessThan(grand.hauteurMaxMm);
    expect(poche.mode).toBe("imprime");
  });
  it("format inconnu : erreur claire, jamais un repli silencieux sur 6×9", () => {
    expect(() => optionsDessinDuLivre("9x9", 200, "imprime")).toThrow(/9x9/);
  });
  it("format absent (livre d'avant 6.3) : le 6×9 historique, que la fabrication utilise aussi", () => {
    const sans = optionsDessinDuLivre(null, 200, "imprime");
    expect(sans.largeurMm).toBe(optionsDessinDuLivre("6x9", 200, "imprime").largeurMm);
  });
  it("au poche, les textes imprimés restent au-dessus du minimum lisible (8 pt)", () => {
    const svg = dessiner(sortie.schema, optionsDessinDuLivre("4.33x7.09", 150, "imprime"));
    const tailles = [...svg.matchAll(/font-size="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(tailles.length).toBeGreaterThan(0);
    const minMm = 8 * (25.4 / 72);
    for (const t of tailles) expect(t).toBeGreaterThanOrEqual(minMm - 0.01);
  });
});

describe("passage jugé et empreinte", () => {
  const texte = [
    "Avant.",
    "",
    "Voir le schéma ci-dessous.",
    "",
    "{{fig:fig-prepare}}",
    "",
    "Après.",
  ].join("\n");
  it("l'empreinte est stable et change avec le passage", () => {
    expect(empreintePassage("a")).toBe(empreintePassage("a"));
    expect(empreintePassage("a")).not.toBe(empreintePassage("b"));
    expect(empreintePassage("a")).toMatch(/^[0-9a-f]{64}$/);
  });
  it("le passage entoure la balise", () => {
    expect(passageDeLaFigure(texte, "fig-prepare")).toContain("Voir le schéma");
  });
  it("balise absente : début du chapitre (comme l'extrait des visuels)", () => {
    expect(passageDeLaFigure("Début.", "fig-prepare")).toBe("Début.");
  });
  it("un mot modifié HORS fenêtre ne change pas le passage, un mot DANS la fenêtre si", () => {
    const loin = "x".repeat(5_000);
    const a = `${loin}\n\n{{fig:fig-prepare}}\n\nfin`;
    const b = `y${loin}\n\n{{fig:fig-prepare}}\n\nfin`;
    expect(empreintePassage(passageDeLaFigure(a, "fig-prepare"))).toBe(
      empreintePassage(passageDeLaFigure(b, "fig-prepare")),
    );
    const c = `${loin}\n\n{{fig:fig-prepare}}\n\nfin modifiée`;
    expect(empreintePassage(passageDeLaFigure(a, "fig-prepare"))).not.toBe(
      empreintePassage(passageDeLaFigure(c, "fig-prepare")),
    );
  });
});

describe("phraseDeRenvoiProbable : une seule candidate, sinon rien (on ne devine pas)", () => {
  it("trouve l'unique phrase qui renvoie au schéma dans le paragraphe d'avant", () => {
    const t =
      "Intro.\n\nLe schéma ci-dessous résume les trois gestes. Essaie-le.\n\n{{fig:fig-prepare}}\n\nSuite.";
    expect(phraseDeRenvoiProbable(t, "fig-prepare")).toBe(
      "Le schéma ci-dessous résume les trois gestes.",
    );
  });
  it("deux phrases candidates : undefined", () => {
    const t = "Voir le schéma. Regarde la figure ci-dessous.\n\n{{fig:fig-prepare}}";
    expect(phraseDeRenvoiProbable(t, "fig-prepare")).toBeUndefined();
  });
  it("aucune phrase de renvoi : undefined", () => {
    expect(
      phraseDeRenvoiProbable("Du texte simple.\n\n{{fig:fig-prepare}}", "fig-prepare"),
    ).toBeUndefined();
  });
  it("balise absente : undefined", () => {
    expect(phraseDeRenvoiProbable("Voir le schéma.", "fig-prepare")).toBeUndefined();
  });
});
