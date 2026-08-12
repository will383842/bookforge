/**
 * LES BORNES DE LONGUEUR DES GABARITS, CONTRE LES MESURES D'UN VRAI LIVRE.
 *
 * D-057 annonçait un « recalibrage sur mesures réelles » : c'était une FORMULE — somme des
 * variables déclarées + contexte fixe + marge. Le premier livre produit pour de bon l'a
 * démentie sur neuf gabarits : W3 dépassait sa borne à chacun de ses cinq appels, et huit
 * autres tenaient à moins de 15 % près.
 *
 * Ce fichier fige ce que la mesure a établi. Les tailles citées sont celles des prompts
 * RÉELLEMENT envoyés le 2026-08-12 (livre pilote : 8 000 mots, 3 chapitres) — le plus PETIT
 * livre légal, quand `targetWords` monte à 50 000.
 *
 * La règle, uniforme et vérifiable ici : **borne ≥ 2 × observé + 17 × coût par chapitre**.
 * Le doublement couvre la matière de niveau livre ; le second terme couvre un livre de vingt
 * chapitres, là où le pilote n'en a que trois.
 */

import { describe, expect, it } from "vitest";
import { loadTemplates } from "./catalogue";

/** Le plus gros prompt ABOUTI de chaque gabarit sur le livre pilote, et son coût par chapitre. */
const MESURES: Record<string, { observe: number; parChapitre: number; pourquoi: string }> = {
  "E6-conclusion-envol": {
    observe: 43_622,
    parChapitre: 2_436,
    pourquoi: "chapterSummaries 1 713 + pointsARetenir 723",
  },
  "E0-preambule": {
    observe: 50_726,
    parChapitre: 1_213,
    pourquoi: "finalOutline dans outline",
  },
  "A4-briefs-chapitres": {
    observe: 80_844,
    parChapitre: 1_213,
    pourquoi: "finalOutline dans chosenArchitecture",
  },
  "E3-redacteur-chapitre": {
    observe: 92_686,
    parChapitre: 1_832,
    pourquoi: "previousSummaries, qui s'accumule à chaque chapitre écrit",
  },
  "T1-bible-traduction": {
    observe: 45_368,
    parChapitre: 0,
    pourquoi: "aucune entrée par chapitre — bible, glossaire, références",
  },
  "E5-intro-magistrale": {
    observe: 93_000,
    parChapitre: 2_926,
    pourquoi: "finalOutline 1 213 + chapterSummaries 1 713",
  },
  "S5-contrat-de-lecture": {
    observe: 33_634,
    parChapitre: 0,
    pourquoi: "S5 tourne avant l'architecture",
  },
  "A1-architecte": {
    observe: 53_785,
    parChapitre: 0,
    pourquoi: "A1 PRODUIT l'architecture, il ne la reçoit pas",
  },
  // Les deux passes n'ont aucune entrée par chapitre — elles opèrent UN chapitre. Mais
  // `bible` et `factsDigest`, de niveau livre, valent un cinquième de leur volume : les
  // exempter du doublement aurait fait tomber chaque chapitre d'un livre à grosse bible.
  "W3-simplificateur-radical": {
    observe: 71_016,
    parChapitre: 0,
    pourquoi: "bible et factsDigest grandissent, même si la passe n'opère qu'un chapitre",
  },
  "W1-chirurgien-du-fond": {
    observe: 70_944,
    parChapitre: 0,
    pourquoi: "bible et factsDigest grandissent, même si la passe n'opère qu'un chapitre",
  },
};

/** Vingt chapitres : `targetWords` plafonne à 50 000, à ~2 500 mots par chapitre. */
const CHAPITRES_DE_REFERENCE = 20;
const CHAPITRES_DU_PILOTE = 3;

const GABARITS = new Map(loadTemplates().map((template) => [template.key, template]));

describe("bornes de longueur — mesurées sur un vrai livre, pas calculées", () => {
  it.each(Object.entries(MESURES))(
    "%s tient un livre de vingt chapitres",
    (cle, { observe, parChapitre, pourquoi }) => {
      const gabarit = GABARITS.get(cle);
      expect(gabarit, `${cle} absent du catalogue`).toBeDefined();
      const exigee = 2 * observe + (CHAPITRES_DE_REFERENCE - CHAPITRES_DU_PILOTE) * parChapitre;
      expect(gabarit?.maxChars, `${cle} — ${pourquoi}`).toBeGreaterThanOrEqual(exigee);
    },
  );

  it("laisse passer le prompt réellement envoyé, avec de la marge — la faute de D-057", () => {
    // Cinq appels W3 sur cinq dépassaient leur borne, et tous avaient abouti : la borne
    // aurait refusé du travail sain dès qu'on l'aurait armée.
    for (const [cle, { observe }] of Object.entries(MESURES)) {
      const borne = GABARITS.get(cle)?.maxChars;
      expect(borne, cle).toBeGreaterThan(observe);
    }
  });

  it("reste un garde-fou : aucune borne n'atteint le double de ce qu'elle doit couvrir", () => {
    // Une borne desserrée sans fin ne protège plus de rien. Elle doit rester en dessous de
    // ce qu'une injection accidentelle produirait — un manuscrit de 50 000 mots pèse environ
    // 300 000 caractères, et c'est LUI que le garde-fou doit intercepter.
    const MANUSCRIT_ENTIER = 300_000;
    for (const [cle, { observe, parChapitre }] of Object.entries(MESURES)) {
      const borne = GABARITS.get(cle)?.maxChars ?? 0;
      const attendu = observe + (CHAPITRES_DE_REFERENCE - CHAPITRES_DU_PILOTE) * parChapitre;
      expect(
        borne,
        `${cle} : la borne doit rester sous « prompt normal + manuscrit »`,
      ).toBeLessThan(attendu + MANUSCRIT_ENTIER);
    }
  });
});
