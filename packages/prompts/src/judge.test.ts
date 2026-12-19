/**
 * VÉRIF-PROMPTS niveau 2 — le juge des prompts (docs/07 §4).
 *
 * La passerelle est INJECTÉE : `packages/prompts` ne fait aucun appel réseau (docs/02 §2),
 * il reçoit une `LlmGateway` et s'en sert. Ces tests n'ouvrent donc aucune connexion et ne
 * consomment aucun quota.
 */

import { describe, expect, it, vi } from "vitest";
import type { LlmGateway, LlmRequest, LlmResult } from "@bookforge/llm";
import {
  PROMPT_JUDGE_KEY,
  buildJudgePrompt,
  judgePrompts,
  promptJudgeReportSchema,
  type PromptJudgeReport,
} from "./judge";

const ENTREE = {
  prompts: [
    { key: "E1-voix", content: "RÔLE : définir la voix. Ton chaleureux." },
    { key: "E3-redacteur-chapitre", content: "RÔLE : rédiger. Ton distant et clinique." },
  ],
  identityCard: "Guide pratique pour dirigeants, 25 000 mots, narration à la première personne.",
  requirements: ["public : dirigeants", "25 000 mots", "narration à la première personne"],
};

function passerelle(
  reponse: PromptJudgeReport | { echec: string },
): LlmGateway & { vu: LlmRequest[] } {
  const vu: LlmRequest[] = [];
  return {
    vu,
    run: <T>(request: LlmRequest): Promise<LlmResult<T>> => {
      vu.push(request);
      const usage = {
        durationMs: 1,
        resolvedModel: "claude-opus-5",
        fellBack: false,
        schemaRetries: 0,
        networkRetries: 0,
      };
      if ("echec" in reponse) {
        return Promise.resolve({
          ok: false,
          failure: { kind: "quota_exhausted", message: reponse.echec },
          usage,
        } as LlmResult<T>);
      }
      return Promise.resolve({ ok: true, data: reponse as T, usage });
    },
  };
}

