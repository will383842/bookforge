/**
 * Le service de fichiers : ce qu'il sert, et surtout ce qu'il refuse.
 *
 * Le premier test est celui qui manquait — et son absence coûtait TOUTES les images du
 * Studio : `Asset.filePath` est absolu, la route refusait tout chemin absolu, la galerie de
 * visuels et la couverture étaient vides sur chaque écran. Un contrôle mal posé ne se voit
 * pas dans le code ; il se voit sur une donnée réelle.
 */

import { describe, expect, it } from "vitest";
import { resoudreFichierServi } from "./fichier-servi";

const RACINE = process.platform === "win32" ? "C:\\Users\\test\\BookForge" : "/home/test/BookForge";
const sous = (...bouts: string[]): string =>
  process.platform === "win32" ? `${RACINE}\\${bouts.join("\\")}` : `${RACINE}/${bouts.join("/")}`;

describe("resoudreFichierServi — ce qui est servi", () => {
  it("sert un chemin ABSOLU sous la racine : c'est la forme stockée en base", () => {
    // LE défaut. `Asset.filePath` vaut « C:\…\BookForge\assets\<livre>\visuels\x.png » et
    // les écrans le passent tel quel. La règle d'avant refusait la forme au lieu de juger
    // l'atterrissage : aucune image ne s'affichait nulle part.
    const r = resoudreFichierServi(sous("assets", "livre-1", "visuels", "schema.png"), RACINE);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.contentType).toBe("image/png");
  });

  it("sert un chemin relatif à la racine", () => {
    const r = resoudreFichierServi("assets/livre-1/couverture/couverture-ebook.jpg", RACINE);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.contentType).toBe("image/jpeg");
  });

  it("sert les exports — l'EPUB et le PDF du kit se téléchargent depuis le Studio", () => {
    expect(resoudreFichierServi("exports/livre-1/1.0/kit-kdp/livre.epub", RACINE).ok).toBe(true);
    expect(resoudreFichierServi("exports/livre-1/1.0/kit-kdp/interieur.pdf", RACINE).ok).toBe(true);
  });
});

describe("resoudreFichierServi — ce qui est refusé", () => {
  it("refuse une remontée hors de la racine, même en chemin relatif", () => {
    const r = resoudreFichierServi("../../.ssh/id_rsa", RACINE);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(403);
  });

  it("refuse un absolu HORS racine — la permissivité nouvelle ne doit pas devenir une porte", () => {
    const ailleurs = process.platform === "win32" ? "C:\\Windows\\win.ini" : "/etc/passwd";
    const r = resoudreFichierServi(ailleurs, RACINE);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(403);
  });

  it("refuse un voisin dont le nom commence comme la racine", () => {
    // `BookForgeAutre` n'est pas un sous-dossier de `BookForge` : un `startsWith` sur les
    // chaînes le laissait passer.
    const voisin = `${RACINE}Autre`;
    const r = resoudreFichierServi(
      process.platform === "win32" ? `${voisin}\\assets\\x.png` : `${voisin}/assets/x.png`,
      RACINE,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(403);
  });

  it("refuse les dossiers non servis, secrets en tête", () => {
    for (const chemin of ["secrets/openai.key", "config.json", "backups/dump.sql", "logs/a.png"]) {
      const r = resoudreFichierServi(chemin, RACINE);
      expect(r.ok, chemin).toBe(false);
      if (!r.ok) expect(r.status).toBe(403);
    }
    // Et par la forme absolue, qui est celle qu'un attaquant essaierait maintenant.
    const r = resoudreFichierServi(sous("secrets", "openai.key"), RACINE);
    expect(r.ok).toBe(false);
  });

  it("refuse un `..` qui repart de assets vers secrets", () => {
    const r = resoudreFichierServi("assets/../secrets/openai.key", RACINE);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(403);
  });

  it("refuse un type inconnu plutôt que de le servir en octet-stream", () => {
    const r = resoudreFichierServi("assets/livre-1/notes.txt", RACINE);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(415);
  });

  it("refuse le vide et l'octet nul", () => {
    expect(resoudreFichierServi(null, RACINE).ok).toBe(false);
    expect(resoudreFichierServi("   ", RACINE).ok).toBe(false);
    expect(resoudreFichierServi("assets/x\0.png", RACINE).ok).toBe(false);
  });
});
