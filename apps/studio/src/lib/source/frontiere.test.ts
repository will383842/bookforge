import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Aucun fichier `"use client"` n'importe une VALEUR de `lib/source` (3.8b) : le jeton, le
 * client GitHub et le cache ne doivent jamais entrer dans un paquet envoyé au navigateur.
 * Seul `actions.ts` (portes serveur) peut être importé ; les imports de types sont permis.
 */
function fichiers(d: string): string[] {
  return readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? fichiers(p) : /\.(tsx?|mts)$/.test(n) ? [p] : [];
  });
}

describe("frontière client / serveur de lib/source", () => {
  const racine = join(__dirname, "..", "..");
  const clients = fichiers(racine).filter((f) =>
    /^\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/.*\n\s*)*["']use client["']/.test(readFileSync(f, "utf8")),
  );
  it("repère des fichiers clients (le test ne tourne pas à vide)", () => {
    expect(clients.length).toBeGreaterThan(0);
  });
  it("aucun ne tire une valeur de lib/source, sauf actions.ts", () => {
    const fautes: string[] = [];
    for (const f of clients) {
      const src = readFileSync(f, "utf8");
      const re =
        /import\s+(type\s+)?([^;]*?)from\s+["']([^"']*lib\/source[^"']*|\.{1,2}\/[^"']*source[^"']*)["']/g;
      for (const m of src.matchAll(re)) {
        const [, estType, , cible] = m;
        if (estType !== undefined) continue;
        if (/\/actions$/.test(cible ?? "")) continue;
        if (/^\{\s*(type\s+\w+\s*,?\s*)+\}$/.test((m[2] ?? "").trim())) continue;
        fautes.push(`${f} -> ${cible}`);
      }
      if (/import\s+["'][^"']*lib\/source[^"']*["']/.test(src)) fautes.push(`${f} (import nu)`);
    }
    expect(fautes).toEqual([]);
  });
  it("seuls index.ts et actions.ts portent server-only", () => {
    const dossier = join(racine, "lib", "source");
    const avec = fichiers(dossier)
      .filter((f) => /import\s+["']server-only["']/.test(readFileSync(f, "utf8")))
      .map((f) => f.slice(dossier.length + 1))
      .sort();
    expect(avec).toEqual(["actions.ts", "index.ts"]);
  });
  it("actions.ts n'exporte que les cinq portes (et des types)", () => {
    const src = readFileSync(join(racine, "lib", "source", "actions.ts"), "utf8");
    const valeurs = [
      ...src.matchAll(/^export\s+(?:async\s+)?(function|const|let|class)\s+(\w+)/gm),
    ].map((m) => m[2]);
    expect(valeurs.sort()).toEqual([
      "actualiser",
      "envoyerCommande",
      "renvoyerCommande",
      "testerConnexion",
      "verifierEnvoi",
    ]);
  });
});
