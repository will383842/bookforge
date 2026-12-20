import { describe, expect, it } from "vitest";
import { chargesSchema } from "@bookforge/shared";
import { lireCharges, synthetiserQualite, verdictActuel, type VerdictLu } from "./verdicts";

/**
 * LA SYNTHÈSE DES VERDICTS — c'est elle qui écrit « Accepté » ou « Recalé » sur l'écran
 * qui décide de publier. Elle est testée AVANT d'être crue : le relecteur casseur a montré
 * qu'elle mentait de trois façons différentes, et aucune ne se voyait à l'œil.
 */

/** Une charge CANONIQUE, telle que `chargeSchema` (docs/08 §2) l'impose au Tribunal. */
const CHARGE = {
  criterion: "Promesse tenue",
  severity: "majeur" as const,
  quote: "Il existe plusieurs supports.",
  location: "Chapitre 3, paragraphe 2",
  explanation: "Deux phrases creuses qui n'apprennent rien au lecteur.",
  suggestion: "Nommer les quatre supports et donner leur coût sur cinq ans.",
};

function verdict(patch: Partial<VerdictLu> = {}): VerdictLu {
  return {
    id: "v1",
    judgeKey: "J6",
    language: "fr",
    targetType: "chapter_version",
    targetId: "version-3",
    loop: 1,
    score: 6.2,
    passed: false,
    humanOverride: false,
    charges: [CHARGE],
    ...patch,
  };
}

const PIECES = [
  { id: "chap-3", position: 3, kind: "chapitre", title: "Choisir son support", language: "fr" },
];
const VERSIONS = [{ id: "version-3", chapterId: "chap-3" }];

describe("lireCharges — la forme CANONIQUE d'un reproche (docs/08 §2)", () => {
  it("lit `explanation` et `suggestion`, les vrais noms du schéma partagé", () => {
    // Le Studio lisait `problem` et `fix`, deux champs qui n'existent nulle part. Comme sa
    // lecture était permissive, la charge passait AMPUTÉE : la citation s'affichait, le
    // reproche jamais. L'exigence UX 5 — « chaque note est cliquable vers le reproche
    // cité » — était donc rompue sur toute donnée réelle, et verte en test.
    expect(chargesSchema.safeParse([CHARGE]).success).toBe(true);

    const lues = lireCharges([CHARGE]);
    expect(lues).toHaveLength(1);
    expect(lues[0]?.probleme).toBe("Deux phrases creuses qui n'apprennent rien au lecteur.");
    expect(lues[0]?.correction).toBe(
      "Nommer les quatre supports et donner leur coût sur cinq ans.",
    );
    expect(lues[0]?.citation).toBe("Il existe plusieurs supports.");
    expect(lues[0]?.gravite).toBe("majeur");
    expect(lues[0]?.ou).toBe("Chapitre 3, paragraphe 2");
  });

  it("ignore ce qui n'est pas une liste de reproches lisibles", () => {
    expect(lireCharges(null)).toEqual([]);
    expect(lireCharges("des reproches")).toEqual([]);
    expect(lireCharges({ 0: CHARGE })).toEqual([]);
    // Un élément sans citation n'est pas un reproche : docs/08 §2 fait de la citation la
    // condition de recevabilité. L'afficher sans elle reviendrait à publier une accusation
    // que rien n'étaye.
    expect(lireCharges([{ explanation: "trop mou" }])).toEqual([]);
  });
});

