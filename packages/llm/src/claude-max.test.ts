/**
 * `ClaudeMaxTransport` — le SEUL chemin de production (ADR-2), et il n'avait aucun test.
 *
 * Ces tests injectent un faux `query` reproduisant la forme RÉELLE des messages du Claude
 * Agent SDK. C'est le point clé : le SDK n'est pas installé et la déclaration de types est
 * écrite par le projet lui-même, si bien qu'une lecture erronée du message final passerait
 * le typage sans que rien ne la contredise — et la production ne rendrait jamais un mot.
 */

import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ClaudeMaxTransport, imageMediaType } from "./claude-max";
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
