/**
 * Runners TIERS du banc d'essai (docs/10 §5) — `OpenAiRunner` / `GeminiRunner`.
 *
 * Le document est explicite : ils sont « actifs seulement si clés fournies dans les
 * réglages » et, sans clés, « les artefacts sont testés sur Claude uniquement et le livre
 * l'affiche honnêtement ». Ces tests fixent donc surtout le comportement SANS clé — le cas
 * nominal d'une machine personnelle : le produit reste entier, et il le DIT.
 *
 * ZONE QUOTA (CLAUDE.md) : `fetch` est injecté dans chaque test, et le test central vérifie
 * qu'un runner sans clé n'émet AUCUN appel — un test qui paierait un service tiers serait
 * la faute la plus coûteuse de ce dépôt.
 */

import { describe, expect, it } from "vitest";
import type { LlmGateway } from "@bookforge/llm";
import { LlmQueue, type FetchLike } from "@bookforge/llm";
import { BookForgeError } from "@bookforge/shared";
import { buildBenchJudgeText, createClaudeRunner, runBench, type BenchCase } from "./bench";
import { createBenchRunners, createGeminiRunner, createOpenAiRunner } from "./runners";

const artefact = {
  title: "Vérificateur de sauvegarde",
  body: "Vérifie que {{fichier}} a une copie.",
};
const cas: BenchCase[] = [
  { input: "photos.zip", expectation: "Un plan en trois étapes." },
  { input: "comptes.ods", expectation: "Un plan qui mentionne la restauration." },
];

function fauxFetch(texte = '{"output":"sortie tierce"}'): FetchLike & {
  appels: { url: string; init: Record<string, unknown> }[];
} {
  const appels: { url: string; init: Record<string, unknown> }[] = [];
  const fn = (url: string, init: Record<string, unknown>): Promise<unknown> => {
    appels.push({ url, init });
    return Promise.resolve({
      ok: true,
      status: 200,
      text: () =>
        Promise.resolve(
          JSON.stringify({
            output_text: texte,
            candidates: [{ content: { parts: [{ text: texte }] } }],
          }),
        ),
    });
  };
  return Object.assign(fn as unknown as FetchLike, { appels });
}

/** Passerelle Claude simulée : elle n'appelle rien, elle mémorise ce qu'on lui demande. */
function fausseGateway(): LlmGateway & { prompts: string[] } {
  const prompts: string[] = [];
  return {
    prompts,
    run<T>(request: { compiled: string }): Promise<T> {
      prompts.push(request.compiled);
      return Promise.resolve({
        ok: true,
        data: { output: "sortie Claude" },
        usage: {
          durationMs: 1,
          resolvedModel: "claude-sonnet-5",
          fellBack: false,
          schemaRetries: 0,
          networkRetries: 0,
        },
      } as T);
    },
  } as unknown as LlmGateway & { prompts: string[] };
}

/* ================================================== SANS CLÉ : le cas nominal */

