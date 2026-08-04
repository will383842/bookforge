/**
 * Mode RECORD (docs/05 §5). Deux garanties comptent plus que la fonctionnalité elle-même :
 * les fixtures sont ANONYMISÉES (elles sont versionnées dans le dépôt), et une panne
 * d'écriture ne fait jamais échouer un appel déjà payé en quota.
 */

import { describe, expect, it, vi } from "vitest";
import { RecordingTransport, anonymise, fixtureFileName } from "./record";
import type { LlmRequest } from "./types";
import { z } from "zod";

const requete: LlmRequest = {
  promptKey: "E3-redacteur-chapitre",
  compiled: "prompt",
  model: "sonnet",
  outputSchema: z.object({}),
  meta: { context: "record" },
};

describe("anonymisation avant écriture", () => {
  it("retire clés, adresses et chemins personnels", () => {
    const sale = [
      "clé sk-ant-api03-abcdefghijklmnopqrstuvwxyz012345",
      "contact will@axion-ia.com",
      "fichier C:\\Users\\simon\\BookForge\\assets",
      "chemin /home/simon/BookForge",
    ].join("\n");

    const propre = anonymise(sale);
    expect(propre).not.toMatch(/sk-ant-api03-abcdef/);
    expect(propre).not.toMatch(/will@axion-ia\.com/);
    expect(propre).not.toMatch(/simon/);
  });

  it("laisse intact un texte sans donnée personnelle", () => {
    const texte = '{"titre":"Chapitre trois","mots":1200}';
    expect(anonymise(texte)).toBe(texte);
  });
});

describe("nom de fichier de fixture", () => {
  it("neutralise tout ce qui pourrait sortir du dossier", () => {
    expect(fixtureFileName("../../evade")).toBe(".._.._evade.json");
    expect(fixtureFileName("E3-redacteur-chapitre")).toBe("E3-redacteur-chapitre.json");
    expect(fixtureFileName("a/b\\c")).toBe("a_b_c.json");
  });
});

describe("enregistrement", () => {
  it("écrit la réponse et rend le résultat inchangé à l'appelant", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const transport = new RecordingTransport({
      transport: {
        name: "faux",
        send: () => Promise.resolve({ text: '{"ok":true}' }),
      },
      directory: "/fixtures",
      write,
    });

    const sent = await transport.send({ request: requete, model: "claude-sonnet-5" });
    expect(sent.text).toBe('{"ok":true}');
    expect(write).toHaveBeenCalledTimes(1);
    expect(String(write.mock.calls[0]?.[0])).toMatch(/E3-redacteur-chapitre\.json$/);
  });

  it("une panne d'écriture NE FAIT PAS échouer un appel déjà payé en quota", async () => {
    const transport = new RecordingTransport({
      transport: { name: "faux", send: () => Promise.resolve({ text: "réponse" }) },
      directory: "/fixtures",
      write: () => Promise.reject(new Error("disque plein")),
    });

    await expect(transport.send({ request: requete, model: "claude-sonnet-5" })).resolves.toEqual({
      text: "réponse",
    });
  });

  it("n'enregistre JAMAIS le prompt : il contient le manuscrit en cours", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const transport = new RecordingTransport({
      transport: { name: "faux", send: () => Promise.resolve({ text: "réponse" }) },
      directory: "/fixtures",
      write,
    });

    await transport.send({
      request: { ...requete, compiled: "TEXTE CONFIDENTIEL DU LIVRE" },
      model: "claude-sonnet-5",
    });
    expect(String(write.mock.calls[0]?.[1])).not.toMatch(/CONFIDENTIEL/);
  });
});
