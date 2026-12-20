/**
 * Plan « clarte-1 » : schémas dessinés et jugés AVANT l'assemblage, contrôle des schémas
 * après le double jury (6.2-B2, D-197). Sans l'option, le plan reste celui d'avant.
 */
import { describe, expect, it } from "vitest";
import { validatePlan } from "./dag";
import { buildRunPlan } from "./plan";
import { buildUpdateRunPlan } from "./plan-partiel";
import { launchOptionsSchema } from "../schemas/launch";
import { moldConfigSchema, moldStructureSchema } from "../schemas/mold";

const moule = moldConfigSchema.parse({
  key: "essai",
  structure: moldStructureSchema.parse({
    items: [
      { kind: "preambule", presence: "required", targetWords: 500 },
      { kind: "introduction", presence: "required", targetWords: 900 },
      { kind: "chapitre", presence: "required" },
      { kind: "conclusion", presence: "required", targetWords: 800 },
      { kind: "essentiel", presence: "required", targetWords: 1_200 },
    ],
  }),
  wordsPerChapter: { min: 2_200, max: 3_000 },
});

const plan = (extra: Record<string, unknown> = {}) =>
  buildRunPlan({
    options: launchOptionsSchema.parse({
      title: "Livre",
      forcedChapters: 3,
      formats: ["ebook", "print"],
      ...extra,
    }),
    mold: moule,
  });

/** Toutes les étapes dont `cle` dépend, de proche en proche. */
function ancetres(steps: { key: string; dependsOn: string[] }[], cle: string): Set<string> {
  const par = new Map(steps.map((s) => [s.key, s.dependsOn]));
  const vus = new Set<string>();
  const pile = [...(par.get(cle) ?? [])];
  while (pile.length > 0) {
    const c = pile.pop() as string;
    if (vus.has(c)) continue;
    vus.add(c);
    pile.push(...(par.get(c) ?? []));
  }
  return vus;
}

describe("plan clarte-1 : schémas avant l'assemblage", () => {
  const p = plan({ chaine: "clarte-1" });
  const dep = (cle: string) => p.steps.find((s) => s.key === cle)?.dependsOn ?? [];

  it("reste valide", () => {
    expect(() => validatePlan(p.steps)).not.toThrow();
  });

  it("I2, RENDU et I5 précèdent ASSEMBLAGE (qui attend I5), et suivent la dernière pièce", () => {
    // D'abord : les deux étapes existent au plan (sinon « avant » ne veut rien dire).
    const cles = p.steps.map((x) => x.key);
    expect(cles).toContain("I5");
    expect(cles).toContain("ASSEMBLAGE");
    const avantAssemblage = ancetres(p.steps, "ASSEMBLAGE");
    expect(avantAssemblage.has("I5")).toBe(true);
    expect(avantAssemblage.has("I2:visuel:1")).toBe(true);
    expect(avantAssemblage.has("RENDU:visuel:1")).toBe(true);
    expect(ancetres(p.steps, "I2:visuel:1").has("TRIBUNAL:pieces")).toBe(true);
    // Ils n'attendent plus le double jury : il vient après l'assemblage.
    expect(ancetres(p.steps, "I2:visuel:1").has("DOUBLE-JURY")).toBe(false);
  });

  it("CONTROLE-SCHEMAS suit DOUBLE-JURY et CONTROLE-MARQUE, et la fabrication l'attend", () => {
    expect(dep("CONTROLE-SCHEMAS")).toEqual(
      expect.arrayContaining(["DOUBLE-JURY", "CONTROLE-MARQUE", "I5"]),
    );
    for (const f of p.steps.filter((s) => s.key.startsWith("FABRICATION:fr:"))) {
      expect(f.dependsOn).toContain("CONTROLE-SCHEMAS");
    }
  });

  it("CONTROLE-SCHEMAS est mécanique, sur la file des appels", () => {
    const s = p.steps.find((x) => x.key === "CONTROLE-SCHEMAS");
    expect(s?.promptKey).toBeUndefined();
    expect(s?.queue).toBe("llm");
  });

  it("la couverture I6 garde la porte d'avant (double jury, contrôle de marque)", () => {
    expect(dep("I6")).toEqual(expect.arrayContaining(["I1", "Z1", "CONTROLE-MARQUE"]));
  });

  it("sans contrôle de marque (livre de marque), CONTROLE-SCHEMAS attend le double jury", () => {
    const q = plan({ chaine: "clarte-1", brand: "livre-de-marque" });
    const s = q.steps.find((x) => x.key === "CONTROLE-SCHEMAS");
    expect(s?.dependsOn).toContain("DOUBLE-JURY");
    expect(() => validatePlan(q.steps)).not.toThrow();
  });

  it("sans l'option : pas de CONTROLE-SCHEMAS, I2 attend toujours le double jury, ASSEMBLAGE inchangé", () => {
    const a = plan();
    expect(a.steps.map((s) => s.key)).not.toContain("CONTROLE-SCHEMAS");
    expect(ancetres(a.steps, "ASSEMBLAGE").has("I2:visuel:1")).toBe(false);
    expect(a.steps.find((s) => s.key === "I2:visuel:1")?.dependsOn).toEqual(
      expect.arrayContaining(["I1", "CONTROLE-MARQUE"]),
    );
  });
});

