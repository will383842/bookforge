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
  chercherRenvoi,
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
      "Intro.\n\nLe schéma ci-dessous résume les trois gestes.\n\n{{fig:fig-prepare}}\n\nSuite.";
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

describe("retrait prudent du texte (PR 61, points 4 et 5)", () => {
  const F = "fig-f";
  const avant = (phrase: string) => `Intro.\n\n${phrase}\n\n{{fig:${F}}}\n\nSuite.`;

  it.each([
    "Le courage figure parmi les vertus utiles.",
    "Elle avait le dessin dans la peau depuis l'enfance.",
    "Avec 1.5 heure par jour, le schéma devient une habitude.",
  ])("« %s » n'est JAMAIS prise pour un renvoi : texte gardé, doute signalé", (phrase) => {
    const r = chercherRenvoi(avant(phrase), F);
    expect(r.phrase).toBeUndefined();
    expect(r.doute).toBe(true);
  });

  it.each([
    "Regarde le schéma et débranche ton disque avant de continuer.",
    "Regarde le schéma puis note tes trois copies sur une feuille.",
    "Regarde le schéma, puis recommence.",
    "Regarde le schéma ci-dessous : il résume tout.",
    "Observe le schéma ci-dessous; ensuite, agis.",
    "Le schéma ci-dessous résume les gestes et te dit quoi faire.",
    "Le schéma suivant montre les trois copies à faire avant de partir.",
    "Voir le schéma pour comprendre.",
  ])(
    "« %s » n'est pas un renvoi pur (PR 61, 2e passage, point 2) : la phrase est GARDÉE, le doute est signalé",
    (phrase) => {
      const r = chercherRenvoi(avant(phrase), F);
      expect(r.phrase).toBeUndefined();
      expect(r.doute).toBe(true);
    },
  );

  it("balise au milieu d'une phrase : aucune suppression de phrase, signalé", () => {
    const t = `Intro.\n\nComme le montre le schéma {{fig:${F}}} chaque étape compte.\n\nSuite.`;
    const r = chercherRenvoi(t, F);
    expect(r.phrase).toBeUndefined();
    expect(r.baliseDansPhrase).toBe(true);
  });

  it.each([
    "Voir le schéma ci-dessous.",
    "Regarde le schéma suivant.",
    "Observez la figure ci-dessus.",
    "Le schéma ci-dessous résume les trois gestes.",
    "Ce schéma illustre le cycle.",
    "Le schéma suivant montre l'ordre à suivre.",
  ])("le renvoi pur « %s » est reconnu (avant la balise)", (phrase) => {
    const r = chercherRenvoi(avant(phrase), F);
    expect(r.phrase).toBe(phrase);
    expect(r.doute).toBe(false);
  });

  it("cherche aussi APRÈS la balise (sous la légende)", () => {
    const t = `Intro.\n\n{{fig:${F}}}\nFigure 3 — Les trois gestes.\n\nLe schéma ci-dessus résume la méthode.\n\nSuite.`;
    const r = chercherRenvoi(t, F);
    expect(r.phrase).toBe("Le schéma ci-dessus résume la méthode.");
    expect(r.doute).toBe(false);
  });

  it("le découpage ne coupe ni « 1.5 » ni une abréviation : le paragraphe reste à plusieurs phrases, gardé", () => {
    const t = avant(
      "Il faut 1.5 heure, selon M. Durand et le Dr. Martin. Voir le schéma ci-dessous.",
    );
    expect(chercherRenvoi(t, F).phrase).toBeUndefined();
    expect(chercherRenvoi(t, F).doute).toBe(true);
  });

  it("plusieurs candidates (avant et après) : on ne devine pas, doute signalé", () => {
    const t = `Voir le schéma ci-dessous.\n\n{{fig:${F}}}\n\nLe schéma suivant résume tout.`;
    const r = chercherRenvoi(t, F);
    expect(r.phrase).toBeUndefined();
    expect(r.doute).toBe(true);
  });
});

