/**
 * Les secrets, de bout en bout — docs/18 §1, docs/16 §1.
 *
 * Le fichier couvre à la fois le chargement (`@bookforge/shared`) et la commande
 * `bookforge secrets` : le lot 10 tient `packages/shared` en zone à écrivain unique, et un
 * test de comportement vaut mieux là où il peut vivre que nulle part.
 *
 * ZONE SENSIBLE : ce chantier touche les fichiers de l'utilisateur. Tout s'écrit dans un
 * `mkdtempSync`, jamais dans `~/BookForge` — et les valeurs employées ici sont
 * ostensiblement fausses (aucun secret en dur, CLAUDE.md).
 */

import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import { inspect } from "node:util";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BookForgeError,
  createPaths,
  listSecrets,
  loadSecrets,
  secretFileName,
  writeSecret,
  type BookForgePaths,
} from "@bookforge/shared";
import { runSecretsList, runSecretsSet } from "./secrets";
import { renderSecretsList, renderSecretsSet } from "../lib/render";
import { readStdin } from "../lib/stdin";

/** Valeur manifestement factice : le dépôt ne contient aucun secret (docs/18 §1). */
const FAUSSE_CLE = "sk-valeur-de-test-jamais-valable";

let dir: string;
let paths: BookForgePaths;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "bookforge-secrets-"));
  paths = createPaths(join(dir, "data"));
  paths.ensureBaseDirs();
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Dépose un fichier de secret brut, comme le ferait `echo … > openai.key`. */
function deposer(name: string, contenu: string): string {
  const file = join(paths.secrets, name);
  writeFileSync(file, contenu, "utf8");
  return file;
}

/* ------------------------------------------------------- chargement en mémoire */

describe("chargement des secrets (docs/18 §1 : « chargée en mémoire au démarrage »)", () => {
  it("lit la clé et la DÉTOURE de son saut de ligne", () => {
    // `echo "sk-…" > openai.key` ajoute un `\n`. Parti dans un en-tête `Authorization:
    // Bearer sk-…\n`, il donne un 401 que rien n'explique.
    deposer("openai.key", `${FAUSSE_CLE}\n`);
    const secrets = loadSecrets({ directory: paths.secrets, platform: "win32" });
    expect(secrets.get("openai")).toBe(FAUSSE_CLE);
    expect(secrets.names).toEqual(["openai"]);
  });

  it("traite un fichier VIDE comme une clé absente, jamais comme une clé vide", () => {
    // Une clé vide se présenterait comme une clé valable et partirait telle quelle dans
    // l'en-tête d'appel : la passerelle échouerait sans jamais dire ce qui manque.
    deposer("openai.key", "   \n");
    const secrets = loadSecrets({ directory: paths.secrets, platform: "win32" });
    expect(secrets.has("openai")).toBe(false);
    expect(secrets.get("openai")).toBeUndefined();
  });

  it("REFUSE de charger une clé lisible au-delà de son propriétaire", () => {
    // docs/18 §1 dit « chmod 600 ». Charger quand même en avertissant reviendrait à
    // valider une clé déjà compromise : tout compte de la machine peut la lire.
    const file = deposer("openai.key", FAUSSE_CLE);
    expect(() =>
      loadSecrets({ directory: paths.secrets, platform: "linux", fileMode: () => 0o644 }),
    ).toThrowError(BookForgeError);
    try {
      loadSecrets({ directory: paths.secrets, platform: "linux", fileMode: () => 0o644 });
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toMatch(/chmod 600/);
      expect(message).toContain(file);
      // Le refus ne recrache évidemment pas ce qu'il refuse.
      expect(message).not.toContain(FAUSSE_CLE);
    }
  });

  it("accepte 0600, et ne regarde pas les permissions là où elles n'existent pas", () => {
    deposer("openai.key", FAUSSE_CLE);
    expect(
      loadSecrets({ directory: paths.secrets, platform: "linux", fileMode: () => 0o600 }).get(
        "openai",
      ),
    ).toBe(FAUSSE_CLE);
    // Windows n'a pas de bits POSIX : refuser sur cette base y bloquerait TOUT.
    expect(loadSecrets({ directory: paths.secrets, platform: "win32" }).get("openai")).toBe(
      FAUSSE_CLE,
    );
  });

  it("un dossier de secrets absent n'est pas une erreur : aucune clé n'est obligatoire", () => {
    const secrets = loadSecrets({ directory: join(dir, "nulle-part"), platform: "win32" });
    expect(secrets.names).toEqual([]);
  });

  it("ignore ce qui n'est pas une clé : notes, sous-dossiers, fichiers sans suffixe", () => {
    deposer("README.md", "mes notes");
    deposer("openai.txt", "pas une clé");
    mkdirSync(join(paths.secrets, "vieux.key"), { recursive: true });
    deposer("gemini.key", FAUSSE_CLE);

    const secrets = loadSecrets({ directory: paths.secrets, platform: "win32" });
    expect(secrets.names).toEqual(["gemini"]);
  });

  it("`require` d'un secret absent dit quoi faire, sans faire semblant", () => {
    const secrets = loadSecrets({ directory: paths.secrets, platform: "win32" });
    expect(() => secrets.require("openai")).toThrowError(/bookforge secrets set openai/);
  });
});

