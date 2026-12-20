/**
 * 4a.2-B : faits sûrs et histoires honnêtes, branchés sous l'option `clarte-1`.
 * Fixtures et noms inventés : aucun texte de livre tiers, aucune donnée personnelle.
 */
import { describe, expect, it } from "vitest";
import {
  buildRunPlan,
  launchBriefSchema,
  launchOptionsSchema,
  moldConfigSchema,
  moldStructureSchema,
  type ChapterBriefsPlan,
} from "@bookforge/shared";
import { faitsEcartes, histoiresConnues, resolveVariables, type RunContext } from "../context";
import { consignesClarte } from "./consignes";
import { controlerFiches } from "./fiche";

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

const fait = (id: string, claim: string, url: string) => ({
  id,
  claim,
  critical: false,
  reliability: 0.8,
  source: { url, title: `Page ${id}`, date: "2024-01-01" },
  quote: `Citation de ${id}`,
});

const R2 = {
  facts: [
    fait("f-sur", "Fait CONFIRME_X", "https://exemple.test/a"),
    fait("f-faux", "Fait REFUTE_X", "https://exemple.test/b"),
    fait("f-prudent", "Fait PRECAUTION_X", "https://exemple.test/c"),
    fait("f-libre", "Fait NONRECOUPE_X", "https://exemple.test/d"),
  ],
};
const R3 = {
  facts: [
    { factId: "f-sur", status: "confirme", note: "ok" },
    { factId: "f-faux", status: "refute", note: "faux" },
    { factId: "f-prudent", status: "precaution", note: "NOTE_PRUDENCE_X" },
  ],
};
const R4 = {
  stories: [
    { id: "s01", title: "Histoire sourcée", angle: "a", summary: "RESUME_SOURCE_X" },
    { id: "s02", title: "Histoire sur le faux", angle: "b", summary: "RESUME_FAUX_X" },
  ],
};

const brief = launchBriefSchema.parse({
  version: 1,
  sujet: "Un sujet",
  lecteur: "Un lecteur",
  promesse: "Une promesse",
  style: { cle: "profil" },
  histoires: [
    { texte: "RECIT_VECU_X dans le garage.", origine: "auteur" },
    { texte: "RECIT_IMAGINE_X une ville.", origine: "auteur" },
  ],
  faits: [{ texte: "FAIT_AUTEUR_X vaut 42.", origine: "auteur" }],
  mode: "api",
  nomAuteur: "Auteur Test",
  biographie: { texte: "Bio.", versionFiche: "v1" },
  chaine: "clarte-1",
});

function fiche(surcharge: object = {}) {
  return {
    principe: "P.",
    questionLecteur: "Q ?",
    reponse: "R.",
    reprend: "rien",
    prepare: "rien",
    histoiresReservees: [] as string[],
    motsExpliques: [],
    ...surcharge,
  };
}

function contexte(
  cle: string,
  opts: { chaine?: boolean; fiche?: object; journal?: RunContext["journal"] } = {},
): RunContext {
  const chaine = opts.chaine ?? true;
  const options = launchOptionsSchema.parse({
    title: "Livre",
    forcedChapters: 1,
    ...(chaine ? { chaine: "clarte-1" } : {}),
  });
  const plan = buildRunPlan({ options, mold: moule });
  const base = plan.steps.find((s) => s.key === "E3:chapitre:1");
  if (base === undefined) throw new Error("E3:chapitre:1");
  const step = { ...base, key: cle };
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
      ["R2", R2],
      ["R3", R3],
      ["R4", R4],
      ["R1", { sources: [] }],
      [
        "A5",
        {
          visuals: [
            {
              figKey: "fig-1",
              chapterPosition: 1,
              type: "chart",
              title: "T",
              singleMessage: "M",
              factIds: ["f-sur", "f-faux"],
              placement: "p",
              justification: "j",
            },
          ],
          totalVisuals: 1,
          ratioNote: "1",
          droppedIdeas: [],
        },
      ],
      [
        "A4",
        {
          totalTargetWords: 2_000,
          wordBudgetNote: "ok",
          briefs: [
            {
              position: 1,
              workingTitle: "C1",
              brief: {
                objective: "o",
                promise: "p",
                targetWords: 2_000,
                clarte: fiche(opts.fiche),
              },
            },
          ],
        },
      ],
    ]),
    pieces: [],
    glossary: [],
    approvedGlossary: [],
    glossaryEntries: [],
    piecesSource: [],
    launchBrief: chaine ? brief : null,
    ...(opts.journal ? { journal: opts.journal } : {}),
  };
}

