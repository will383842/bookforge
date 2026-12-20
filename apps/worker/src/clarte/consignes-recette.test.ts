/**
 * Transmission de la recette de style aux demandes (4a.3-B, D-195).
 * Écrits AVANT le code : tous rouges tant que `recette.ts` et les blocs n'existent pas.
 */
import { describe, expect, it } from "vitest";
import {
  buildRunPlan,
  launchOptionsSchema,
  moldConfigSchema,
  moldStructureSchema,
  type RecetteStyle,
} from "@bookforge/shared";
import type { RunContext } from "../context";
import { controlerFichesA4 } from "../execute";
import { consignesClarte, empreinteClarte, VERSION_CLARTE } from "./consignes";
import { NARRATION_SEEDS } from "@bookforge/db";
import { plageHistoires, recettePourPrompt } from "./recette";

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

const DIALOGUE: RecetteStyle = {
  ouverture: "Une courte scène où l'apprenant pose sa question à deux mentors en désaccord.",
  moteur: "Le désaccord entre les deux mentors fait naître la réponse.",
  histoiresParChapitre: { min: 1, max: 2 },
  placeDuPrincipe: "Le principe est nommé dès la première réponse d'un mentor.",
  fin: "L'apprenant redit la leçon avec ses mots.",
};
const FRONTALE: RecetteStyle = {
  ouverture: "Une affirmation qui contredit le sens commun, en une phrase courte.",
  moteur: "L'objection la plus forte, démontée pas à pas.",
  histoiresParChapitre: { min: 0, max: 1 },
  placeDuPrincipe: "Le principe est posé dans la toute première phrase.",
  fin: "Une chute d'une seule phrase.",
};

const FICHE = {
  principe: "Un principe.",
  questionLecteur: "Pourquoi perdre ses fichiers ?",
  reponse: "Parce qu'aucune copie n'existe ailleurs.",
  reprend: "rien",
  prepare: "La règle des trois copies.",
  histoiresReservees: [],
  motsExpliques: [],
};

function contexte(stepKey: string, recette: RecetteStyle | null | undefined): RunContext {
  const options = launchOptionsSchema.parse({
    title: "Livre",
    forcedChapters: 2,
    chaine: "clarte-1",
  });
  const plan = buildRunPlan({ options, mold: moule });
  const step = plan.steps.find((s) => s.key === stepKey);
  if (step === undefined) throw new Error(`étape absente du plan : ${stepKey}`);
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
    ...(recette === undefined ? {} : { recette }),
    outputs: new Map<string, unknown>([
      [
        "A4",
        {
          briefs: [1, 2].map((position) => ({
            position,
            workingTitle: `C${position}`,
            brief: { objective: "o", promise: "p", targetWords: 2_000, clarte: FICHE },
          })),
        },
      ],
    ]),
    pieces: [],
    glossary: [],
    approvedGlossary: [],
    glossaryEntries: [],
    piecesSource: [],
  } as unknown as RunContext;
}

const ETAPES = ["A1:candidat:1", "A3", "A4", "E2:chapitre:1", "E3:chapitre:1", "E5"];

describe("recettePourPrompt", () => {
  it("rend les cinq éléments de la recette, sans nom", () => {
    const texte = recettePourPrompt(DIALOGUE);
    for (const morceau of [
      DIALOGUE.ouverture,
      DIALOGUE.moteur,
      DIALOGUE.placeDuPrincipe,
      DIALOGUE.fin,
    ]) {
      expect(texte).toContain(morceau);
    }
    expect(texte).toMatch(/1 à 2 histoires/);
  });

  it("dit « aucune » et « exactement » quand la plage le demande", () => {
    expect(recettePourPrompt({ ...DIALOGUE, histoiresParChapitre: { min: 0, max: 0 } })).toMatch(
      /aucune histoire/,
    );
    expect(recettePourPrompt({ ...DIALOGUE, histoiresParChapitre: { min: 2, max: 2 } })).toMatch(
      /exactement 2 histoires/,
    );
  });

  it("neutralise les doubles accolades d'un texte de profil", () => {
    const texte = recettePourPrompt({ ...DIALOGUE, fin: "Fin {{secret}} ici." });
    expect(texte).not.toContain("{{");
    expect(texte).not.toContain("}}");
  });

  it("est déterministe", () => {
    expect(recettePourPrompt(DIALOGUE)).toBe(recettePourPrompt({ ...DIALOGUE }));
  });
});

