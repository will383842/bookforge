/**
 * LES PASSES GLOBALES ATTEIGNENT-ELLES LE LIVRE ? (docs/06 §2, docs/07 §5)
 *
 * `E8-tension-narrative` et `E10-phrases-choc` sont deux passes de réécriture ancrée. Elles
 * ont tourné pendant des mois sans qu'aucune ligne de leur sortie n'entre dans un manuscrit :
 * `persistOutput` rend `{ type: "none" }` quand aucun persisteur n'est déclaré, ce qui est le
 * bon comportement pour une étape d'ANALYSE et un silence total pour une étape de RÉÉCRITURE.
 * Rien ne distinguait les deux, et l'étape passait `done` dans les deux cas.
 *
 * Ces tests portent sur la normalisation — le seul endroit où le défaut pouvait se loger.
 * Les trois passes disent la même chose dans trois vocabulaires, et un lecteur qui n'en
 * connaît qu'un ignore les deux autres en silence.
 *
 * Chacun de ces tests ÉCHOUE sur la version d'avant : `extraireEditions` n'y acceptait que
 * `chapterId`/`before`/`after` et rendait un tableau vide pour E8 comme pour E10.
 */

import { describe, expect, it } from "vitest";
import { appliquerEditions, extraireEditions } from "./edits";
import { premierePage } from "./context";

/** Un manuscrit de trois chapitres, tel que `appliquerEditions` l'attend. */
function manuscrit() {
  return [
    {
      position: 1,
      kind: "chapitre",
      title: "Trouver ses premiers clients",
      content: "Le premier client ne vient jamais seul. Il faut aller le chercher.",
      wordCount: 12,
      summary: "",
    },
    {
      position: 2,
      kind: "chapitre",
      title: "Écrire un message qui obtient une réponse",
      content: "Un message générique se reconnaît en deux secondes. Le vôtre doit viser.",
      wordCount: 12,
      summary: "",
    },
  ];
}

describe("E8 — la passe de tension entre dans le manuscrit", () => {
  it("lit le vocabulaire de E8 : `chapterIndex`, `anchor`, `replacement`", () => {
    const editions = extraireEditions({
      openLoops: [{ question: "Par où commencer ?", openedIn: 1, resolvedIn: 1 }],
      edits: [
        {
          chapterIndex: 1,
          kind: "tremplin",
          anchor: "Il faut aller le chercher.",
          replacement: "Il faut aller le chercher — et savoir où regarder.",
          reason: "la fin retombait à plat",
        },
      ],
    });

    expect(editions).toEqual([
      {
        chapterId: "chapitre 1",
        before: "Il faut aller le chercher.",
        after: "Il faut aller le chercher — et savoir où regarder.",
      },
    ]);
  });

  it("et l'édition s'APPLIQUE réellement au bon chapitre", () => {
    // Le test précédent prouve la lecture ; celui-ci prouve que le texte change. Les deux
    // sont nécessaires : une normalisation correcte vers un identifiant que `resoudrePiece`
    // ne saurait pas résoudre donnerait un tableau juste et un livre inchangé.
    const resultat = appliquerEditions(
      manuscrit(),
      extraireEditions({
        edits: [
          {
            chapterIndex: 2,
            kind: "boucle-ouverte",
            anchor: "Le vôtre doit viser.",
            replacement: "Le vôtre doit viser — et une seule chose à la fois.",
            reason: "trop vague",
          },
        ],
      }),
    );

    expect(resultat.applied).toBe(1);
    expect(resultat.rejected).toEqual([]);
    expect(resultat.updated[0]?.content).toContain("une seule chose à la fois");
  });
});

