/**
 * Connecteurs TIERS du banc d'essai (docs/10 §5) — OpenAI et Gemini.
 *
 * ZONE QUOTA au sens de CLAUDE.md : ce sont les seuls transports du dépôt qui parlent à un
 * service FACTURÉ À L'APPEL. Aucun test ne doit pouvoir en déclencher un. La garantie est
 * STRUCTURELLE et vérifiée ici : `fetch` est injecté, aucun test n'utilise le `fetch`
 * global, et une clé est obligatoire pour ne serait-ce que construire le transport — sans
 * clé, il n'existe pas d'objet capable d'appeler quoi que ce soit.
 */

import { describe, expect, it } from "vitest";
import { z } from "zod";
import { BookForgeError } from "@bookforge/shared";
import { LlmQueue } from "./queue";
import { SYSTEM_PROMPT } from "./claude-max";
import {
  createGeminiGateway,
  createOpenAiGateway,
  GEMINI_MODEL_BY_INTENT,
  OPENAI_MODEL_BY_INTENT,
  type FetchLike,
} from "./third-party";
import type { LlmRequest } from "./types";

const schema = z.object({ output: z.string() }).strict();

function requete(overrides: Partial<LlmRequest> = {}): LlmRequest {
  return {
    promptKey: "banc-essai-execution",
    compiled: "CORPS PUBLIÉ\n---\nENTRÉE DE TEST : photos.zip",
    model: "sonnet",
    outputSchema: schema,
    meta: { context: "banc d'essai" },
    ...overrides,
  };
}

/** `fetch` de test : enregistre les appels, rend des réponses scriptées. Zéro réseau. */
function fauxFetch(
  reponses: readonly ({ status: number; body: unknown } | Error)[],
): FetchLike & { appels: { url: string; init: Record<string, unknown> }[] } {
  const appels: { url: string; init: Record<string, unknown> }[] = [];
  let index = 0;
  const fn = (url: string, init: Record<string, unknown>): Promise<never> | Promise<unknown> => {
    appels.push({ url, init });
    const reponse = reponses[Math.min(index, reponses.length - 1)];
    index += 1;
    if (reponse instanceof Error) return Promise.reject(reponse);
    const corps = typeof reponse?.body === "string" ? reponse.body : JSON.stringify(reponse?.body);
    return Promise.resolve({
      ok: (reponse?.status ?? 200) >= 200 && (reponse?.status ?? 200) < 300,
      status: reponse?.status ?? 200,
      text: () => Promise.resolve(corps),
    });
  };
  return Object.assign(fn as unknown as FetchLike, { appels });
}

/** Options communes : file dédiée et sommeil instantané — un test ne dort pas. */
function options(
  fetch: FetchLike,
  apiKey = "sk-clef-de-test",
): Parameters<typeof createOpenAiGateway>[0] {
  return {
    apiKey,
    fetch,
    queue: new LlmQueue({ concurrency: 1 }),
    sleep: () => Promise.resolve(),
  };
}

/* ============================================================== OpenAI */