describe("construction du prompt du juge", () => {
  it("porte la Carte d'Identité, les exigences ET les prompts", () => {
    const prompt = buildJudgePrompt(ENTREE);
    expect(prompt).toContain("dirigeants");
    expect(prompt).toContain("25 000 mots");
    expect(prompt).toContain("E1-voix");
    expect(prompt).toContain("E3-redacteur-chapitre");
  });

  /**
   * D-115. Le juge lit les gabarits avec leurs `{{marqueurs}}` intacts. Sans les valeurs
   * réelles, il compare une spécialisation ferme (« INTERDIT de finir sans bloc Action »)
   * à un gabarit conditionnel (« pose la balise SI la politique le demande ») et conclut à
   * une contradiction — alors que résoudre le conditionnel EST le travail de la
   * spécialisation. Le 2026-08-15, ce faux positif a tué le run à sa quatrième étape.
   */
  it("porte les politiques du moule RÉSOLUES, et dit qu'une règle ferme ne les contredit pas", () => {
    const prompt = buildJudgePrompt({
      ...ENTREE,
      resolvedPolicies: [
        { name: "actionPolicy", value: "Ce livre COMPORTE des pas d action." },
        {
          name: "chapterEndingRule",
          value: "Le chapitre se termine par un aretenir PUIS un action.",
        },
      ],
    });
    expect(prompt).toContain("{{actionPolicy}}");
    expect(prompt).toContain("Ce livre COMPORTE des pas d action.");
    // La valeur seule ne suffit pas : c'est la consigne de lecture qui désamorce le faux
    // positif. Sans elle, le juge redeviendrait libre d'y voir un désaccord.
    expect(prompt).toMatch(/n'est donc pas une contradiction/i);
  });

  it("sans politiques fournies, n'invente aucun bloc — le prompt reste celui d'avant", () => {
    expect(buildJudgePrompt(ENTREE)).not.toMatch(/POLITIQUES DU LIVRE/);
  });

  it("demande explicitement de ne PAS inventer de reproche", () => {
    // Un juge qui cherche à tout prix à trouver quelque chose produit du bruit, et chaque
    // remarque coûte une recompilation.
    expect(buildJudgePrompt(ENTREE)).toMatch(/n'invente pas/i);
  });

  it("exige qu'une contradiction cite au moins deux clés", () => {
    expect(buildJudgePrompt(ENTREE)).toMatch(/AU MOINS DEUX/);
  });
});

describe("un SEUL appel pour l'ensemble (docs/07 §4)", () => {
  it("n'appelle la passerelle qu'une fois, quel que soit le nombre de prompts", async () => {
    // Un appel par prompt coûterait 57 fois plus de quota pour trouver moins : les
    // contradictions ne se voient QUE d'un prompt à l'autre.
    const gateway = passerelle({ findings: [], summary: "rien à signaler" });
    await judgePrompts(gateway, ENTREE);
    expect(gateway.vu).toHaveLength(1);
    expect(gateway.vu[0]?.promptKey).toBe(PROMPT_JUDGE_KEY);
  });

  it("choisit `opus` — c'est un travail de cohérence sur un très gros contexte", () => {
    const gateway = passerelle({ findings: [], summary: "" });
    void judgePrompts(gateway, ENTREE);
    expect(gateway.vu[0]?.model).toBe("opus");
  });
});

describe("interprétation du verdict", () => {
  it("laisse passer un jeu sain", async () => {
    const resultat = await judgePrompts(passerelle({ findings: [], summary: "sain" }), ENTREE);
    expect(resultat.ok).toBe(true);
    expect(resultat.toRecompile).toEqual([]);
  });

  it("BLOQUE sur une remarque bloquante et désigne quoi recompiler", async () => {
    const resultat = await judgePrompts(
      passerelle({
        findings: [
          {
            promptKeys: ["E1-voix", "E3-redacteur-chapitre"],
            severity: "bloquante",
            issue: "Le ton de E3 contredit celui de E1.",
            fix: "Aligner E3 sur le ton chaleureux défini par E1.",
          },
        ],
        summary: "une contradiction de ton",
      }),
      ENTREE,
    );
    expect(resultat.ok).toBe(false);
    expect(resultat.toRecompile.sort()).toEqual(["E1-voix", "E3-redacteur-chapitre"]);
  });

  it("ne bloque PAS sur une remarque mineure, mais la remonte", async () => {
    const resultat = await judgePrompts(
      passerelle({
        findings: [
          { promptKeys: ["E1-voix"], severity: "mineure", issue: "formulation", fix: "reformuler" },
        ],
        summary: "",
      }),
      ENTREE,
    );
    expect(resultat.ok).toBe(true);
    expect(resultat.report?.findings).toHaveLength(1);
    expect(resultat.toRecompile).toEqual(["E1-voix"]);
  });

  it("IGNORE une clé que le juge a inventée", async () => {
    // Recompiler une clé inexistante enverrait la correction dans le vide, et faire
    // confiance sans vérifier laisserait le défaut réel non corrigé.
    const resultat = await judgePrompts(
      passerelle({
        findings: [
          {
            promptKeys: ["E1-voix", "Z99-inexistant"],
            severity: "importante",
            issue: "x",
            fix: "y",
          },
        ],
        summary: "",
      }),
      ENTREE,
    );
    expect(resultat.toRecompile).toEqual(["E1-voix"]);
  });

  it("ne recompile pas deux fois la même clé", async () => {
    const resultat = await judgePrompts(
      passerelle({
        findings: [
          { promptKeys: ["E1-voix"], severity: "mineure", issue: "a", fix: "b" },
          { promptKeys: ["E1-voix"], severity: "mineure", issue: "c", fix: "d" },
        ],
        summary: "",
      }),
      ENTREE,
    );
    expect(resultat.toRecompile).toEqual(["E1-voix"]);
  });

  it("DISTINGUE « défauts trouvés » de « juge indisponible »", async () => {
    // Le DAG ne doit bloquer le run que dans le premier cas : un quota atteint pendant la
    // vérification n'est pas un jeu de prompts fautif.
    const resultat = await judgePrompts(passerelle({ echec: "usage limit reached" }), ENTREE);
    expect(resultat.ok).toBe(false);
    expect(resultat.report).toBeUndefined();
    expect(resultat.error).toMatch(/quota_exhausted/);
    expect(resultat.toRecompile).toEqual([]);
  });
});

describe("schéma du rapport", () => {
  it("exige au moins une clé par remarque", () => {
    expect(
      promptJudgeReportSchema.safeParse({
        findings: [{ promptKeys: [], severity: "mineure", issue: "a", fix: "b" }],
      }).success,
    ).toBe(false);
  });

  it("refuse une gravité inventée", () => {
    expect(
      promptJudgeReportSchema.safeParse({
        findings: [{ promptKeys: ["E1"], severity: "catastrophique", issue: "a", fix: "b" }],
      }).success,
    ).toBe(false);
  });

  it("accepte un rapport vide", () => {
    expect(promptJudgeReportSchema.parse({})).toEqual({ findings: [], summary: "" });
  });
});

describe("frontière du paquet (docs/02 §2)", () => {
  it("n'appelle RIEN par lui-même : la passerelle est injectée", async () => {
    const run = vi.fn().mockResolvedValue({
      ok: true,
      data: { findings: [], summary: "" },
      usage: {
        durationMs: 0,
        resolvedModel: "m",
        fellBack: false,
        schemaRetries: 0,
        networkRetries: 0,
      },
    });
    await judgePrompts({ run } as unknown as LlmGateway, ENTREE);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