describe("plageHistoires : le minimum ne dépasse pas ce que R4 a fourni", () => {
  it("garde la plage quand il y a assez d'histoires", () => {
    expect(plageHistoires({ min: 1, max: 2 }, 10, 3)).toEqual({ min: 1, max: 2 });
  });
  it("abaisse le minimum quand les histoires ne suffisent pas pour tous les chapitres", () => {
    expect(plageHistoires({ min: 3, max: 5 }, 4, 4)).toEqual({ min: 1, max: 5 });
    expect(plageHistoires({ min: 3, max: 5 }, 0, 4)).toEqual({ min: 0, max: 5 });
  });
  it("n'abaisse jamais le maximum", () => {
    expect(plageHistoires({ min: 0, max: 1 }, 1, 6).max).toBe(1);
  });
});

describe("la recette est servie à A1, A3, A4, E2, E3 et E5", () => {
  for (const cle of ETAPES) {
    it(`${cle} : deux styles donnent deux blocs différents`, () => {
      const a = consignesClarte(cle, contexte(cle, DIALOGUE));
      const b = consignesClarte(cle, contexte(cle, FRONTALE));
      expect(a).not.toBeNull();
      expect(b).not.toBeNull();
      expect(a).not.toBe(b);
      // E3 ne reçoit pas le champ « Ouverture » (PR 62, point 5) : on reconnaît le style au moteur.
      const marque = cle.startsWith("E3") ? "moteur" : "ouverture";
      expect(a).toContain(DIALOGUE[marque]);
      expect(b).toContain(FRONTALE[marque]);
      expect(a).not.toContain(FRONTALE[marque]);
    });
  }

  it("A1, A3 et E5 n'ont pas de bloc sans recette ; A4, E2, E3 gardent le leur", () => {
    for (const cle of ["A1:candidat:1", "A3", "E5"]) {
      expect(consignesClarte(cle, contexte(cle, null)), cle).toBeNull();
    }
    for (const cle of ["A4", "E2:chapitre:1", "E3:chapitre:1"]) {
      expect(consignesClarte(cle, contexte(cle, null)), cle).not.toBeNull();
    }
  });

  it("le bloc ne contient aucun nom de livre ou d'auteur : seulement la recette", () => {
    for (const cle of ETAPES) {
      const bloc = consignesClarte(cle, contexte(cle, DIALOGUE)) ?? "";
      expect(bloc, cle).not.toMatch(/d'après le livre|inspiré de|auteur de/i);
    }
  });
});

describe("E2 : la recette remplace la règle de scène concrète", () => {
  it("sans recette : la règle « Reste concret » reste, inchangée", () => {
    const bloc = consignesClarte("E2:chapitre:1", contexte("E2:chapitre:1", null)) ?? "";
    expect(bloc).toContain(
      "- Reste concret : une situation, un geste, un objet que le lecteur reconnaît.",
    );
    expect(bloc).not.toContain("RECETTE DE STYLE");
  });

  it("avec recette : la règle de scène concrète disparaît, la recette le dit, le sujet reste nommé tôt", () => {
    const bloc = consignesClarte("E2:chapitre:1", contexte("E2:chapitre:1", DIALOGUE)) ?? "";
    expect(bloc).not.toContain("- Reste concret");
    expect(bloc).toMatch(/recette[^\n]*remplace[^\n]*(scène concrète|règle d'ouverture)/i);
    expect(bloc).toContain(DIALOGUE.ouverture);
    expect(bloc).toMatch(/Nomme le sujet du livre dès les premières phrases/);
    expect(bloc).toMatch(/Finis sur la question du lecteur/i);
  });
});

describe("E3 : la question reçoit sa réponse DANS le chapitre (arbitrage du pilote)", () => {
  const e3 = (n = 1): string =>
    consignesClarte(`E3:chapitre:${n}`, contexte(`E3:chapitre:${n}`, null)) ?? "";

  it("la question est posée tôt et sa réponse claire est donnée dans le chapitre", () => {
    expect(e3()).toMatch(/réponse claire[^\n]*dans le chapitre/i);
  });

  it("seule la tension entre chapitres reste ouverte, par la dernière phrase", () => {
    const bloc = e3();
    expect(bloc).toMatch(/tension entre les chapitres/i);
    expect(bloc).toMatch(/dernière phrase/i);
    expect(bloc).toContain("donnant envie de lire la suite");
    expect(bloc).not.toContain("résolue plus loin");
    expect(bloc).not.toMatch(/sans faire attendre, puis suis la fiche/);
  });

  it("dernier chapitre : la réponse est donnée, le livre est conclu, aucune suite annoncée", () => {
    const bloc = e3(2);
    expect(bloc).toMatch(/réponse claire[^\n]*dans le chapitre/i);
    expect(bloc).toMatch(/conclus le livre/);
    expect(bloc).not.toContain("donnant envie de lire la suite");
  });
});

describe("E3 ne reçoit pas le champ « Ouverture » (PR 62, point 5)", () => {
  it("E3 : aucun champ Ouverture, les quatre autres y sont ; E2 garde l'Ouverture", () => {
    const e3 = consignesClarte("E3:chapitre:1", contexte("E3:chapitre:1", DIALOGUE)) ?? "";
    expect(e3).not.toContain("- Ouverture :");
    expect(e3).not.toContain(DIALOGUE.ouverture);
    for (const m of [DIALOGUE.moteur, DIALOGUE.placeDuPrincipe, DIALOGUE.fin]) {
      expect(e3).toContain(m);
    }
    expect(e3).toMatch(/1 à 2 histoires/);
    const e2 = consignesClarte("E2:chapitre:1", contexte("E2:chapitre:1", DIALOGUE)) ?? "";
    expect(e2).toContain("- Ouverture :");
    expect(e2).toContain(DIALOGUE.ouverture);
  });
});

describe("empreinte : la recette y entre, pas le texte des règles", () => {
  const cle = "E3:chapitre:1";

  it("deux styles = deux empreintes", () => {
    expect(empreinteClarte(cle, contexte(cle, DIALOGUE))).not.toEqual(
      empreinteClarte(cle, contexte(cle, FRONTALE)),
    );
    for (const k of ETAPES) {
      expect(empreinteClarte(k, contexte(k, DIALOGUE)), k).not.toEqual(
        empreinteClarte(k, contexte(k, FRONTALE)),
      );
    }
  });

  it("sans recette : l'empreinte d'avant 4a.3-B, inchangée", () => {
    expect(empreinteClarte("A4", contexte("A4", null)).clarte).toBe(VERSION_CLARTE);
    expect(empreinteClarte("A4", contexte("A4", undefined)).clarte).toBe(VERSION_CLARTE);
    expect(empreinteClarte("A3", contexte("A3", null))).toEqual({});
    expect(empreinteClarte("E5", contexte("E5", null))).toEqual({});
  });

  it("règle reformulée = même empreinte (l'empreinte ne porte aucune phrase des règles)", () => {
    const e = JSON.stringify(empreinteClarte(cle, contexte(cle, DIALOGUE)));
    expect(e).not.toContain("facile à lire dès 12 ans");
    expect(e).not.toContain("CONSIGNES DE CE LIVRE");
    expect(e).not.toContain("RECETTE DE STYLE");
    expect(e).toContain(DIALOGUE.moteur);
  });

  it("une recette sans effet sur un bloc absent : pas d'empreinte pour une étape sans bloc", () => {
    expect(empreinteClarte("Z5", contexte("A4", DIALOGUE))).toEqual({});
  });
});

describe("la plage d'histoires de la recette contrôle les fiches d'A4", () => {
  const R4 = {
    stories: ["s01", "s02", "s03"].map((id) => ({ id, title: id, angle: "a", text: "Texte." })),
  };
  const defauts = (recette: RecetteStyle | null, reservees: string[][]): string => {
    const base = contexte("A4", recette);
    const sorties = new Map(base.outputs);
    const ctx: RunContext = { ...base, outputs: sorties };
    sorties.set("R4", R4);
    sorties.set("A4", {
      totalTargetWords: reservees.length * 2_000,
      wordBudgetNote: "ok",
      briefs: reservees.map((ids, i) => ({
        position: i + 1,
        workingTitle: `C${i + 1}`,
        brief: {
          objective: "o",
          promise: "p",
          targetWords: 2_000,
          clarte: {
            ...FICHE,
            reprend: i === 0 ? "rien" : "x",
            prepare: i === 1 ? "rien" : "y",
            histoiresReservees: ids,
          },
        },
      })),
    });
    return controlerFichesA4(ctx, sorties.get("A4")).join("\n");
  };

  it("trop d'histoires réservées dans un chapitre : défaut cité", () => {
    expect(defauts(FRONTALE, [["s01", "s02"], []])).toMatch(/Chapitre 1[^\n]*2 histoire/);
  });

  it("pas assez d'histoires réservées : défaut cité", () => {
    const exigeUne: RecetteStyle = { ...DIALOGUE, histoiresParChapitre: { min: 1, max: 1 } };
    expect(defauts(exigeUne, [["s01"], []])).toMatch(/Chapitre 2[^\n]*0 histoire/);
  });

  it("le minimum baisse quand R4 ne fournit pas assez d'histoires pour tous les chapitres", () => {
    const exigeTrois: RecetteStyle = { ...DIALOGUE, histoiresParChapitre: { min: 3, max: 5 } };
    expect(defauts(exigeTrois, [["s01"], ["s02"]])).toBe("");
  });

  it("sans recette : aucune plage imposée", () => {
    expect(defauts(null, [["s01", "s02", "s03"], []])).toBe("");
  });
});