describe("OpenAiTransport — l'appel réellement émis", () => {
  it("poste sur l'API OpenAI avec la clé en en-tête `Authorization`, jamais dans l'URL", async () => {
    const fetch = fauxFetch([{ status: 200, body: { output_text: '{"output":"réponse GPT"}' } }]);
    const gateway = createOpenAiGateway(options(fetch));
    const result = await gateway.run(requete());

    expect(result.ok).toBe(true);
    expect(fetch.appels).toHaveLength(1);
    const appel = fetch.appels[0]!;
    expect(appel.url).toBe("https://api.openai.com/v1/responses");
    // Une clé en query string finit dans tous les journaux d'accès du monde (docs/18 §1).
    expect(appel.url).not.toContain("sk-clef-de-test");
    expect((appel.init.headers as Record<string, string>).authorization).toBe(
      "Bearer sk-clef-de-test",
    );
  });

  it("envoie le prompt compilé et le MÊME system prompt que la passerelle Claude", async () => {
    // Le banc COMPARE des modèles : une consigne système différente selon le fournisseur
    // rendrait la comparaison — et donc la ligne « testé sur X » du livre — sans valeur.
    const fetch = fauxFetch([{ status: 200, body: { output_text: '{"output":"ok"}' } }]);
    const gateway = createOpenAiGateway(options(fetch));
    await gateway.run(requete());

    const corps = JSON.parse(String(fetch.appels[0]!.init.body)) as Record<string, unknown>;
    expect(corps.input).toBe("CORPS PUBLIÉ\n---\nENTRÉE DE TEST : photos.zip");
    expect(corps.instructions).toBe(SYSTEM_PROMPT);
    expect(corps.model).toBe(OPENAI_MODEL_BY_INTENT.sonnet);
  });

  it("résout l'intention vers un modèle OPENAI, jamais vers un identifiant Claude", async () => {
    // Sans résolveur propre, la passerelle générique demandait `claude-sonnet-5` à OpenAI :
    // un appel facturé garanti perdu, et un `resolvedModel` MENTEUR imprimé dans le livre.
    const fetch = fauxFetch([{ status: 200, body: { output_text: '{"output":"ok"}' } }]);
    const gateway = createOpenAiGateway(options(fetch));
    const result = await gateway.run(requete({ model: "opus" }));

    expect(result.usage.resolvedModel).toBe(OPENAI_MODEL_BY_INTENT.opus);
    expect(result.usage.resolvedModel).not.toMatch(/claude/);
    expect(JSON.parse(String(fetch.appels[0]!.init.body)).model).toBe(OPENAI_MODEL_BY_INTENT.opus);
  });

  it("lit aussi la sortie éclatée en blocs `output[].content[].text`", async () => {
    const fetch = fauxFetch([
      {
        status: 200,
        body: {
          output: [
            { type: "reasoning", content: [] },
            { type: "message", content: [{ type: "output_text", text: '{"output":"en blocs"}' }] },
          ],
        },
      },
    ]);
    const gateway = createOpenAiGateway(options(fetch));
    const result = await gateway.run<{ output: string }>(requete());
    expect(result.ok && result.data.output).toBe("en blocs");
  });

  it("N'APPELLE QU'UNE FOIS sur une erreur non transitoire — un appel facturé ne se répète pas", async () => {
    const fetch = fauxFetch([{ status: 400, body: { error: { message: "modèle inconnu" } } }]);
    const gateway = createOpenAiGateway(options(fetch));
    const result = await gateway.run(requete());

    expect(result.ok).toBe(false);
    expect(fetch.appels).toHaveLength(1);
  });

  it("fait remonter un 429 comme `quota_exhausted`, jamais comme un succès", async () => {
    const fetch = fauxFetch([{ status: 429, body: { error: { message: "rate limit reached" } } }]);
    const gateway = createOpenAiGateway(options(fetch));
    const result = await gateway.run(requete());

    expect(result.ok).toBe(false);
    expect(!result.ok && result.failure.kind).toBe("quota_exhausted");
    // Une limite n'est pas transitoire : la marteler est interdit (ADR-10).
    expect(fetch.appels).toHaveLength(1);
  });

  it("refuse un corps qui n'est pas du JSON — page d'erreur d'un proxy, par exemple", async () => {
    // Un intermédiaire (portail captif, proxy d'entreprise) répond du HTML en 200. Le
    // laisser filer donnerait un `extractJson` en échec puis une RELANCE : un second appel
    // facturé pour une réponse qui ne venait même pas du fournisseur.
    const fetch = fauxFetch([{ status: 200, body: "<html>Access denied</html>" }]);
    const gateway = createOpenAiGateway(options(fetch));
    const result = await gateway.run(requete());
    expect(result.ok).toBe(false);
    expect(fetch.appels).toHaveLength(1);
  });

  it("refuse une réponse sans texte au lieu d'inventer une sortie", async () => {
    const fetch = fauxFetch([{ status: 200, body: { output: [] } }]);
    const gateway = createOpenAiGateway(options(fetch));
    const result = await gateway.run(requete());
    expect(result.ok).toBe(false);
  });

  it("cite la correction dans la relance de schéma — sinon le second appel est payé pour rien", async () => {
    // La politique commune n'autorise qu'UNE relance (docs/05 §2). Elle n'a de valeur que
    // si le second appel porte l'erreur de validation : sans elle, le modèle reproduit sa
    // sortie et le fournisseur facture deux fois la même réponse.
    const fetch = fauxFetch([
      { status: 200, body: { output_text: '{"inattendu":true}' } },
      { status: 200, body: { output_text: '{"output":"corrigé"}' } },
    ]);
    const gateway = createOpenAiGateway(options(fetch));
    const result = await gateway.run<{ output: string }>(requete());

    expect(result.ok && result.data.output).toBe("corrigé");
    expect(fetch.appels).toHaveLength(2);
    expect(JSON.parse(String(fetch.appels[1]!.init.body)).input).toContain("CORRECTION EXIGÉE");
  });

  it("exige une clé NON VIDE pour exister : sans clé, aucun objet ne peut appeler le service", () => {
    const fetch = fauxFetch([{ status: 200, body: {} }]);
    expect(() => createOpenAiGateway(options(fetch, "   "))).toThrow(BookForgeError);
    expect(fetch.appels).toHaveLength(0);
  });
});

/* ============================================================== Gemini */

