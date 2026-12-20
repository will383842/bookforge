/**
 * `ClaudeMaxTransport` — le SEUL chemin de production (ADR-2), et il n'avait aucun test.
 *
 * Ces tests injectent un faux `query` reproduisant la forme RÉELLE des messages du Claude
 * Agent SDK. C'est le point clé : le SDK n'est pas installé et la déclaration de types est
 * écrite par le projet lui-même, si bien qu'une lecture erronée du message final passerait
 * le typage sans que rien ne la contredise — et la production ne rendrait jamais un mot.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  ClaudeMaxTransport,
  createClaudeMaxGateway,
  imageMediaType,
  verifierEnvironnementForfait,
} from "./claude-max";
import type { AgentSdkMessage, AgentSdkUserMessage } from "./claude-max";
import type { LlmRequest } from "./types";

function requete(overrides: Partial<LlmRequest> = {}): LlmRequest {
  return {
    promptKey: "E3-redacteur-chapitre",
    compiled: "Rédige le chapitre 3.",
    model: "sonnet",
    outputSchema: z.object({}),
    meta: { context: "test" },
    ...overrides,
  };
}

/** Capture ce qui est passé au SDK et rejoue une conversation scriptée. */
function faussSdk(messages: AgentSdkMessage[]): {
  query: (input: {
    prompt: unknown;
    options?: Record<string, unknown>;
  }) => AsyncIterable<AgentSdkMessage>;
  vu: { prompt?: unknown; options?: Record<string, unknown> };
} {
  const vu: { prompt?: unknown; options?: Record<string, unknown> } = {};
  return {
    vu,
    query: (input) => {
      vu.prompt = input.prompt;
      vu.options = input.options;
      return (async function* () {
        for (const message of messages) yield message;
      })();
    },
  };
}

describe("lecture du message final du SDK", () => {
  it("lit le texte dans `result` — le champ que le SDK renseigne réellement", async () => {
    // C'est le défaut qui aurait rendu la production totalement muette : le message final
    // porte `result`, pas `text`. Lire le mauvais champ faisait lever « aucun texte rendu »
    // sur CHAQUE appel réel, sans qu'aucun test ni le typage ne puisse le voir.
    const { query } = faussSdk([
      { type: "assistant", text: "réflexion intermédiaire" },
      { type: "result", subtype: "success", result: '{"titre":"ok"}' },
    ]);
    const transport = new ClaudeMaxTransport({ query });

    const sent = await transport.send({ request: requete(), model: "claude-sonnet-5" });
    expect(sent.text).toBe('{"titre":"ok"}');
  });

  it("tolère `text` sur le message final, exposé par certaines versions", async () => {
    const { query } = faussSdk([{ type: "result", subtype: "success", text: '{"titre":"ok"}' }]);
    const transport = new ClaudeMaxTransport({ query });
    const sent = await transport.send({ request: requete(), model: "claude-sonnet-5" });
    expect(sent.text).toBe('{"titre":"ok"}');
  });

  it("se rabat sur les messages assistant si aucun résultat final n'arrive", async () => {
    const { query } = faussSdk([{ type: "assistant", text: '{"titre":"partiel"}' }]);
    const transport = new ClaudeMaxTransport({ query });
    const sent = await transport.send({ request: requete(), model: "claude-sonnet-5" });
    expect(sent.text).toBe('{"titre":"partiel"}');
  });

  it("LÈVE quand le SDK ne rend aucun texte, au lieu de rendre une chaîne vide", async () => {
    const { query } = faussSdk([{ type: "system", subtype: "init" }]);
    const transport = new ClaudeMaxTransport({ query });
    await expect(transport.send({ request: requete(), model: "claude-sonnet-5" })).rejects.toThrow(
      /aucun texte/,
    );
  });
});