describe("sans clé tierce, le banc reste entier et le DIT (docs/10 §5)", () => {
  it("déclare le runner INDISPONIBLE au lieu de l'omettre", () => {
    // Omettre le runner ferait disparaître ChatGPT du périmètre affiché : le lecteur
    // croirait le prompt validé sur les trois modèles annoncés par le moule. Un connecteur
    // absent doit être VISIBLE — « un contrôle absent n'est pas un contrôle vert ».
    const openai = createOpenAiRunner({});
    const gemini = createGeminiRunner({});
    expect(openai.targetModel).toBe("chatgpt");
    expect(gemini.targetModel).toBe("gemini");
    expect(openai.available).toBe(false);
    expect(gemini.available).toBe(false);
  });

  it("n'émet AUCUN appel réseau quand la clé manque", async () => {
    const fetch = fauxFetch();
    const openai = createOpenAiRunner({ fetch });
    await expect(
      openai.run({ artifactBody: "corps", testInput: "entrée", meta: {} }),
    ).rejects.toThrow(/indisponible|non configuré/i);
    expect(fetch.appels).toHaveLength(0);
  });

  it("LÈVE si on l'exécute quand même : jamais un test réputé passé, jamais un silence", async () => {
    const gemini = createGeminiRunner({});
    await expect(
      gemini.run({ artifactBody: "corps", testInput: "entrée", meta: {} }),
    ).rejects.toThrow(/gemini/i);
  });

  it("`createBenchRunners` rend TROIS runners dont un seul disponible : Claude", () => {
    const runners = createBenchRunners({ gateway: fausseGateway() });
    expect(runners.map((r) => r.targetModel)).toEqual(["claude", "chatgpt", "gemini"]);
    expect(runners.map((r) => r.available)).toEqual([true, false, false]);
    // Le runner Claude n'est PAS optionnel : son échec condamne l'artefact (ADR-2).
    expect(runners[0]!.optional ?? false).toBe(false);
    expect(runners[1]!.optional).toBe(true);
  });

  it("un banc sans clé produit un périmètre honnête : Claude testé, les autres NON TESTÉS", async () => {
    const runners = createBenchRunners({ gateway: fausseGateway() });
    const result = await runBench(artefact, cas, runners, {}, () => new Date(0));

    expect(result.testedModels.map((m) => m.model)).toEqual(["claude"]);
    expect(result.unavailableModels).toEqual(["chatgpt", "gemini"]);
    expect(result.executions).toHaveLength(2);
  });
});

/* ================================================== AVEC CLÉ : l'appel réel */

describe("avec clé, le runner tiers exécute le corps publié — le MÊME prompt que Claude", () => {
  it("devient disponible et appelle le fournisseur", async () => {
    const fetch = fauxFetch();
    const openai = createOpenAiRunner({
      apiKey: "sk-clef-de-test",
      fetch,
      queue: new LlmQueue({ concurrency: 1 }),
    });
    expect(openai.available).toBe(true);

    const sortie = await openai.run({ artifactBody: "corps", testInput: "entrée", meta: {} });
    expect(sortie.output).toBe("sortie tierce");
    expect(sortie.resolvedModel).toMatch(/gpt/);
    expect(fetch.appels).toHaveLength(1);
  });

  it("envoie EXACTEMENT le même prompt que le runner Claude", async () => {
    // Le banc compare des modèles sur un artefact : si le prompt diffère d'un runner à
    // l'autre, « testé sur ChatGPT » ne dit plus rien du corps publié dans le livre, et la
    // sortie montrée au lecteur ne serait pas celle de ce qu'il copiera.
    const gateway = fausseGateway();
    const fetch = fauxFetch();
    const openai = createOpenAiRunner({
      apiKey: "sk-clef-de-test",
      fetch,
      queue: new LlmQueue({ concurrency: 1 }),
    });

    const entree = { artifactBody: artefact.body, testInput: "photos.zip", meta: {} };
    await createClaudeRunner(gateway).run(entree);
    await openai.run(entree);

    const promptTiers = JSON.parse(String(fetch.appels[0]!.init.body)).input as string;
    expect(promptTiers).toBe(gateway.prompts[0]);
  });

  it("le runner Gemini fait de même", async () => {
    const fetch = fauxFetch();
    const gemini = createGeminiRunner({
      apiKey: "AIza-clef-de-test",
      fetch,
      queue: new LlmQueue({ concurrency: 1 }),
    });
    expect(gemini.available).toBe(true);
    const sortie = await gemini.run({ artifactBody: "corps", testInput: "entrée", meta: {} });
    expect(sortie.resolvedModel).toMatch(/gemini/);
  });

  it("`createBenchRunners` active les runners dont la clé est fournie", () => {
    const runners = createBenchRunners({
      gateway: fausseGateway(),
      keys: { openai: "sk-clef-de-test" },
      fetch: fauxFetch(),
    });
    expect(runners.map((r) => r.available)).toEqual([true, true, false]);
  });
});

