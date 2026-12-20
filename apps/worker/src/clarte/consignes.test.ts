/** Les blocs de consignes de la chaîne « clarte-1 » (4a.4-B). */
import { describe, expect, it } from "vitest";
import {
  buildRunPlan,
  launchOptionsSchema,
  moldConfigSchema,
  moldStructureSchema,
} from "@bookforge/shared";
import type { RunContext } from "../context";
import { consignesClarte, empreinteClarte } from "./consignes";

const moule = moldConfigSchema.parse({
  key: "essai",
  structure: moldStructureSchema.parse({
    items: [
      { kind: "introduction", presence: "required", targetWords: 900 },
      { kind: "chapitre", presence: "required" },
      { kind: "conclusion", presence: "required", targetWords: 800 },
    ],
  }),
  wordsPerChapter: { min: 2_200, max: 3_000 },
});

const mouleAvecTension = moule;
const mouleSansTension = moldConfigSchema.parse({
  ...moule,
  structure: moldStructureSchema.parse({ ...moule.structure, allowsCrossChapterTension: false }),
});

const FICHE = {
  principe: "Un principe.",
  questionLecteur: "Pourquoi perdre ses fichiers ?",
  reponse: "Parce qu'aucune copie n'existe ailleurs.",
  reprend: "rien",
  prepare: "La règle des trois copies.",
  histoiresReservees: ["s01"],
  motsExpliques: [{ mot: "sauvegarde", explication: "une copie à part", exempleLocal: false }],
};

function contexte(stepKey: string, chaine: boolean, avecFiche = true, tension = true): RunContext {
  const moule = tension ? mouleAvecTension : mouleSansTension;
  const options = launchOptionsSchema.parse({
    title: "Livre",
    forcedChapters: 2,
    ...(chaine ? { chaine: "clarte-1" } : {}),
  });
  const plan = buildRunPlan({ options, mold: moule });
  const step = plan.steps.find((s) => s.key === stepKey);
  if (step === undefined) throw new Error(stepKey);
  return {
    step,
    bookId: "b",
    plan,
    options,
    mold: moule,
    runDate: new Date("2026-12-01"),
    persona: { penName: "P", bio: null, styleGuide: {}, sampleTexts: [] },
    narration: null,
    sharedBible: null,
    outputs: new Map<string, unknown>([
      [
        "A4",
        {
          briefs: [1, 2].map((position) => ({
            position,
            workingTitle: `C${position}`,
            brief: {
              objective: "o",
              promise: "p",
              targetWords: 2_000,
              ...(avecFiche ? { clarte: FICHE } : {}),
            },
          })),
        },
      ],
    ]),
    pieces: [],
    glossary: [],
    approvedGlossary: [],
    glossaryEntries: [],
    piecesSource: [],
  };
}

describe("renvois entre chapitres (D-187 PR 51, point 1)", () => {
  const SANS_RENVOI = /aucun renvoi à un autre chapitre/;

  it("moule sans tension : A4 demande « rien » pour reprend et prepare", () => {
    const bloc = consignesClarte("A4", contexte("A4", true, true, false)) ?? "";
    expect(bloc).toMatch(/« rien »[^\n]*reprend|reprend[^\n]*« rien »/);
    expect(bloc).not.toContain("chaque chapitre reprend le précédent et prépare le suivant");
  });

  it("moule sans tension : E2 et E3 résolvent la question dans le chapitre", () => {
    for (const cle of ["E2:chapitre:1", "E3:chapitre:1"]) {
      const bloc = consignesClarte(cle, contexte(cle, true, true, false)) ?? "";
      expect(bloc, cle).toContain("la question se résout avant la fin du chapitre");
      expect(bloc, cle).toMatch(SANS_RENVOI);
      expect(bloc, cle).not.toContain("donnant envie de lire la suite");
      expect(bloc, cle).not.toContain("prépare le suivant");
    }
  });

  it("moule avec tension : les règles actuelles", () => {
    const bloc = consignesClarte("E3:chapitre:1", contexte("E3:chapitre:1", true)) ?? "";
    expect(bloc).toContain("donnant envie de lire la suite");
    expect(bloc).not.toMatch(SANS_RENVOI);
  });

  it("moule avec tension, dernier chapitre : E3 conclut le livre, n'annonce aucune suite", () => {
    const bloc = consignesClarte("E3:chapitre:2", contexte("E3:chapitre:2", true)) ?? "";
    expect(bloc).toContain("dernier chapitre");
    expect(bloc).toMatch(/conclus le livre/);
    expect(bloc).not.toContain("donnant envie de lire la suite");
  });
});

describe("consignesClarte", () => {
  it("sans l'option : aucun bloc, empreinte vide", () => {
    for (const cle of ["A4", "E2:chapitre:1", "E3:chapitre:1", "W1:chapitre:1:boucle:1"]) {
      expect(consignesClarte(cle, contexte("A4", false))).toBeNull();
    }
    expect(empreinteClarte(null)).toEqual({});
  });

  it("le bloc commence par la phrase de priorité", () => {
    const bloc = consignesClarte("E3:chapitre:1", contexte("E3:chapitre:1", true)) ?? "";
    expect(
      bloc
        .trimStart()
        .startsWith(
          "CONSIGNES DE CE LIVRE : elles l'emportent sur les règles précédentes en cas de désaccord",
        ),
    ).toBe(true);
  });

  it("A4 demande clarte, registre et elementsTitre avec leur forme JSON", () => {
    const bloc = consignesClarte("A4", contexte("A4", true)) ?? "";
    for (const mot of [
      "clarte",
      "registre",
      "elementsTitre",
      "histoiresReservees",
      "motsExpliques",
      "exempleLocal",
      "personnages",
      "motsMaison",
      "filsSuivis",
    ]) {
      expect(bloc).toContain(mot);
    }
  });

  it("E2 et E3 : question, fiche du chapitre, mots, histoires réservées, 12 ans", () => {
    for (const cle of ["E2:chapitre:1", "E3:chapitre:1"]) {
      const bloc = consignesClarte(cle, contexte(cle, true)) ?? "";
      expect(bloc).toContain("Pourquoi perdre ses fichiers ?");
      expect(bloc).toContain("sauvegarde");
      expect(bloc).toContain("s01");
      expect(bloc).toContain("facile à lire dès 12 ans");
      expect(bloc).toMatch(/première apparition/);
    }
  });

  it("une fiche absente n'empêche pas le bloc (le contrôle d'A4 la refuse en amont)", () => {
    const bloc = consignesClarte("E3:chapitre:1", contexte("E3:chapitre:1", true, false));
    expect(bloc).toContain("facile à lire dès 12 ans");
  });

  it("une passe de correction reçoit un bloc court", () => {
    const bloc = consignesClarte("W1:chapitre:1:boucle:1", contexte("E3:chapitre:1", true)) ?? "";
    expect(bloc).toContain("CONSIGNES DE CE LIVRE");
    expect(bloc).toContain("s01");
  });

  it("les autres étapes n'ont pas de bloc", () => {
    expect(consignesClarte("Z5", contexte("A4", true))).toBeNull();
  });

  it("l'empreinte porte le bloc", () => {
    expect(empreinteClarte("bloc")).toEqual({ clarte: "bloc" });
  });
});