describe("synthetiserQualite — la note et le verdict affichés", () => {
  it("nomme la pièce visée plutôt que l'identifiant de sa version", () => {
    const [cible] = synthetiserQualite([verdict()], PIECES, VERSIONS);
    expect(cible?.libelle).toContain("Choisir son support");
    expect(cible?.piece?.position).toBe(3);
  });

  it("retient la dernière boucle DE CHAQUE JUGE, pas la dernière boucle globale", () => {
    // Le cas normal d'une réécriture : on relance le juge qui a recalé, pas les autres.
    // En ne gardant que `loop === max(loop)`, J3 disparaissait du calcul — et une cible
    // dont un juge n'avait jamais retiré sa charge s'affichait « Accepté ».
    const [cible] = synthetiserQualite(
      [
        verdict({ id: "a", judgeKey: "J6", loop: 1, score: 6.2, passed: false }),
        verdict({ id: "b", judgeKey: "J3", loop: 1, score: 6.8, passed: false }),
        verdict({ id: "c", judgeKey: "J6", loop: 2, score: 9.0, passed: true, charges: [] }),
      ],
      PIECES,
      VERSIONS,
    );
    expect(cible?.verdicts.map((v) => v.judgeKey).sort()).toEqual(["J3", "J6"]);
    expect(cible?.passed).toBe(false);
    expect(cible?.score).toBeCloseTo((9.0 + 6.8) / 2, 5);
  });

  it("n'accepte jamais une cible sans verdict", () => {
    // `every` rend `true` sur une liste vide : un « accepté » par défaut, dans le code qui
    // décide de publier.
    expect(synthetiserQualite([], PIECES, VERSIONS)).toEqual([]);
  });

  it("garde l'arbitrage humain visible", () => {
    const [cible] = synthetiserQualite(
      [verdict({ humanOverride: true, passed: true, score: 7.9 })],
      PIECES,
      VERSIONS,
    );
    expect(cible?.verdicts[0]?.humanOverride).toBe(true);
  });

  it("compte un refus ARBITRÉ comme accepté — la même règle que le pipeline (D-086 bis)", () => {
    /**
     * Le Tribunal relit `passed || humanOverride` pour laisser la branche repartir ; cet
     * écran comptait `passed` seul. Un livre dont les treize refus avaient été arbitrés
     * — donc un livre AU CHECKPOINT — s'affichait « Recalé, en attente de réécriture »,
     * alors que plus rien n'attendait personne. L'écran contredisait l'état du run.
     */
    const [cible] = synthetiserQualite(
      [
        verdict({ id: "a", judgeKey: "J1", passed: true, score: 8.1 }),
        verdict({ id: "b", judgeKey: "T4", passed: false, humanOverride: true, score: 6.4 }),
      ],
      PIECES,
      VERSIONS,
    );
    expect(cible?.passed).toBe(true);

    // Et un refus SANS arbitrage reste un refus : l'écran ne blanchit personne.
    const [recalee] = synthetiserQualite(
      [verdict({ id: "c", judgeKey: "T4", passed: false, score: 6.4 })],
      PIECES,
      VERSIONS,
    );
    expect(recalee?.passed).toBe(false);
  });

  it("classe les cibles par libellé, pour un rapport stable d'une lecture à l'autre", () => {
    const cibles = synthetiserQualite(
      [
        verdict({ id: "a", targetId: "version-3" }),
        verdict({ id: "b", targetId: "version-1", judgeKey: "J6" }),
      ],
      [
        ...PIECES,
        { id: "chap-1", position: 1, kind: "introduction", title: "Avant tout", language: "fr" },
      ],
      [...VERSIONS, { id: "version-1", chapterId: "chap-1" }],
    );
    expect(cibles.map((c) => c.libelle)).toEqual([...cibles.map((c) => c.libelle)].sort());
  });
});

describe("un verdict d'un ancien texte n'est pas affiché comme actuel (PR 64, point 8)", () => {
  const CIBLE = "chapitre:2";
  const ACTUEL = "empreinte-du-texte-actuel";
  const ANCIEN = "empreinte-d-un-ancien-texte";
  const empreintes = new Map([[`fr:${CIBLE}`, ACTUEL]]);
  const lu = (patch: Partial<VerdictLu>): VerdictLu =>
    verdict({ targetId: CIBLE, judgeKey: "H-harmonie", ...patch });

  it("un verdict sans empreinte vaut comme avant, avec ou sans texte actuel connu", () => {
    expect(verdictActuel({ textHash: null }, ACTUEL)).toBe(true);
    expect(verdictActuel({}, ACTUEL)).toBe(true);
    expect(verdictActuel({ textHash: ANCIEN }, undefined)).toBe(true);
    const cibles = synthetiserQualite([lu({ passed: true, textHash: null })], [], [], empreintes);
    expect(cibles[0]?.passed).toBe(true);
    expect(cibles[0]?.aRejuger).toBe(false);
  });

  it("le verdict d'un autre texte n'est pas « Accepté » : la cible attend un nouveau jugement", () => {
    const cibles = synthetiserQualite(
      [lu({ passed: true, score: 9, textHash: ANCIEN })],
      [],
      [],
      empreintes,
    );
    expect(cibles[0]?.passed).toBe(false);
    expect(cibles[0]?.aRejuger).toBe(true);
    expect(cibles[0]?.verdicts[0]?.perime).toBe(true);
  });

  it("un refus d'un ancien texte ne recale pas le texte actuel, et sa note n'entre pas dans la moyenne", () => {
    const cibles = synthetiserQualite(
      [
        lu({ id: "a", loop: 1, passed: false, score: 3, textHash: ANCIEN }),
        lu({ id: "b", loop: 2, passed: true, score: 9, textHash: ACTUEL }),
      ],
      [],
      [],
      empreintes,
    );
    expect(cibles[0]?.passed).toBe(true);
    expect(cibles[0]?.score).toBe(9);
    expect(cibles[0]?.verdicts).toHaveLength(1);
    expect(cibles[0]?.verdicts[0]?.perime).toBe(false);
  });
});