describe("les secrets chargés ne peuvent PAS être imprimés (docs/18 §1)", () => {
  it("ni en JSON, ni en interpolation, ni par console.log", () => {
    // « jamais dans les logs, jamais dans les exports ni les rapports ». Le filtre de
    // rédaction du logger est un filet ; ici, il n'y a rien à masquer parce qu'il n'y a
    // rien à imprimer.
    deposer("openai.key", FAUSSE_CLE);
    const secrets = loadSecrets({ directory: paths.secrets, platform: "win32" });

    expect(JSON.stringify(secrets)).not.toContain(FAUSSE_CLE);
    expect(JSON.stringify({ contexte: "démarrage", secrets })).not.toContain(FAUSSE_CLE);
    expect(`${secrets}`).not.toContain(FAUSSE_CLE);
    expect(inspect(secrets, { depth: 10 })).not.toContain(FAUSSE_CLE);
    expect(inspect({ secrets }, { depth: 10 })).not.toContain(FAUSSE_CLE);
    // …et la valeur reste accessible à qui la demande explicitement.
    expect(secrets.get("openai")).toBe(FAUSSE_CLE);
  });

  it("l'inventaire ne lit aucun contenu : noms, tailles, permissions, rien d'autre", () => {
    deposer("openai.key", FAUSSE_CLE);
    const infos = listSecrets(paths.secrets);
    expect(infos.map((info) => info.name)).toEqual(["openai"]);
    expect(JSON.stringify(infos)).not.toContain(FAUSSE_CLE);
    expect(infos[0]?.sizeBytes).toBe(FAUSSE_CLE.length);
    expect(infos[0]?.empty).toBe(false);
  });
});

/* ----------------------------------------------------------------- écriture */

describe("dépôt d'un secret (docs/18 §1 : chmod 600)", () => {
  it("écrit la clé et referme le fichier, même s'il existait grand ouvert", () => {
    const file = deposer("openai.key", "ancienne-valeur");
    if (process.platform !== "win32") chmodSync(file, 0o644);

    const info = writeSecret(paths.secrets, "openai", `${FAUSSE_CLE}\n`);
    expect(info.file).toBe(file);
    expect(readFileSync(file, "utf8").trim()).toBe(FAUSSE_CLE);
    if (process.platform !== "win32") {
      // `writeFileSync({mode})` est filtré par l'umask ET ignoré si le fichier existe
      // déjà : sans le `chmod` explicite, la clé restait en 0644.
      expect(statSync(file).mode & 0o777).toBe(0o600);
    }
  });

  it("REFUSE une valeur vide plutôt que d'écrire une clé qui n'en est pas une", () => {
    expect(() => writeSecret(paths.secrets, "openai", "  \n ")).toThrowError(/vide/);
    expect(listSecrets(paths.secrets)).toEqual([]);
  });

  it("REFUSE un nom qui sortirait du dossier des secrets (docs/18 §4)", () => {
    for (const nom of ["../../.ssh/id_rsa", "openai/../../autre", "Open AI", "OPENAI", ""]) {
      expect(() => secretFileName(nom), `nom accepté à tort : ${nom}`).toThrowError(BookForgeError);
      expect(() => writeSecret(paths.secrets, nom, FAUSSE_CLE)).toThrowError(BookForgeError);
    }
    expect(listSecrets(paths.secrets)).toEqual([]);
  });
});

/* -------------------------------------------------------- bookforge secrets */