describe("PR 61 finitions, point 1 : la phrase de renvoi n'est ôtée que si elle est seule", () => {
  const F = "fig-f";
  const garde = (t: string) => {
    const r = chercherRenvoi(t, F);
    expect(r.phrase).toBeUndefined();
    expect(r.doute).toBe(true);
  };
  it("élément de liste numérotée : gardé", () => {
    garde(`1. Regarde le schéma ci-dessous.\n2. Débranche le disque.\n\n{{fig:${F}}}\n\nSuite.`);
    garde(`Intro.\n\n1. Regarde le schéma ci-dessous.\n\n{{fig:${F}}}\n\nSuite.`);
  });
  it("élément de liste à puces : gardé", () => {
    garde(`Intro.\n\n- Regarde le schéma ci-dessous.\n\n{{fig:${F}}}\n\nSuite.`);
    garde(`Intro.\n\n{{fig:${F}}}\n\n* Regarde le schéma ci-dessous.\n\nSuite.`);
  });
  it("phrase suivie d'une autre dans le même paragraphe : gardée", () => {
    garde(`Intro.\n\nRegarde le schéma. Il montre les trois copies.\n\n{{fig:${F}}}\n\nSuite.`);
  });
  it("phrase précédée d'une autre dans le même paragraphe : gardée", () => {
    garde(`Intro.\n\nTu hésites ? Regarde le schéma ci-dessous.\n\n{{fig:${F}}}\n\nSuite.`);
  });
  it("deux schémas autour de la même phrase : gardée", () => {
    garde(`Intro.\n\n{{fig:autre}}\n\nRegarde le schéma ci-dessous.\n\n{{fig:${F}}}\n\nSuite.`);
    garde(`Intro.\n\n{{fig:${F}}}\n\nRegarde le schéma ci-dessous.\n\n{{fig:autre}}`);
  });
  it("même phrase en anglais : gardée", () => {
    garde(`Intro.\n\nSee the diagram below.\n\n{{fig:${F}}}\n\nSuite.`);
    garde(`Intro.\n\nLook at the diagram below. It shows three copies.\n\n{{fig:${F}}}\n\nSuite.`);
  });
  it("seule, hors liste, sans autre balise : toujours retirée", () => {
    const r = chercherRenvoi(
      `Intro.\n\nRegarde le schéma ci-dessous.\n\n{{fig:${F}}}\n\nSuite.`,
      F,
    );
    expect(r.phrase).toBe("Regarde le schéma ci-dessous.");
  });
});

describe("PR 61, dernières corrections, point 2 : une phrase de renvoi voisine d'autres éléments reste", () => {
  const F = "fig-f";
  const garde = (t: string) => {
    const r = chercherRenvoi(t, F);
    expect(r.phrase).toBeUndefined();
    expect(r.doute).toBe(true);
  };
  it("une autre balise {{fig:}} dans le MÊME paragraphe que la balise retirée : phrase gardée", () => {
    garde(`Intro.\n\nVoir le schéma ci-dessous.\n\n{{fig:${F}}}\n{{fig:autre-figure}}\n\nSuite.`);
    garde(
      `Intro.\n\n{{fig:autre-figure}}\n{{fig:${F}}}\n\nLe schéma suivant résume tout.\n\nSuite.`,
    );
  });
  it("une phrase indentée sous une puce fait partie de la liste : gardée", () => {
    garde(`Intro.\n\n- Premier geste.\n\n  Voir le schéma ci-dessous.\n\n{{fig:${F}}}\n\nSuite.`);
    garde(
      `Intro.\n\n{{fig:${F}}}\n\n- Premier geste.\n\n    Le schéma ci-dessus résume tout.\n\nSuite.`,
    );
  });
  it("une puce n'est jamais un renvoi pur (les formes exactes sont ancrées au premier mot) : la puce « - Voir le schéma ci-dessous. » est gardée, la même phrase sans puce est retirée", () => {
    garde(`Intro.\n\n- Voir le schéma ci-dessous.\n\n{{fig:${F}}}\n\nSuite.`);
    const sans = chercherRenvoi(
      `Intro.\n\nVoir le schéma ci-dessous.\n\n{{fig:${F}}}\n\nSuite.`,
      F,
    );
    expect(sans.phrase).toBe("Voir le schéma ci-dessous.");
  });
});