/* ====================================================== quota pendant le banc */

describe("un quota atteint pendant le banc met le run en PAUSE, il ne le condamne pas", () => {
  function gatewayQuota(): LlmGateway {
    return {
      run: () =>
        Promise.resolve({
          ok: false,
          failure: { kind: "quota_exhausted", message: "usage limit reached" },
          usage: {
            durationMs: 1,
            resolvedModel: "claude-sonnet-5",
            fellBack: false,
            schemaRetries: 0,
            networkRetries: 0,
          },
        }),
    } as unknown as LlmGateway;
  }

  it("le runner Claude lève `LLM_QUOTA_REACHED`, que le worker sait transformer en pause", async () => {
    // Le verdict J16 du banc traite déjà le quota en pause (`exigerVerdict`), mais
    // l'EXÉCUTION qui le précède levait une erreur générique : une fenêtre Max fermée au
    // mauvais moment brûlait une tentative d'étape au lieu de suspendre le run, et trois
    // fenêtres fermées d'affilée condamnaient la branche (docs/05 §3, docs/06 §5).
    const erreur = await createClaudeRunner(gatewayQuota())
      .run({ artifactBody: "corps", testInput: "entrée", meta: {} })
      .catch((e: unknown) => e);
    expect(erreur).toBeInstanceOf(BookForgeError);
    expect((erreur as BookForgeError).code).toBe("LLM_QUOTA_REACHED");
  });

  it("un quota chez un TIERS ne met rien en pause : ce n'est pas notre fenêtre", async () => {
    // Le quota d'un fournisseur tiers n'a rien à voir avec l'abonnement Max : suspendre le
    // run pour l'attendre bloquerait un livre entier sur un service optionnel.
    const fetch = ((url: string, init: Record<string, unknown>) => {
      void url;
      void init;
      return Promise.resolve({
        ok: false,
        status: 429,
        text: () => Promise.resolve("rate limit reached"),
      });
    }) as unknown as FetchLike;

    const runners = createBenchRunners({
      gateway: fausseGateway(),
      keys: { gemini: "AIza-clef-de-test" },
      fetch,
      queue: new LlmQueue({ concurrency: 1 }),
      sleep: () => Promise.resolve(),
    });
    const result = await runBench(artefact, cas, runners, {}, () => new Date(0));
    expect(result.failedModels.map((f) => f.model)).toEqual(["gemini"]);
    expect(result.testedModels.map((m) => m.model)).toEqual(["claude"]);
  });
});

/* ============================== l'échec d'un connecteur OPTIONNEL ne condamne rien */