describe("bookforge secrets — inventaire", () => {
  it("annonce les clés que le produit sait utiliser, même absentes", () => {
    const report = runSecretsList({ paths });
    expect(report.lines.map((line) => line.name)).toEqual(["openai", "gemini", "anthropic"]);
    expect(report.lines.every((line) => !line.present)).toBe(true);
    expect(report.ok).toBe(true);
    expect(renderSecretsList(report, false)).toMatch(/absent/);
  });

  it("ROUGIT sur une clé lisible par d'autres, et dit le chmod exact", () => {
    deposer("openai.key", FAUSSE_CLE);
    const report = runSecretsList({ paths, platform: "linux", fileMode: () => 0o640 });
    const ligne = report.lines.find((line) => line.name === "openai");
    expect(ligne?.tooOpen).toBe(true);
    expect(report.ok).toBe(false);
    expect(renderSecretsList(report, false)).toMatch(/chmod 600/);
  });

  it("signale un fichier VIDE au lieu de le compter comme une clé déposée", () => {
    deposer("openai.key", "");
    const report = runSecretsList({ paths, platform: "win32" });
    const ligne = report.lines.find((line) => line.name === "openai");
    expect(ligne?.present).toBe(true);
    expect(ligne?.empty).toBe(true);
    expect(report.ok).toBe(false);
    expect(renderSecretsList(report, false)).toMatch(/VIDE/);
  });

  it("affiche aussi les clés inconnues du produit : elles occupent le dossier", () => {
    deposer("mistral.key", FAUSSE_CLE);
    const report = runSecretsList({ paths, platform: "win32" });
    expect(report.lines.map((line) => line.name)).toContain("mistral");
  });

  it("n'imprime JAMAIS une valeur, ni entière ni tronquée", () => {
    deposer("openai.key", FAUSSE_CLE);
    const report = runSecretsList({ paths, platform: "win32" });
    expect(JSON.stringify(report)).not.toContain(FAUSSE_CLE);
    const rendu = renderSecretsList(report, false);
    expect(rendu).not.toContain(FAUSSE_CLE);
    // Pas même les derniers caractères : un aperçu suffit à identifier une clé.
    expect(rendu).not.toContain(FAUSSE_CLE.slice(-6));
  });
});

describe("bookforge secrets set <nom>", () => {
  it("dépose la clé, dit où, et ne la réaffiche pas", () => {
    const report = runSecretsSet({ paths }, { name: "openai", value: `${FAUSSE_CLE}\n` });
    expect(report.ok).toBe(true);
    expect(report.name).toBe("openai");
    expect(report.replaced).toBe(false);
    expect(readFileSync(join(paths.secrets, "openai.key"), "utf8").trim()).toBe(FAUSSE_CLE);

    expect(JSON.stringify(report)).not.toContain(FAUSSE_CLE);
    expect(renderSecretsSet(report, false)).not.toContain(FAUSSE_CLE);
    expect(renderSecretsSet(report, false)).toMatch(/Secret enregistré/);
  });

  it("dit qu'il REMPLACE une clé existante — l'ancienne est perdue", () => {
    runSecretsSet({ paths }, { name: "openai", value: "premiere-valeur-factice" });
    const report = runSecretsSet({ paths }, { name: "openai", value: FAUSSE_CLE });
    expect(report.replaced).toBe(true);
    expect(renderSecretsSet(report, false)).toMatch(/remplacé/);
  });

  it("n'invente pas un remplacement à cause d'un nom qui finit pareil", () => {
    // `"myopenai.key".endsWith("openai.key")` vaut `true` : la comparaison portait sur une
    // fin de chaîne, et le rapport annonçait la perte d'une clé qui n'existait pas.
    deposer("myopenai.key", FAUSSE_CLE);
    const report = runSecretsSet({ paths }, { name: "openai", value: FAUSSE_CLE });
    expect(report.replaced).toBe(false);
  });

  it("refuse un nom de chemin et n'écrit rien du tout", () => {
    const report = runSecretsSet({ paths }, { name: "../evasion", value: FAUSSE_CLE });
    expect(report.ok).toBe(false);
    expect(report.error).toMatch(/Nom de secret invalide/);
    expect(listSecrets(paths.secrets)).toEqual([]);
    expect(renderSecretsSet(report, false)).toMatch(/ÉCHEC/);
  });

  it("refuse une valeur vide et le dit, plutôt que d'écrire un fichier trompeur", () => {
    const report = runSecretsSet({ paths }, { name: "openai", value: "\n\n" });
    expect(report.ok).toBe(false);
    expect(report.error).toMatch(/vide/);
    expect(listSecrets(paths.secrets)).toEqual([]);
  });
});

describe("la valeur arrive par l'entrée standard, jamais par la ligne de commande", () => {
  /** Faux `process.stdin` : le cast est le seul moyen d'imiter `isTTY` sans terminal. */
  const commeStdin = (stream: Readable, isTTY: boolean): NodeJS.ReadStream =>
    Object.assign(stream, { isTTY }) as unknown as NodeJS.ReadStream;

  it("lit tout ce qui est redirigé (`secrets set openai < cle.txt`)", async () => {
    const flux = commeStdin(Readable.from([`${FAUSSE_CLE}\n`]), false);
    await expect(readStdin(flux)).resolves.toBe(`${FAUSSE_CLE}\n`);
  });

  it("rend `undefined` sur un terminal interactif au lieu d'attendre sans un mot", () => {
    // Un CLI figé sur un curseur qui clignote passe pour planté : mieux vaut expliquer
    // l'usage. C'est ce que fait `index.ts` de ce `undefined`.
    const flux = commeStdin(Readable.from([]), true);
    return expect(readStdin(flux)).resolves.toBeUndefined();
  });
});
