/**
 * Clés TIERCES optionnelles (docs/18 §1, docs/10 §5).
 *
 * Le cas nominal de ce module est l'ABSENCE : la machine de Will n'a pas forcément de clé
 * OpenAI ni Gemini, et ce n'est pas une erreur. Ces tests fixent la frontière : absent =
 * `undefined` sans bruit ; illisible = erreur explicite (un connecteur configuré qui
 * s'éteint en silence serait un « contrôle absent réputé vert ») ; jamais de clé dans un
 * message.
 */

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BookForgeError } from "@bookforge/shared";
import { loadProviderKey, loadProviderKeys, PROVIDER_KEY_FILES } from "./secrets";

/** Chemins composés comme le module les compose — le séparateur diffère sous Windows. */
const SECRETS_DIR = "/s";
const SECRETS_OPENAI = join(SECRETS_DIR, "openai.key");
const SECRETS_GEMINI = join(SECRETS_DIR, "gemini.key");

/** Faux système de fichiers : aucun test ne lit le vrai `~/BookForge/secrets/`. */
function fakeFs(files: Record<string, string | NodeJS.ErrnoException>): {
  readFile: (path: string) => Promise<string>;
  lus: string[];
} {
  const lus: string[] = [];
  return {
    lus,
    readFile(path: string): Promise<string> {
      lus.push(path);
      const entry = files[path];
      if (entry === undefined) {
        const absent: NodeJS.ErrnoException = new Error(`ENOENT: no such file, open '${path}'`);
        absent.code = "ENOENT";
        return Promise.reject(absent);
      }
      if (typeof entry === "string") return Promise.resolve(entry);
      return Promise.reject(entry);
    },
  };
}

describe("loadProviderKey — une clé absente est le cas NOMINAL (docs/10 §5)", () => {
  it("rend `undefined` sans lever quand le fichier n'existe pas", async () => {
    const fs = fakeFs({});
    await expect(
      loadProviderKey("openai", { secretsDir: SECRETS_DIR, readFile: fs.readFile }),
    ).resolves.toBeUndefined();
  });

  it("lit la clé dans `<secrets>/openai.key` et `<secrets>/gemini.key`, et la détoure", async () => {
    const fs = fakeFs({
      [SECRETS_OPENAI]: "  sk-openai-exemple\n",
      [SECRETS_GEMINI]: "AIza-exemple\n",
    });
    await expect(
      loadProviderKey("openai", { secretsDir: SECRETS_DIR, readFile: fs.readFile }),
    ).resolves.toBe("sk-openai-exemple");
    await expect(
      loadProviderKey("gemini", { secretsDir: SECRETS_DIR, readFile: fs.readFile }),
    ).resolves.toBe("AIza-exemple");
    expect(PROVIDER_KEY_FILES.openai).toBe("openai.key");
    expect(PROVIDER_KEY_FILES.gemini).toBe("gemini.key");
  });

  it("traite un fichier VIDE comme une clé absente : le connecteur est indisponible, pas cassé", async () => {
    // Un fichier déposé puis vidé ne doit pas faire tomber une fabrication : le connecteur
    // est tiers et OPTIONNEL. L'honnêteté est préservée ailleurs — le livre affichera
    // « non testé, connecteur non configuré ».
    const fs = fakeFs({ [SECRETS_OPENAI]: "   \n\t " });
    await expect(
      loadProviderKey("openai", { secretsDir: SECRETS_DIR, readFile: fs.readFile }),
    ).resolves.toBeUndefined();
  });

  it("LÈVE si le fichier existe mais reste illisible : un connecteur configuré ne s'éteint pas en silence", async () => {
    // EACCES sur `secrets/` est exactement ce que `bookforge doctor` surveille (docs/18 §1).
    // Le confondre avec « pas de clé » ferait imprimer « non testé sur ChatGPT » alors que
    // la clé est là : un périmètre affiché FAUX, ce que docs/10 §5 interdit.
    const refus: NodeJS.ErrnoException = new Error("EACCES: permission denied");
    refus.code = "EACCES";
    const fs = fakeFs({ [SECRETS_OPENAI]: refus });
    await expect(
      loadProviderKey("openai", { secretsDir: SECRETS_DIR, readFile: fs.readFile }),
    ).rejects.toBeInstanceOf(BookForgeError);
    await expect(
      loadProviderKey("openai", { secretsDir: SECRETS_DIR, readFile: fs.readFile }),
    ).rejects.toThrow(/openai\.key/);
  });

  it("ne cite JAMAIS le contenu du fichier dans l'erreur (docs/18 §1)", async () => {
    const refus: NodeJS.ErrnoException = new Error("EIO: sk-secret-qui-ne-doit-pas-fuiter");
    refus.code = "EIO";
    const fs = fakeFs({ [SECRETS_GEMINI]: refus });
    let message = "";
    try {
      await loadProviderKey("gemini", { secretsDir: SECRETS_DIR, readFile: fs.readFile });
    } catch (erreur) {
      message = erreur instanceof Error ? erreur.message : String(erreur);
    }
    expect(message).toMatch(/gemini\.key/);
    expect(message).not.toContain("sk-secret-qui-ne-doit-pas-fuiter");
  });
});