describe("un connecteur tiers qui échoue est NON TESTÉ, pas un artefact refusé", () => {
  function runnerQuiEchoue(model: string, optional: boolean) {
    return {
      targetModel: model,
      available: true,
      optional,
      run: () => Promise.reject(new Error("502 Bad Gateway")),
    };
  }
  function runnerOk(model: string) {
    return {
      targetModel: model,
      available: true,
      run: ({ testInput }: { testInput: string }) =>
        Promise.resolve({ output: `sortie ${testInput}`, resolvedModel: `${model}-v1` }),
    };
  }

  it("garde les exécutions Claude et signale le fournisseur en échec", async () => {
    // docs/10 §5 rend les connecteurs tiers OPTIONNELS. Faire échouer toute la fabrication
    // parce qu'OpenAI a renvoyé un 502 rendrait obligatoire ce que le document dit
    // facultatif — et un livre entier serait bloqué par un service qui n'est pas le nôtre.
    const result = await runBench(
      artefact,
      cas,
      [runnerOk("claude"), runnerQuiEchoue("chatgpt", true)],
      {},
      () => new Date(0),
    );
    expect(result.testedModels.map((m) => m.model)).toEqual(["claude"]);
    expect(result.failedModels).toEqual([
      { model: "chatgpt", reason: expect.stringContaining("502") as unknown as string },
    ]);
    expect(result.executions.every((e) => e.targetModel === "claude")).toBe(true);
  });

  it("n'archive AUCUNE exécution partielle du fournisseur en échec", async () => {
    // Un modèle testé sur 1 cas sur 2 n'est pas testé au sens de L.3 (« 2-3 cas d'entrée »).
    // Garder la première sortie et taire la seconde reviendrait à montrer dans le livre une
    // preuve tronquée présentée comme complète.
    let appels = 0;
    const capricieux = {
      targetModel: "gemini",
      available: true,
      optional: true,
      run: ({ testInput }: { testInput: string }) => {
        appels += 1;
        return appels === 1
          ? Promise.resolve({ output: `sortie ${testInput}`, resolvedModel: "gemini-3-pro" })
          : Promise.reject(new Error("timeout"));
      },
    };
    const result = await runBench(
      artefact,
      cas,
      [runnerOk("claude"), capricieux],
      {},
      () => new Date(0),
    );
    expect(result.executions.some((e) => e.targetModel === "gemini")).toBe(false);
    expect(result.testedModels.map((m) => m.model)).toEqual(["claude"]);
    expect(result.failedModels.map((f) => f.model)).toEqual(["gemini"]);
  });

  it("clé présente mais service en panne : le banc continue, le modèle reste NON TESTÉ", async () => {
    // Le scénario complet, du vrai runner tiers jusqu'au périmètre affiché : la clé est là,
    // le fournisseur répond 500. Le livre doit dire « non testé sur ChatGPT », pas échouer.
    const enPanne = ((url: string, init: Record<string, unknown>) => {
      void url;
      void init;
      return Promise.resolve({
        ok: false,
        status: 500,
        text: () => Promise.resolve("internal server error"),
      });
    }) as unknown as FetchLike;

    const runners = createBenchRunners({
      gateway: fausseGateway(),
      keys: { openai: "sk-clef-de-test" },
      fetch: enPanne,
      queue: new LlmQueue({ concurrency: 1 }),
      sleep: () => Promise.resolve(),
    });
    const result = await runBench(artefact, cas, runners, {}, () => new Date(0));

    expect(result.testedModels.map((m) => m.model)).toEqual(["claude"]);
    expect(result.failedModels.map((f) => f.model)).toEqual(["chatgpt"]);
    expect(result.unavailableModels).toEqual(["gemini"]);
  });

  it("un runner NON optionnel qui échoue condamne toujours l'artefact", async () => {
    // Le pendant du test précédent : la tolérance ne vaut que pour les connecteurs tiers.
    // Si la passerelle Claude tombe, l'artefact n'a été exécuté par personne.
    await expect(
      runBench(artefact, cas, [runnerQuiEchoue("claude", false)], {}, () => new Date(0)),
    ).rejects.toThrow(/502/);
  });

  it("MONTRE à J16 le connecteur en échec, pour qu'il juge le périmètre réel (docs/10 §5)", async () => {
    // « J16 adapte son verdict au périmètre réellement testé » : encore faut-il qu'il le
    // connaisse. Un connecteur tombé passé sous silence laisserait le juge croire que le
    // prompt a été validé sur trois modèles.
    const result = await runBench(
      artefact,
      cas,
      [runnerOk("claude"), runnerQuiEchoue("chatgpt", true)],
      {},
      () => new Date(0),
    );
    const texte = buildBenchJudgeText(artefact, cas, result);
    expect(texte).toContain("NON TESTÉ (connecteur en échec) : chatgpt");
    expect(texte).toMatch(/N'attribue à aucun modèle non testé/);
  });

  it("refuse de rendre un banc dont AUCUNE exécution n'a abouti", async () => {
    await expect(
      runBench(artefact, cas, [runnerQuiEchoue("chatgpt", true)], {}, () => new Date(0)),
    ).rejects.toThrow(/aucune exécution/i);
  });
});
