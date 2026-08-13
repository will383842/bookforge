import { describe, expect, it } from "vitest";
import { urlDuFichier } from "./url-fichier";
import { resoudreFichierServi } from "./fichier-servi";

describe("urlDuFichier", () => {
  it("passe par la route /fichier plutôt que par le chemin brut", () => {
    expect(urlDuFichier("C:\\Users\\x\\BookForge\\assets\\a\\couverture-ebook.jpg")).toBe(
      "/fichier?chemin=C%3A%5CUsers%5Cx%5CBookForge%5Cassets%5Ca%5Ccouverture-ebook.jpg",
    );
  });

  it("échappe les antislashs Windows, qu'un src brut casserait", () => {
    const url = urlDuFichier("C:\\Users\\simon\\BookForge\\assets\\couverture.jpg");
    expect(url.includes("\\")).toBe(false);
    expect(url.startsWith("/fichier?chemin=")).toBe(true);
  });

  it("échappe les esperluettes, qui couperaient la requête en deux paramètres", () => {
    const url = urlDuFichier("/data/assets/tom & jerry/fig.png");
    expect(url).toBe("/fichier?chemin=%2Fdata%2Fassets%2Ftom%20%26%20jerry%2Ffig.png");
    expect(new URL(url, "http://x").searchParams.get("chemin")).toBe(
      "/data/assets/tom & jerry/fig.png",
    );
  });

  it("rend une URL que la route sait relire et accepter — les deux bouts se parlent", () => {
    const racine = "/data";
    const chemin = "/data/assets/livre/couverture-ebook.jpg";
    const relu = new URL(urlDuFichier(chemin), "http://x").searchParams.get("chemin");
    expect(relu).toBe(chemin);
    const resolution = resoudreFichierServi(relu, racine);
    expect(resolution.ok).toBe(true);
  });
});
