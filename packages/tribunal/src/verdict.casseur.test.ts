/**
 * RELECTURE ADVERSARIALE — LE JUGE ET L'ANTI-COMPLAISANCE (docs/17 §5, rôle « casseur »).
 *
 * docs/08 §2 promet une anti-complaisance CÂBLÉE : citation exacte vérifiée par
 * sous-chaîne normalisée, note calculée jamais lue, relance unique. Ce fichier cherche les
 * citations qui vérifient « mécaniquement » sans rien prouver, les grilles que le schéma
 * accepte mais que l'arithmétique ne sait pas noter, et l'empilement des consignes de
 * correction à la relance — les endroits où la lettre du contrôle tient et où son esprit
 * casse.
 *
 * Chaque test dit POURQUOI l'attaque est pertinente ; les défauts trouvés sont marqués
 * `DÉFAUT TROUVÉ` — ils échouent volontairement, c'est leur rôle.
 */

import { describe, expect, it } from "vitest";
import { judgeRubricSchema } from "@bookforge/shared";
import type { LlmGateway, LlmResult } from "@bookforge/llm";
import {
  buildJudgePrompt,
  computeScore,
  findUnverifiableQuotes,
  normalizeForQuoteSearch,
  runJudge,
  type JudgeInfo,
  type VerdictPayload,
} from "./verdict";

/* ------------------------------------------------------------------ fixtures */

const TEXTE =
  "Je garde mes photos dans deux endroits. Chaque semaine, je fais une copie. " +
  "Cela prend cinq minutes. Personne ne pleure ses fichiers perdus.";

function charge(quote: string) {
  return {
    criterion: "clarte",
    severity: "mineur" as const,
    quote,
    location: "paragraphe 1",
    explanation: "attaque du casseur",
  };
}

function rubric(overrides: Record<string, unknown> = {}) {
  return judgeRubricSchema.parse({
    mission: "Juger la clarté du texte pour un lecteur pressé.",
    criteria: [
      {
        key: "clarte",
        label: "Clarté",
        weight: 1,
        anchors: [
          { score: 4, meaning: "Un lecteur motivé relit deux fois chaque paragraphe." },
          { score: 8, meaning: "Un lecteur pressé comprend tout à la première lecture." },
        ],
      },
    ],
    targets: ["chapter_version"],
    ...overrides,
  });
}

function juge(overrides: Partial<JudgeInfo> = {}): JudgeInfo {
  return {
    key: "J1-enfant",
    language: "fr",
    name: "Juge Enfant",
    rubric: rubric(),
    blocking: true,
    ...overrides,
  };
}

function payload(overrides: Partial<VerdictPayload> = {}): VerdictPayload {
  return {
    criterionScores: [{ criterion: "clarte", score: 9, reason: "Phrases courtes." }],
    charges: [charge("je fais une copie"), charge("cinq minutes"), charge("mes photos")],
    strengths: [],
    summary: "Texte clair.",
    ...overrides,
  };
}

/** Passerelle factice qui capture les prompts COMPILÉS — la matière des relances. */
function passerelle(reponses: unknown[]): LlmGateway & { prompts: string[] } {
  let index = 0;
  const fake = {
    prompts: [] as string[],
    run<T>(request: { compiled: string }): Promise<LlmResult<T>> {
      fake.prompts.push(request.compiled);
      const reponse = reponses[Math.min(index, reponses.length - 1)];
      index += 1;
      return Promise.resolve({
        ok: true,
        data: reponse as T,
        usage: {
          durationMs: 1,
          resolvedModel: "mock",
          fellBack: false,
          schemaRetries: 0,
          networkRetries: 0,
        },
      });
    },
  };
  return fake as unknown as LlmGateway & { prompts: string[] };
}

/* ====================================== citations qui vérifient sans rien prouver */