describe("outillage accordé à la session (docs/05 §1)", () => {
  it("n'accorde AUCUN outil par défaut, et refuse explicitement disque et shell", async () => {
    // Une session de rédaction n'a aucune raison de lire ou d'écrire des fichiers. Le mode
    // de permission supprime la confirmation : la sûreté doit donc venir de la liste.
    const { query, vu } = faussSdk([{ type: "result", result: "{}" }]);
    await new ClaudeMaxTransport({ query }).send({ request: requete(), model: "claude-sonnet-5" });

    expect(vu.options?.allowedTools).toEqual([]);
    const refuses = vu.options?.disallowedTools as string[];
    for (const outil of ["Bash", "Read", "Write", "Edit"]) {
      expect(refuses, `${outil} devrait être explicitement refusé`).toContain(outil);
    }
    expect(vu.options?.settingSources).toEqual([]);
  });

  it("n'accorde la recherche web que lorsqu'elle est demandée", async () => {
    const { query, vu } = faussSdk([{ type: "result", result: "{}" }]);
    await new ClaudeMaxTransport({ query }).send({
      request: requete({ tools: ["web_search"] }),
      model: "claude-sonnet-5",
    });
    expect(vu.options?.allowedTools).toEqual(["WebSearch"]);
  });

  it("ne persiste aucune session : un appel = une session éphémère (docs/05 §2)", async () => {
    const { query, vu } = faussSdk([{ type: "result", result: "{}" }]);
    await new ClaudeMaxTransport({ query }).send({ request: requete(), model: "claude-opus-5" });

    expect(vu.options?.persistSession).toBe(false);
    expect(vu.options?.model).toBe("claude-opus-5");
    expect(typeof vu.options?.systemPrompt).toBe("string");
  });
});

describe("pièces jointes images (J11, docs/05 §1)", () => {
  it("bascule en mode FLUX et joint l'image en base64", async () => {
    // Le mode « message unique » du SDK ne supporte PAS les images : la documentation est
    // explicite. Sans cette bascule, un juge multimodal recevrait l'appel SANS son image,
    // sans la moindre erreur — un échec silencieux sur un juge d'image.
    const { query, vu } = faussSdk([{ type: "result", result: "{}" }]);
    const transport = new ClaudeMaxTransport({ query });

    await transport.send({
      request: requete({
        attachments: [{ type: "image", path: "packages/llm/src/__fixtures__/pixel.png" }],
      }),
      model: "claude-sonnet-5",
    });

    // Le prompt n'est plus une chaîne mais un flux de messages utilisateur.
    expect(typeof vu.prompt).not.toBe("string");
  });

  it("envoie texte PUIS image, dans un seul message utilisateur", async () => {
    const { query, vu } = faussSdk([{ type: "result", result: "{}" }]);
    await new ClaudeMaxTransport({ query }).send({
      request: requete({
        attachments: [{ type: "image", path: "packages/llm/src/__fixtures__/pixel.png" }],
      }),
      model: "claude-sonnet-5",
    });

    const messages: AgentSdkUserMessage[] = [];
    for await (const message of vu.prompt as AsyncIterable<AgentSdkUserMessage>) {
      messages.push(message);
    }

    expect(messages).toHaveLength(1);
    const content = messages[0]?.message.content;
    expect(Array.isArray(content)).toBe(true);
    if (!Array.isArray(content)) return;
    expect(content[0]?.type).toBe("text");
    expect(content[1]?.type).toBe("image");
    if (content[1]?.type !== "image") return;
    expect(content[1].source.type).toBe("base64");
    expect(content[1].source.data.length).toBeGreaterThan(0);
  });

  it("REFUSE un format d'image que le modèle ne sait pas lire", async () => {
    expect(() => imageMediaType("couverture.png")).not.toThrow();
    expect(imageMediaType("photo.JPG")).toBe("image/jpeg");
    expect(() => imageMediaType("dossier/fichier.svg")).toThrow(/non supporté/);
    expect(() => imageMediaType("sans-extension")).toThrow(/non supporté/);
  });

  it("remonte une image illisible comme une erreur de CET appel", async () => {
    const { query } = faussSdk([{ type: "result", result: "{}" }]);
    const transport = new ClaudeMaxTransport({ query });

    await expect(
      transport.send({
        request: requete({ attachments: [{ type: "image", path: "n-existe-pas.png" }] }),
        model: "claude-sonnet-5",
      }),
    ).rejects.toThrow();
  });
});