describe("E10 — les phrases-choc entrent dans le manuscrit", () => {
  it("`remplace` échange l'ancre par la phrase", () => {
    const editions = extraireEditions({
      lines: [
        {
          chapterIndex: 1,
          text: "Un client ne vous trouve pas : vous le trouvez.",
          placement: "ouverture",
          anchor: "Le premier client ne vient jamais seul.",
          mode: "remplace",
          reason: "ouverture plus tranchante",
        },
      ],
    });

    expect(editions[0]?.after).toBe("Un client ne vous trouve pas : vous le trouvez.");
  });

  it("`insere-apres` GARDE l'ancre et écrit la phrase à sa suite", () => {
    // Le piège du mode : traiter `insere-apres` comme un remplacement supprimerait la phrase
    // d'origine. Le livre perdrait une phrase à chaque insertion, silencieusement — et le
    // compte de mots final resterait plausible.
    const editions = extraireEditions({
      lines: [
        {
          chapterIndex: 1,
          text: "On ne prospecte pas plus, on prospecte mieux.",
          placement: "pivot",
          anchor: "Le premier client ne vient jamais seul.",
          mode: "insere-apres",
          reason: "poser la formule",
        },
      ],
    });

    expect(editions[0]?.after).toBe(
      "Le premier client ne vient jamais seul. On ne prospecte pas plus, on prospecte mieux.",
    );

    const resultat = appliquerEditions(manuscrit(), editions);
    expect(resultat.applied).toBe(1);
    expect(resultat.updated[0]?.content).toContain("Le premier client ne vient jamais seul.");
    expect(resultat.updated[0]?.content).toContain("On ne prospecte pas plus");
  });
});

describe("Z2 — la première page servie est celle qu'on remplacera", () => {
  const chapitre = {
    position: 2,
    kind: "chapitre",
    title: "Trouver ses premiers clients",
    content:
      "Le premier client ne vient jamais seul.\n\n" +
      "Il faut aller le chercher, et savoir où regarder.\n\n" +
      "Ce chapitre montre où.\n\n" +
      "Puis comment tenir le rythme sans y passer ses soirées.",
    wordCount: 30,
    summary: "",
  };

  it("coupe sur une frontière de PARAGRAPHE, jamais au milieu d'une phrase", () => {
    // Une coupe arbitraire donnerait à Z2 une demi-phrase à reprendre et laisserait l'autre
    // moitié orpheline dans le livre — un défaut qu'aucun contrôle de longueur ne voit.
    const page = premierePage([chapitre], 12);

    expect(page).toBe(
      "Le premier client ne vient jamais seul.\n\n" +
        "Il faut aller le chercher, et savoir où regarder.",
    );
    expect(chapitre.content.startsWith(page)).toBe(true);
  });

  it("est TOUJOURS un préfixe exact du chapitre — c'est ce qui rend le remplacement sûr", () => {
    // L'invariant dont dépend le persisteur de Z2 : il refuse de poser la page réécrite si
    // l'ancienne n'est plus en tête. Si `premierePage` pouvait rendre autre chose qu'un
    // préfixe, ce refus se déclencherait toujours — ou, pire, jamais.
    for (const budget of [1, 5, 12, 30, 500]) {
      const page = premierePage([chapitre], budget);
      expect(chapitre.content.startsWith(page), `budget ${budget}`).toBe(true);
      expect(page.length).toBeGreaterThan(0);
    }
  });

  it("rend une chaîne vide quand le manuscrit n'a aucun chapitre — et ne devine pas", () => {
    expect(premierePage([], 300)).toBe("");
  });
});

describe("ce que la normalisation REFUSE, plutôt que de le ranger au hasard", () => {
  it("une édition sans pièce visable est écartée, pas rattachée au premier chapitre", () => {
    // `chapterIndex: 0` désigne une pièce hors chapitres — préambule, introduction — que la
    // numérotation des gabarits ne sait pas nommer. La ranger « quelque part » écrirait une
    // phrase-choc dans un chapitre que le modèle n'a jamais lu.
    expect(
      extraireEditions({
        edits: [{ chapterIndex: 0, anchor: "quelque chose", replacement: "autre chose" }],
      }),
    ).toEqual([]);
  });

  it("une édition sans texte de remplacement est écartée", () => {
    expect(extraireEditions({ edits: [{ chapterIndex: 1, anchor: "une ancre" }] })).toEqual([]);
  });

  it("le vocabulaire historique de W4, W5 et W6 continue d'être lu", () => {
    // La normalisation ne doit rien coûter à ceux qui marchaient déjà.
    expect(
      extraireEditions({
        edits: [{ chapterId: "chapitre 1", before: "avant", after: "après" }],
      }),
    ).toEqual([{ chapterId: "chapitre 1", before: "avant", after: "après" }]);
  });
});
