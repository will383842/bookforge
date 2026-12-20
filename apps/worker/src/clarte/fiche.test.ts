import { readFileSync } from "node:fs";
import { chapterBriefsSchema, type ChapterBriefsPlan } from "@bookforge/shared";
import { describe, expect, it } from "vitest";

import { controlerFiches } from "./fiche";

type Clarte = NonNullable<ChapterBriefsPlan["briefs"][number]["brief"]["clarte"]>;

function clarte(surcharge: Partial<Clarte> = {}): Clarte {
  return {
    principe: "Principe.",
    questionLecteur: "Question ?",
    reponse: "Réponse.",
    reprend: "Le chapitre d'avant.",
    prepare: "Le chapitre d'après.",
    histoiresReservees: [],
    motsExpliques: [],
    ...surcharge,
  };
}

function sortie(fiches: Array<Clarte | undefined>, extra: object = {}): ChapterBriefsPlan {
  return chapterBriefsSchema.parse({
    briefs: fiches.map((c, i) => ({
      position: i + 1,
      workingTitle: `C${i + 1}`,
      brief: { objective: "o", promise: "p", targetWords: 1000, ...(c ? { clarte: c } : {}) },
    })),
    totalTargetWords: fiches.length * 1000,
    wordBudgetNote: "ok",
    ...extra,
  });
}

const connues = ["h1", "h2"];

describe("controlerFiches numérote par position (PR 51, point 11)", () => {
  it("des briefs rendus dans le désordre : le numéro cité et les « rien » suivent la position", () => {
    const base = sortie([clarte({ reprend: "rien" }), clarte({}), clarte({ prepare: "rien" })]);
    const [un, deux, trois] = base.briefs;
    if (un === undefined || deux === undefined || trois === undefined) throw new Error("briefs");
    // Même contenu, autre ordre dans le tableau : le rang ne dit plus la position.
    const desordre = { ...base, briefs: [trois, un, deux] };
    expect(controlerFiches(desordre, { histoiresConnues: [] })).toEqual([]);

    const sansFiche = {
      ...base,
      briefs: [trois, { ...deux, brief: { ...deux.brief, clarte: undefined } }, un],
    };
    expect(controlerFiches(sansFiche, { histoiresConnues: [] })).toEqual([
      "Chapitre 2 : la fiche de clarté est absente.",
    ]);
  });
});

describe("controlerFiches : moule sans tension entre chapitres (PR 51, point 1)", () => {
  it("accepte « rien » pour reprend et prepare à tous les chapitres", () => {
    const s = sortie([
      clarte({ reprend: "rien", prepare: "rien" }),
      clarte({ reprend: "rien", prepare: "rien" }),
      clarte({ reprend: "rien", prepare: "rien" }),
    ]);
    expect(controlerFiches(s, { histoiresConnues: [], tensionEntreChapitres: false })).toEqual([]);
    expect(controlerFiches(s, { histoiresConnues: [] }).length).toBeGreaterThan(0);
  });
});

describe("controlerFiches (4a.4-A)", () => {
  it("accepte des fiches complètes", () => {
    const s = sortie([
      clarte({ reprend: "rien", histoiresReservees: ["h1"] }),
      clarte({ prepare: "rien" }),
    ]);
    expect(controlerFiches(s, { histoiresConnues: connues })).toEqual([]);
  });

  it("signale une fiche absente, en français, avec le numéro du chapitre", () => {
    const s = sortie([clarte({ reprend: "rien" }), undefined]);
    const d = controlerFiches(s, { histoiresConnues: connues });
    expect(d).toHaveLength(1);
    expect(d[0]).toMatch(/chapitre 2/i);
    expect(d[0]).toMatch(/fiche/i);
  });

  it("signale une histoire inconnue", () => {
    const s = sortie([clarte({ reprend: "rien", prepare: "rien", histoiresReservees: ["zzz"] })]);
    const d = controlerFiches(s, { histoiresConnues: connues });
    expect(d.join(" ")).toMatch(/zzz/);
  });

  it("« rien » n'est admis que pour reprend du chapitre 1 et prepare du dernier", () => {
    const s = sortie([
      clarte({ reprend: "rien", prepare: "rien" }),
      clarte({ reprend: "Rien", prepare: "rien" }),
    ]);
    const d = controlerFiches(s, { histoiresConnues: connues });
    expect(d.some((x) => /chapitre 1/i.test(x) && /`prepare`/.test(x))).toBe(true);
    expect(d.some((x) => /chapitre 2/i.test(x) && /`reprend`/.test(x))).toBe(true);
    expect(d).toHaveLength(2);
  });

  it("signale un nombre d'éléments de titre différent de celui annoncé", () => {
    const s = sortie([clarte({ reprend: "rien", prepare: "rien" })], { elementsTitre: ["a", "b"] });
    expect(controlerFiches(s, { histoiresConnues: connues, nombreTitre: 3 }).join(" ")).toMatch(
      /titre/i,
    );
    expect(controlerFiches(s, { histoiresConnues: connues, nombreTitre: 2 })).toEqual([]);
  });

  it("signale elementsTitre absent quand un nombre est annoncé", () => {
    const s = sortie([clarte({ reprend: "rien", prepare: "rien" })]);
    expect(controlerFiches(s, { histoiresConnues: connues, nombreTitre: 3 }).join(" ")).toMatch(
      /titre/i,
    );
  });

  it("signale un nombre d'histoires hors de la plage demandée", () => {
    const s = sortie([clarte({ reprend: "rien", prepare: "rien", histoiresReservees: ["h1"] })]);
    const d = controlerFiches(s, {
      histoiresConnues: connues,
      nombreHistoires: { min: 2, max: 3 },
    });
    expect(d.join(" ")).toMatch(/histoire/i);
    expect(
      controlerFiches(s, { histoiresConnues: connues, nombreHistoires: { min: 1, max: 2 } }),
    ).toEqual([]);
  });

  it("la vraie fixture A4 (sans fiche de clarté) reste valide et ne reçoit que « fiche absente »", () => {
    const brut = JSON.parse(
      readFileSync(
        new URL(
          "../../../../packages/llm/fixtures/livre-dor/A4-briefs-chapitres.json",
          import.meta.url,
        ),
        "utf8",
      ),
    ) as unknown;
    const r = chapterBriefsSchema.safeParse(brut);
    expect(r.success).toBe(true);
    if (!r.success) return;
    const d = controlerFiches(r.data, { histoiresConnues: [] });
    expect(d.length).toBe(r.data.briefs.length);
    for (const x of d) expect(x).toMatch(/fiche de clarté est absente/);
  });
});