describe("maxTurns — un plafond, jamais un objectif", () => {
  /**
   * Le plafond valait 1 sans outil, sur l'hypothèse « sans outil, une seule passe suffit ».
   * `S4-positionnement-buzz` a échoué trois fois d'affilée dessus en production réelle, le
   * 2026-08-10 : un modèle qui réfléchit avant de répondre prend légitimement plus d'un
   * tour. Trois tentatives payées pour une hypothèse fausse.
   */
  it("laisse plusieurs tours même SANS outil", async () => {
    const { query, vu } = faussSdk([
      { type: "result", subtype: "success", result: '{"titre":"ok"}' },
    ]);
    const transport = new ClaudeMaxTransport({ query });
    await transport.send({ request: requete(), model: "claude-sonnet-5" });
    expect(
      Number(vu.options?.maxTurns ?? 0),
      "un seul tour transforme une réponse longue en échec d'étape",
    ).toBeGreaterThan(1);
  });

  /**
   * Le test ci-dessus (« > 1 ») laissait passer n'importe quel chiffre plausible, et c'est
   * ainsi que 4 a été posé — puis atteint par `S4` le 2026-08-10, trois tentatives payées.
   *
   * Sans outil, ce plafond n'ARBITRE RIEN : le modèle rend la main quand il a fini, il n'a
   * aucun moyen de boucler, et le quota est borné ailleurs. Le seul rôle légitime du chiffre
   * est d'arrêter un emballement. Il doit donc être franchement au-dessus de tout besoin
   * légitime — raisonnement long, sortie structurée volumineuse — et non calibré sur ce
   * qu'on imagine suffire.
   */
  it("pose un GARDE-FOU sans outil, pas un budget calibré à vue", async () => {
    const { query, vu } = faussSdk([
      { type: "result", subtype: "success", result: '{"titre":"ok"}' },
    ]);
    await new ClaudeMaxTransport({ query }).send({ request: requete(), model: "claude-sonnet-5" });
    expect(
      Number(vu.options?.maxTurns ?? 0),
      "un plafond calibré sur ce qu'on IMAGINE suffire se fait atteindre par une étape normale",
    ).toBeGreaterThanOrEqual(20);
  });

  it("transmet `effort` au SDK quand la requête le porte — et rien quand elle ne le porte pas", async () => {
    /**
     * `W1-chirurgien-du-fond` ne pendait pas : il PENSAIT — flux `thinking_tokens` continu
     * pendant plus de trente minutes (2026-08-11), tour unique jamais fini, trois timeouts.
     * Une passe de réécriture est un travail d'exécution, pas de conception : `effort`
     * borne la délibération là où le plafond de délai ne fait que la tuer trop tard.
     */
    const avec = faussSdk([{ type: "result", subtype: "success", result: '{"titre":"ok"}' }]);
    await new ClaudeMaxTransport({ query: avec.query }).send({
      request: requete({ effort: "medium" }),
      model: "claude-sonnet-5",
    });
    expect(avec.vu.options?.effort).toBe("medium");

    const sans = faussSdk([{ type: "result", subtype: "success", result: '{"titre":"ok"}' }]);
    await new ClaudeMaxTransport({ query: sans.query }).send({
      request: requete(),
      model: "claude-sonnet-5",
    });
    expect(sans.vu.options?.effort).toBeUndefined();
  });

  it("en laisse davantage AVEC outils — la recherche web en consomme par nature", async () => {
    const avec = faussSdk([{ type: "result", subtype: "success", result: '{"titre":"ok"}' }]);
    await new ClaudeMaxTransport({ query: avec.query }).send({
      request: requete({ tools: ["web_search"] }),
      model: "claude-sonnet-5",
    });
    const sans = faussSdk([{ type: "result", subtype: "success", result: '{"titre":"ok"}' }]);
    await new ClaudeMaxTransport({ query: sans.query }).send({
      request: requete(),
      model: "claude-sonnet-5",
    });
    expect(Number(avec.vu.options?.maxTurns ?? 0)).toBeGreaterThan(
      Number(sans.vu.options?.maxTurns ?? 0),
    );
  });
});