describe("citations dégénérées — la sous-chaîne qui matche partout (docs/08 §2)", () => {
  it("refuse une citation réduite à de l'espace : vide après normalisation", () => {
    // DÉFAUT TROUVÉ (important) : `chargeSchema` exige `quote: min(1)` — UN caractère,
    // espace compris. Or `normalizeForQuoteSearch(" ")` rend la chaîne VIDE, et
    // `texte.includes("")` est vrai pour n'importe quel texte : un juge complaisant (ou un
    // modèle qui recopie mal) peut rendre ses trois reproches obligatoires avec des
    // citations d'espaces, de tirets cadratins seuls (« — » → « - » … présent partout) ou
    // de points de suspension, et le contrôle anti-complaisance les VÉRIFIE. L'obligation
    // de charge devient décorative — exactement ce que docs/08 §2 interdit.
    // CORRECTION PROPOSÉE : dans `findUnverifiableQuotes`, déclarer introuvable toute
    // citation dont la forme normalisée est vide ou trop courte pour ancrer quoi que ce
    // soit (< 3 caractères hors ponctuation, par exemple).
    expect(findUnverifiableQuotes([charge(" ")], TEXTE)).toEqual([" "]);
  });

  it("REFUSE une citation d'une lettre : trop courte pour ancrer un reproche", () => {
    // La sentinelle a fait son travail : la version d'origine documentait qu'une citation
    // d'une lettre « vérifie partout — mécaniquement exacte, inutile », et devait casser le
    // jour où le contrôle serait durci. C'est fait : toute citation de moins de
    // `MIN_QUOTE_SIGNIFICANT_CHARS` caractères signifiants (lettres et chiffres, après
    // normalisation) est déclarée introuvable — mécaniquement présente partout, elle ne
    // prouve rien, et l'obligation de charge redevient une obligation.
    expect(findUnverifiableQuotes([charge("e")], TEXTE)).toEqual(["e"]);
    expect(findUnverifiableQuotes([charge("ok")], `${TEXTE} ok`)).toEqual(["ok"]);
    // Trois caractères signifiants suffisent — s'ils sont dans le texte.
    expect(findUnverifiableQuotes([charge("net")], `${TEXTE} net`)).toEqual([]);
    expect(normalizeForQuoteSearch(" ")).toBe("");
  });

  it("vérifie une citation qui CHEVAUCHE une balise pivot, telle que le juge la voit", () => {
    // Les juges reçoivent le contenu pivot BRUT (les exécuteurs passent `chapitre.content`).
    // Une citation à cheval sur une balise doit donc se vérifier contre le brut — et une
    // citation recopiée depuis la version « texte pur » (sans la balise) doit échouer :
    // deux comportements à figer ensemble, sinon l'un des deux régresse en silence.
    const avecBalise = "Cela prend cinq minutes.\n\n{{fig:schema-copie}}\n\nMa famille approuve.";
    expect(
      findUnverifiableQuotes([charge("minutes. {{fig:schema-copie}} Ma famille")], avecBalise),
    ).toEqual([]);
    expect(findUnverifiableQuotes([charge("minutes. Ma famille")], avecBalise)).toEqual([
      "minutes. Ma famille",
    ]);
  });
});

/* ==================================================== grilles que zod laisse passer */

describe("computeScore — les poids que le schéma accepte et que la moyenne ne porte pas", () => {
  it("rend 0 pour une grille dont TOUS les poids valent 0 — l'invariant du code est faux", () => {
    // `rubricCriterionSchema` accepte `weight: 0` EXPLICITE sur chaque critère (le défaut
    // est 1, mais un moule qui écrit 0 partout passe le parse). Le commentaire de
    // `computeScore` (« poids ne peut être nul ») est donc FAUX : le garde `poids === 0`
    // est atteignable, et il rend 0 — un juge dont la note est toujours nulle, donc qui
    // refuse toujours. C'est un échec BRUYANT (préférable à une division par zéro), figé
    // ici ; une erreur CONFIG_INVALID nommant la grille serait plus honnête qu'une note.
    const grilleNulle = rubric({
      criteria: [
        {
          key: "clarte",
          label: "Clarté",
          weight: 0,
          anchors: [
            { score: 4, meaning: "Un lecteur motivé relit deux fois chaque paragraphe." },
            { score: 8, meaning: "Un lecteur pressé comprend tout du premier coup." },
          ],
        },
      ],
    });
    expect(computeScore(grilleNulle, payload())).toBe(0);
  });

  it("ignore entièrement un critère de poids 0 pourtant noté", () => {
    // Un poids 0 est le moyen légitime de « débrancher » un critère sans le retirer de la
    // grille : la note de ce critère ne doit peser en rien, même parfaite.
    const grille = rubric({
      criteria: [
        {
          key: "clarte",
          label: "Clarté",
          weight: 1,
          anchors: [
            { score: 4, meaning: "Un lecteur motivé relit deux fois chaque paragraphe." },
            { score: 8, meaning: "Un lecteur pressé comprend tout du premier coup." },
          ],
        },
        {
          key: "rythme",
          label: "Rythme",
          weight: 0,
          anchors: [
            { score: 4, meaning: "Le lecteur pose le texte au deuxième paragraphe." },
            { score: 9, meaning: "Le lecteur ne voit pas les pages passer." },
          ],
        },
      ],
    });
    const notes = payload({
      criterionScores: [
        { criterion: "clarte", score: 2, reason: "Confus." },
        { criterion: "rythme", score: 10, reason: "Parfait — mais poids nul." },
      ],
    });
    expect(computeScore(grille, notes)).toBe(2);
  });
});