const lire = (cle: string, variable: string, ctx = contexte(cle)): string =>
  resolveVariables([variable], ctx)[variable] as string;

describe("un fait réfuté est absent des demandes (E2, E3, E5, W5, I3)", () => {
  for (const [cle, variable] of [
    ["E2:chapitre:1", "facts"],
    ["E3:chapitre:1", "facts"],
    ["E5", "facts"],
    ["W5", "facts"],
    ["I3:graphique:1", "factsForVisual"],
    ["A4", "factsDigest"],
    ["N2", "researchFindings"],
  ] as const) {
    it(`${cle} (${variable}) : fait réfuté absent, fait confirmé présent`, () => {
      const texte = lire(cle, variable);
      expect(texte).not.toContain("REFUTE_X");
      expect(texte).not.toContain("f-faux");
      expect(texte).toContain(variable === "factsForVisual" ? "f-sur" : "CONFIRME_X");
    });
  }

  it("sans l'option : le fait réfuté reste là (ancienne chaîne inchangée)", () => {
    const ctx = contexte("E3:chapitre:1", { chaine: false });
    expect(lire("E3:chapitre:1", "facts", ctx)).toContain("REFUTE_X");
    expect(
      lire("I3:graphique:1", "factsForVisual", contexte("I3:graphique:1", { chaine: false })),
    ).toContain("f-faux");
  });

  it("R3 reçoit toujours TOUS les faits", () => {
    const texte = lire("R3", "factsToCrossCheck");
    expect(texte).toContain("f-faux");
    expect(texte).toContain("REFUTE_X");
  });

  it("faitsEcartes rend les identifiants écartés, rien sans l'option", () => {
    expect(faitsEcartes(contexte("A4"))).toEqual(["f-faux"]);
    expect(faitsEcartes(contexte("A4", { chaine: false }))).toEqual([]);
  });
});

describe("la réserve est visible", () => {
  it("un fait en précaution et un fait non recoupé portent une réserve", () => {
    const texte = lire("E3:chapitre:1", "facts");
    expect(texte).toContain("NOTE_PRUDENCE_X");
    expect(texte).toMatch(/Non recoupé/);
    // Le fait confirmé n'en porte pas.
    const sur = (JSON.parse(texte) as { facts: { id: string; reserve?: string }[] }).facts.find(
      (f) => f.id === "f-sur",
    );
    expect(sur?.reserve).toBeUndefined();
  });
});