describe("mode forfait : refuse de démarrer si une clé d'API est présente", () => {
  // L'environnement du processus de test ne doit pas dicter le résultat.
  beforeEach(() => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  const query = () => (async function* () {})();

  it("lève un message clair si ANTHROPIC_API_KEY est présente", () => {
    expect(() =>
      verifierEnvironnementForfait({ ANTHROPIC_API_KEY: "sk-ant-FAUSSE-forfait-1234" }),
    ).toThrow(/ANTHROPIC_API_KEY.*factur/is);
  });

  it("lève aussi si ANTHROPIC_AUTH_TOKEN est présent (le SDK la préfère à la session)", () => {
    expect(() =>
      verifierEnvironnementForfait({ ANTHROPIC_AUTH_TOKEN: "jeton-FAUSSE-forfait-1234" }),
    ).toThrow(/ANTHROPIC_AUTH_TOKEN/);
    try {
      verifierEnvironnementForfait({ ANTHROPIC_AUTH_TOKEN: "jeton-FAUSSE-forfait-1234" });
    } catch (erreur) {
      expect(String((erreur as Error).message)).not.toContain("FAUSSE-forfait-1234");
    }
    expect(() => verifierEnvironnementForfait({ ANTHROPIC_AUTH_TOKEN: "  " })).not.toThrow();
  });

  it("le message ne contient jamais la valeur de la clé", () => {
    try {
      verifierEnvironnementForfait({ ANTHROPIC_API_KEY: "sk-ant-FAUSSE-forfait-1234" });
      expect.unreachable();
    } catch (erreur) {
      expect(String((erreur as Error).message)).not.toContain("FAUSSE-forfait-1234");
    }
  });

  it("refuse aussi à la création de la passerelle", () => {
    expect(() =>
      createClaudeMaxGateway({ query, env: { ANTHROPIC_API_KEY: "sk-ant-FAUSSE-forfait-1234" } }),
    ).toThrow(/ANTHROPIC_API_KEY/);
  });

  it("démarre quand la variable est absente ou vide", () => {
    expect(() => createClaudeMaxGateway({ query, env: {} })).not.toThrow();
    expect(() => createClaudeMaxGateway({ query, env: { ANTHROPIC_API_KEY: "  " } })).not.toThrow();
  });
});

describe("forfait : environnement du processus du SDK et garde (PR 48, point 10)", () => {
  it("GH_TOKEN et GITHUB_TOKEN ne sont jamais transmis au processus lancé par le SDK", async () => {
    const { query, vu } = faussSdk([{ type: "result", subtype: "success", result: "{}" }]);
    const transport = new ClaudeMaxTransport({
      query,
      env: { PATH: "/usr/bin", GH_TOKEN: "ghs_SECRET", GITHUB_TOKEN: "ghs_AUTRE", HOME: "/h" },
    });
    await transport.send({ request: requete(), model: "sonnet" });
    const env = vu.options?.["env"] as Record<string, string> | undefined;
    expect(env).toBeDefined();
    expect(env).toMatchObject({ PATH: "/usr/bin", HOME: "/h" });
    expect(env).not.toHaveProperty("GH_TOKEN");
    expect(env).not.toHaveProperty("GITHUB_TOKEN");
  });

  it("la garde est consultée AVANT chaque appel ; un refus empêche l'envoi", async () => {
    const { query, vu } = faussSdk([{ type: "result", subtype: "success", result: "{}" }]);
    const refus = new Error("refusé par la garde");
    const transport = new ClaudeMaxTransport({
      query,
      avant: async () => {
        throw refus;
      },
    });
    await expect(transport.send({ request: requete(), model: "sonnet" })).rejects.toBe(refus);
    expect(vu.prompt).toBeUndefined();
  });
});