/* ============================================== la relance : une seule, bien formée */

describe("runJudge — l'empilement des consignes de correction (docs/08 §2)", () => {
  const cible = { targetType: "chapter_version" as const, targetId: "ch-1", text: TEXTE };

  it("n'empile qu'UNE section de correction à la relance, sans altérer le prompt de base", async () => {
    // Si la relance concaténait au fil des tentatives (prompt + correction + correction…),
    // le juge relancé recevrait des consignes contradictoires accumulées — et le prompt
    // dériverait de celui que la traçabilité (PromptSnapshot) prétend avoir envoyé.
    const complaisant = payload({ charges: [] });
    const gateway = passerelle([complaisant, payload()]);
    const outcome = await runJudge(gateway, { judge: juge(), target: cible, meta: {} });

    expect(outcome.ok).toBe(true);
    expect(gateway.prompts).toHaveLength(2);
    const premier = gateway.prompts[0] ?? "";
    const second = gateway.prompts[1] ?? "";
    expect(premier).not.toContain("## CORRECTION EXIGÉE");
    // Une seule occurrence de la section, et le prompt d'origine intact en tête.
    expect(second.split("## CORRECTION EXIGÉE")).toHaveLength(2);
    expect(second.startsWith(premier)).toBe(true);
    expect(second).toContain("exige au moins 3");
  });

  it("ne s'offre pas une seconde relance quand le SECOND échec change de nature", async () => {
    // Tentative 1 : pas assez de reproches (relance). Tentative 2 : citation introuvable.
    // La relance est UNIQUE au total, pas une par motif : sinon un juge erratique paierait
    // trois, quatre appels — docs/08 §2 dit « relancé (1 fois), sinon schema_error ».
    const complaisant = payload({ charges: [] });
    const inventeur = payload({
      charges: [
        charge("citation inventée de toutes pièces"),
        charge("je fais une copie"),
        charge("cinq minutes"),
      ],
    });
    const gateway = passerelle([complaisant, inventeur]);
    const outcome = await runJudge(gateway, { judge: juge(), target: cible, meta: {} });

    expect(outcome.ok).toBe(false);
    expect(outcome.failure).toContain("introuvable");
    expect(outcome.unverifiableQuotes).toEqual(["citation inventée de toutes pièces"]);
    expect(gateway.prompts).toHaveLength(2);
  });

  it("cite les citations fautives dans la consigne de relance — le modèle doit savoir QUOI corriger", async () => {
    const inventeur = payload({
      charges: [charge("phrase qui n'existe pas"), charge("cinq minutes"), charge("mes photos")],
    });
    const gateway = passerelle([inventeur, payload()]);
    const outcome = await runJudge(gateway, { judge: juge(), target: cible, meta: {} });
    expect(outcome.ok).toBe(true);
    expect(gateway.prompts[1]).toContain("phrase qui n'existe pas");
    expect(gateway.prompts[1]).toContain("INTROUVABLES");
  });

  it("le prompt d'un juge à grille pondérée affiche chaque poids — la transparence de la note", () => {
    const prompt = buildJudgePrompt(juge(), cible);
    expect(prompt).toContain("poids 1");
    expect(prompt).toContain("Ne calcule PAS de note globale");
  });
});