describe("histoires : statut et consigne, récits de l'auteur", () => {
  it("un récit de l'auteur garde son statut jusqu'à E3", () => {
    const ctx = contexte("E3:chapitre:1", {
      fiche: fiche({ histoiresReservees: ["auteur-1", "auteur-2"] }),
    });
    const texte = lire("E3:chapitre:1", "chapterStories", ctx);
    expect(texte).toContain("RECIT_VECU_X");
    expect(texte).toContain("racontee");
    // Le brief ne porte pas de nature « inventée » : les deux récits sont « racontee ».
    expect(texte).not.toContain("inventee");
    expect(texte).toMatch(/n'ajoute rien/);
    expect(texte).toMatch(/noms sont changés/);
  });

  it("une histoire R4 sourcée porte son statut et sa consigne ; celle fondée sur un fait réfuté est écartée", () => {
    const r4 = {
      stories: [
        { ...R4.stories[0], source: { url: "https://exemple.test/h1" } },
        { ...R4.stories[1], source: { url: "https://exemple.test/b" } },
      ],
    };
    const ctx = contexte("E3:chapitre:1", { fiche: fiche({ histoiresReservees: ["s01", "s02"] }) });
    (ctx.outputs as Map<string, unknown>).set("R4", r4);
    const texte = lire("E3:chapitre:1", "chapterStories", ctx);
    expect(texte).toContain("sourcee");
    expect(texte).toContain("RESUME_SOURCE_X");
    expect(texte).not.toContain("RESUME_FAUX_X");
    const a4 = lire("A4", "stories", ctx);
    expect(a4).not.toContain("RESUME_FAUX_X");
    expect(a4).toContain("auteur-1");
  });

  it("les récits de l'auteur sont des histoires connues, seulement en clarte-1", () => {
    expect(histoiresConnues(contexte("A4"))).toEqual(
      expect.arrayContaining(["s01", "s02", "auteur-1", "auteur-2"]),
    );
    expect(histoiresConnues(contexte("A4", { chaine: false }))).toEqual(["s01", "s02"]);
  });

  it("aucun texte d'histoire dans les journaux", () => {
    const evenements: string[] = [];
    const ctx = contexte("E3:chapitre:1", {
      fiche: fiche({ histoiresReservees: ["auteur-1", "s01"] }),
      journal: (e, d) => evenements.push(`${e} ${JSON.stringify(d)}`),
    });
    lire("E3:chapitre:1", "chapterStories", ctx);
    lire("A4", "stories", ctx);
    const tout = evenements.join("\n");
    expect(tout).not.toContain("RECIT_VECU_X");
    expect(tout).not.toContain("RESUME_SOURCE_X");
  });
});

describe("blocs de consignes", () => {
  it("R4 : ne recherche pas à nouveau les récits de l'auteur, sans les recopier", () => {
    const bloc = consignesClarte("R4", contexte("R4")) ?? "";
    expect(bloc).toMatch(/auteur-1/);
    expect(bloc).toMatch(/ne les recherche pas/i);
    expect(bloc).not.toContain("RECIT_VECU_X");
  });

  it("R1, R2, R3 : les faits de l'auteur partent « à vérifier », jamais établis", () => {
    for (const cle of ["R1", "R2", "R3"]) {
      const bloc = consignesClarte(cle, contexte(cle)) ?? "";
      expect(bloc, cle).toContain("FAIT_AUTEUR_X");
      expect(bloc, cle).toMatch(/à vérifier/i);
      expect(bloc, cle).toMatch(/jamais pour établis/i);
    }
  });

  it("E2, E3, W5 : consigne sur le statut des histoires et la réserve des faits", () => {
    for (const cle of ["E2:chapitre:1", "E3:chapitre:1"]) {
      const bloc = consignesClarte(cle, contexte(cle)) ?? "";
      expect(bloc, cle).toMatch(/statut/i);
      expect(bloc, cle).toMatch(/réserve/i);
    }
    const w5 = consignesClarte("W5", contexte("W5")) ?? "";
    expect(w5).toMatch(/réserve/i);
  });

  it("sans l'option : aucun bloc pour R1 à R4 ni W5", () => {
    for (const cle of ["R1", "R2", "R3", "R4", "W5"]) {
      expect(consignesClarte(cle, contexte(cle, { chaine: false })), cle).toBeNull();
    }
  });

  it("les accolades doubles d'un fait de l'auteur sont neutralisées", () => {
    const ctx = contexte("R1");
    ctx.launchBrief = launchBriefSchema.parse({
      ...brief,
      faits: [{ texte: "Un {{secret}} ici.", origine: "auteur" }],
    });
    expect(consignesClarte("R1", ctx)).not.toContain("{{");
  });
});

describe("A4 : un brief qui cite un fait écarté est un défaut", () => {
  const sortie = (factIds: string[]): ChapterBriefsPlan =>
    ({
      totalTargetWords: 2_000,
      wordBudgetNote: "ok",
      briefs: [
        {
          position: 1,
          workingTitle: "C1",
          brief: {
            objective: "o",
            promise: "p",
            targetWords: 2_000,
            factIds,
            clarte: fiche(),
          },
        },
      ],
    }) as unknown as ChapterBriefsPlan;

  it("fait écarté cité : défaut en français", () => {
    const defauts = controlerFiches(sortie(["f-faux", "f-sur"]), {
      histoiresConnues: [],
      faitsEcartes: ["f-faux"],
    });
    expect(defauts.join("\n")).toMatch(/Chapitre 1[^\n]*f-faux[^\n]*écarté/);
  });

  it("aucun fait écarté cité, ou paramètre absent : aucun défaut", () => {
    expect(
      controlerFiches(sortie(["f-sur"]), { histoiresConnues: [], faitsEcartes: ["f-faux"] }),
    ).toEqual([]);
    expect(controlerFiches(sortie(["f-faux"]), { histoiresConnues: [] })).toEqual([]);
  });
});