describe("l'écran offre le bouton d'arbitrage sur les mêmes verdicts que le tribunal (PR 64, 2e passage, point 3)", () => {
  const CIBLE = "chapitre:2";
  const ACTUEL = "empreinte-du-texte-actuel";
  const ANCIEN = "empreinte-d-un-ancien-texte";
  const empreintes = new Map([[`fr:${CIBLE}`, ACTUEL]]);
  const chaine = new Map([
    ["L12-clarte", true],
    ["H-harmonie", true],
    ["V-voix", true],
    ["L-lecteur", false],
  ]);
  const lu = (patch: Partial<VerdictLu>): VerdictLu =>
    verdict({ targetId: CIBLE, judgeKey: "H-harmonie", ...patch });
  const arbitrables = (verdicts: VerdictLu[]): string[] =>
    (synthetiserQualite(verdicts, [], [], empreintes, chaine)[0]?.verdicts ?? [])
      .filter((ligne) => ligne.arbitrable)
      .map((ligne) => ligne.id);

  it("un refus sur le texte actuel est arbitrable", () => {
    expect(arbitrables([lu({ id: "h", passed: false, textHash: ACTUEL })])).toEqual(["h"]);
  });

  it("un accord donné sur un autre texte redevient arbitrable", () => {
    expect(
      arbitrables([lu({ id: "h", passed: false, humanOverride: true, textHash: ANCIEN })]),
    ).toEqual(["h"]);
  });

  it("un accord valable pour le texte actuel ne l'est pas", () => {
    expect(
      arbitrables([lu({ id: "h", passed: false, humanOverride: true, textHash: ACTUEL })]),
    ).toEqual([]);
  });

  it("le lecteur, non bloquant, n'offre aucun bouton", () => {
    expect(
      arbitrables([lu({ id: "l", judgeKey: "L-lecteur", passed: false, textHash: ACTUEL })]),
    ).toEqual([]);
  });

  it("verdict sans empreinte : comme avant (refus non arbitré seulement)", () => {
    const [cible] = synthetiserQualite(
      [
        lu({ id: "a", passed: false, textHash: null }),
        lu({ id: "b", judgeKey: "J4", passed: true }),
      ],
      [],
      [],
      new Map(),
    );
    expect(cible?.verdicts.map((ligne) => [ligne.id, ligne.arbitrable])).toEqual([
      ["a", true],
      ["b", false],
    ]);
  });
});

describe("l'écran départage comme le tribunal (PR 64, 3e passage, D3)", () => {
  const CIBLE = "chapitre:2";
  const ACTUEL = "empreinte-du-texte-actuel";
  const empreintes = new Map([[`fr:${CIBLE}`, ACTUEL]]);
  const chaine = new Map([
    ["H-harmonie", true],
    ["L-lecteur", false],
  ]);
  const lu = (patch: Partial<VerdictLu>): VerdictLu =>
    verdict({ targetId: CIBLE, judgeKey: "H-harmonie", loop: 2, textHash: ACTUEL, ...patch });
  const t0 = new Date("2026-12-19T10:00:00Z");
  const t1 = new Date("2026-12-19T11:00:00Z");

  it("deux verdicts de même boucle : le même verdict décide dans les deux ordres de lignes", () => {
    const ancien = lu({ id: "a", passed: true, createdAt: t0 });
    const recent = lu({ id: "b", passed: false, createdAt: t1 });
    for (const lignes of [
      [ancien, recent],
      [recent, ancien],
    ]) {
      const [cible] = synthetiserQualite(lignes, [], [], empreintes, chaine);
      expect(cible?.verdicts.map((l) => [l.id, l.arbitrable])).toEqual([["b", true]]);
      expect(cible?.passed).toBe(false);
    }
  });
});