describe("update-visuals : une mise à jour de schémas ne relance pas tout le livre (PR 61, point 6)", () => {
  const maj = (extra: Record<string, unknown>, figKeys: string[]) =>
    buildUpdateRunPlan({
      options: launchOptionsSchema.parse({
        title: "Livre",
        forcedChapters: 3,
        formats: ["ebook", "print"],
        ...extra,
      }),
      mold: moule,
      kind: "update-visuals",
      scope: { figKeys },
      visualPlan: [{ figKey: "fig-a", type: "schema" }],
    }).steps.map((s) => s.key);

  const livraison = [
    "FABRICATION:fr:ebook",
    "FABRICATION:fr:print",
    "KIT-KDP:fr",
    "PAQUET-WEB:fr",
    "CHECKPOINT-FINAL",
  ];

  it("ancienne chaîne : la liste exacte (rendu, I5, fabrication)", () => {
    expect(maj({}, ["fig-a"])).toEqual(["I2:visuel:1", "RENDU:visuel:1", "I5", ...livraison]);
  });

  it("clarte-1 : la liste exacte, ni W4, W5, W6, ni jury, ni correction globale", () => {
    expect(maj({ chaine: "clarte-1" }, ["fig-a"])).toEqual([
      "I2:visuel:1",
      "RENDU:visuel:1",
      "I5",
      "CONTROLE-SCHEMAS",
      ...livraison,
    ]);
  });

  it("clarte-1 avec une langue traduite : les étapes de traduction restent hors du plan", () => {
    const etapes = maj({ chaine: "clarte-1", locales: ["fr", "en"] }, ["fig-a"]);
    expect(etapes).not.toContain("T1:en");
    expect(etapes.filter((k) => /^(ASSEMBLAGE|W4|W5|W6|DOUBLE-JURY|U1|U5)/.test(k))).toEqual([]);
  });
});

describe("autres langues en clarte-1 (PR 61, point 7)", () => {
  it("T1:<langue> attend aussi CONTROLE-SCHEMAS : on ne traduit pas un schéma qui va changer", () => {
    const p = plan({ chaine: "clarte-1", locales: ["fr", "en"] });
    expect(p.steps.find((s) => s.key === "T1:en")?.dependsOn).toContain("CONTROLE-SCHEMAS");
    expect(() => validatePlan(p.steps)).not.toThrow();
  });
  it("sans l'option, T1:<langue> garde ses dépendances d'avant", () => {
    const a = plan({ locales: ["fr", "en"] });
    expect(a.steps.find((s) => s.key === "T1:en")?.dependsOn).not.toContain("CONTROLE-SCHEMAS");
  });
});