describe("GeminiTransport — l'appel réellement émis", () => {
  const reponseGemini = {
    candidates: [{ content: { parts: [{ text: '{"output":"réponse Gemini"}' }] } }],
  };

  it("met la clé dans l'en-tête `x-goog-api-key` et JAMAIS dans l'URL", async () => {
    // L'API Gemini accepte `?key=…` : c'est le piège. Une clé en URL fuite dans les proxys,
    // les journaux d'accès et les traces d'erreur (docs/18 §1 : « jamais dans les logs »).
    const fetch = fauxFetch([{ status: 200, body: reponseGemini }]);
    const gateway = createGeminiGateway(options(fetch, "AIza-clef-de-test"));
    const result = await gateway.run<{ output: string }>(requete());

    expect(result.ok && result.data.output).toBe("réponse Gemini");
    const appel = fetch.appels[0]!;
    expect(appel.url).not.toContain("AIza-clef-de-test");
    expect(appel.url).toContain(`models/${GEMINI_MODEL_BY_INTENT.sonnet}:generateContent`);
    expect((appel.init.headers as Record<string, string>)["x-goog-api-key"]).toBe(
      "AIza-clef-de-test",
    );
  });

  it("envoie le prompt et la consigne système au format `contents` / `systemInstruction`", async () => {
    const fetch = fauxFetch([{ status: 200, body: reponseGemini }]);
    const gateway = createGeminiGateway(options(fetch, "AIza-clef-de-test"));
    await gateway.run(requete());

    const corps = JSON.parse(String(fetch.appels[0]!.init.body)) as Record<string, never>;
    expect(corps.contents).toEqual([
      { role: "user", parts: [{ text: "CORPS PUBLIÉ\n---\nENTRÉE DE TEST : photos.zip" }] },
    ]);
    expect(corps.systemInstruction).toEqual({ parts: [{ text: SYSTEM_PROMPT }] });
  });

  it("dit qu'une réponse BLOQUÉE est bloquée au lieu de la rendre vide", async () => {
    // Un blocage de sécurité rend `candidates: []` avec 200. Traité en « texte vide », il
    // deviendrait une exécution ratée sans raison lisible ; ici la cause est nommée.
    const fetch = fauxFetch([
      { status: 200, body: { candidates: [], promptFeedback: { blockReason: "SAFETY" } } },
    ]);
    const gateway = createGeminiGateway(options(fetch, "AIza-clef-de-test"));
    const result = await gateway.run(requete());

    expect(result.ok).toBe(false);
    expect(!result.ok && result.failure.message).toMatch(/SAFETY/);
  });

  it("refuse un candidat sans texte au lieu d'archiver une sortie vide", async () => {
    const fetch = fauxFetch([{ status: 200, body: { candidates: [{ content: { parts: [] } }] } }]);
    const gateway = createGeminiGateway(options(fetch, "AIza-clef-de-test"));
    const result = await gateway.run(requete());
    expect(result.ok).toBe(false);
  });

  it("concatène les parts de texte du premier candidat", async () => {
    const fetch = fauxFetch([
      {
        status: 200,
        body: {
          candidates: [{ content: { parts: [{ text: '{"output":"deux ' }, { text: 'parts"}' }] } }],
        },
      },
    ]);
    const gateway = createGeminiGateway(options(fetch, "AIza-clef-de-test"));
    const result = await gateway.run<{ output: string }>(requete());
    expect(result.ok && result.data.output).toBe("deux parts");
  });
});

/* ====================================================== hygiène des secrets */

describe("la clé ne ressort JAMAIS d'un connecteur tiers (docs/18 §1)", () => {
  it("masque la clé dans le message d'erreur d'un appel raté", async () => {
    // Cas réel : un intermédiaire (proxy, SDK, message du service) réécrit l'URL complète
    // dans son erreur. Sans masquage, cette chaîne part dans `LlmCall`, dans les logs pino
    // et dans le rapport qualité — trois endroits où docs/18 §1 interdit qu'elle soit.
    const fetch = fauxFetch([new Error("connect ECONNREFUSED https://x/?key=sk-clef-de-test")]);
    const gateway = createOpenAiGateway(options(fetch));
    const result = await gateway.run(requete());

    expect(result.ok).toBe(false);
    expect(!result.ok && result.failure.message).not.toContain("sk-clef-de-test");
    expect(!result.ok && result.failure.message).toContain("***");
  });

  it("masque la clé renvoyée par le corps d'une réponse en erreur", async () => {
    const fetch = fauxFetch([
      { status: 401, body: { error: { message: "clé invalide : sk-clef-de-test" } } },
    ]);
    const gateway = createOpenAiGateway(options(fetch));
    const result = await gateway.run(requete());

    expect(!result.ok && result.failure.message).not.toContain("sk-clef-de-test");
  });

  it("n'écrit jamais la clé dans le journal des appels (ADR-7)", async () => {
    const fetch = fauxFetch([{ status: 200, body: { output_text: '{"output":"ok"}' } }]);
    const lignes: string[] = [];
    const gateway = createOpenAiGateway({
      ...options(fetch),
      journal: (record) => {
        lignes.push(JSON.stringify(record));
        return Promise.resolve();
      },
    });
    await gateway.run(requete());

    expect(lignes).toHaveLength(1);
    expect(lignes[0]).not.toContain("sk-clef-de-test");
  });
});