describe("loadProviderKeys — les deux fournisseurs d'un coup", () => {
  it("ne rend que les clés réellement présentes", async () => {
    const fs = fakeFs({ [SECRETS_GEMINI]: "AIza-exemple" });
    const clefs = await loadProviderKeys({ secretsDir: SECRETS_DIR, readFile: fs.readFile });
    expect(clefs).toEqual({ gemini: "AIza-exemple" });
    expect(fs.lus).toEqual([SECRETS_OPENAI, SECRETS_GEMINI]);
  });

  it("rend un objet VIDE sur une machine sans aucune clé — et ce n'est pas une erreur", async () => {
    const fs = fakeFs({});
    await expect(
      loadProviderKeys({ secretsDir: SECRETS_DIR, readFile: fs.readFile }),
    ).resolves.toEqual({});
  });
});

/**
 * LA CONVERGENCE DU LOT 10 — une seule définition de « clé bien rangée ».
 *
 * Deux escouades ont livré en parallèle un lecteur de secrets : celui-ci, et
 * `loadSecrets`/`listSecrets` dans `@bookforge/shared`. Le second refusait une clé lisible
 * par le groupe ou par les autres ; le premier la chargeait. Le dépôt disait donc deux
 * choses de la même clé selon qui la lisait — et le banc d'essai, qui passe par ici,
 * envoyait à un service tiers une clé que le démarrage aurait refusée.
 */
describe("permissions : le verdict vient de @bookforge/shared", () => {
  it("refuse une clé lisible au-delà de son propriétaire", async () => {
    await expect(
      loadProviderKey("openai", {
        secretsDir: "/quelque/part",
        fileMode: () => 0o644,
        readFile: async () => "sk-compromise",
      }),
    ).rejects.toThrow(/chmod 600/);
  });

  it("charge une clé correctement fermée", async () => {
    await expect(
      loadProviderKey("openai", {
        secretsDir: "/quelque/part",
        fileMode: () => 0o600,
        readFile: async () => "sk-bien-rangee\n",
      }),
    ).resolves.toBe("sk-bien-rangee");
  });

  it("hors POSIX, l'absence de mode ne bloque rien", async () => {
    // Windows n'a pas de bits POSIX. Traiter « pas de mode » comme « mode trop ouvert »
    // rendrait le produit inutilisable sur la machine où il est développé.
    await expect(
      loadProviderKey("gemini", {
        secretsDir: "/quelque/part",
        fileMode: () => undefined,
        readFile: async () => "cle-gemini",
      }),
    ).resolves.toBe("cle-gemini");
  });
});
