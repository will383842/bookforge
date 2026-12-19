/**
 * RELECTURE ADVERSARIALE — LE GABARIT DE SECOURS (docs/17 §5, rôle « casseur »).
 *
 * Le gabarit est le filet « jamais de trou dans le livre » : sa seule qualité exigée est
 * de ne JAMAIS échouer. Attaques : injection XML par les libellés, bornes de l'annexe 99
 * F.2 (7 éléments), déterminisme au caractère près, et rasterisation réelle (sharp) pour
 * prouver que le document produit est du XML bien formé — pas juste une chaîne plausible.
 *
 * **Le contrat a changé le 2026-08-17 (D-092, chantier n°1).** Le gabarit ne compose plus
 * ni titre ni sous-titre : la légende du livre les porte déjà, et les répéter dans le dessin
 * volait la place au schéma tout en débordant du cadre. Il n'accepte donc plus qu'une liste
 * de libellés, et les trois lois du chantier sont vérifiées ici plutôt que promises en
 * commentaire.
 */

import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  buildFallbackSvg,
  libellesDeSecours,
  libellesDepuisMermaid,
  propositionsDuMessage,
  replierEnLignes,
  sansNumerotation,
} from "./fallback.js";
import { charteDeTest } from "./__fixtures__/charte.js";

const charte = charteDeTest();

const ENTREE_SAINE = { labels: ["Copier", "Vérifier", "Externaliser"] };

describe("buildFallbackSvg — déterminisme et bornes", () => {
  it("même entrée, même SVG au CARACTÈRE près (golden file du Livre d'Or)", () => {
    expect(buildFallbackSvg(ENTREE_SAINE, charte)).toBe(buildFallbackSvg(ENTREE_SAINE, charte));
  });

  it("sept libellés : accepté (la borne F.2) ; huit : refusé ; zéro : refusé", () => {
    const sept = Array.from({ length: 7 }, (_, i) => `Étape ${i + 1}`);
    expect(() => buildFallbackSvg({ labels: sept }, charte)).not.toThrowError();
    expect(() => buildFallbackSvg({ labels: [...sept, "De trop"] }, charte)).toThrowError();
    expect(() => buildFallbackSvg({ labels: [] }, charte)).toThrowError();
  });

  it("libellé vide : refusé — un gabarit muet est un trou déguisé", () => {
    expect(() => buildFallbackSvg({ labels: ["ok", ""] }, charte)).toThrowError();
  });

  it("un libellé par boîte : 3 libellés → 3 <rect> de boîte + 1 fond, 2 flèches", () => {
    const svg = buildFallbackSvg(ENTREE_SAINE, charte);
    expect(svg.match(/<rect /g)).toHaveLength(4);
    expect(svg.match(/<line /g)).toHaveLength(2);
  });

  /* --------------------------------------------- les trois lois du chantier D-092 */

  it("LOI 1 — aucun titre ni sous-titre : le gabarit ne compose QUE les libellés", () => {
    const svg = buildFallbackSvg({ labels: ["Copier", "Vérifier"] }, charte);
    // Deux boîtes ⇒ exactement deux blocs de texte de libellé, plus les deux pastilles.
    const textes = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
    expect(textes).toEqual(["1", "Copier", "2", "Vérifier"]);
  });

  it("LOI 2 — un long libellé est REPLIÉ, jamais tronqué : tous ses mots survivent", () => {
    const long =
      "Le dossier d'entrées se compose de documents ordonnés, découpés, avec une pièce qui fait foi";
    const svg = buildFallbackSvg({ labels: [long] }, charte);
    for (const mot of long.split(" ")) {
      expect(svg).toContain(mot.replace(/'/g, "&apos;"));
    }
    // Replié ⇒ plusieurs <text> pour ce seul libellé (pas de pastille : un libellé unique).
    expect((svg.match(/<text /g) ?? []).length).toBeGreaterThan(1);
  });

  it("LOI 3 — aucune boîte de renvoi : « voir le texte » n'est pas une information", () => {
    const svg = buildFallbackSvg(ENTREE_SAINE, charte);
    expect(svg.toLowerCase()).not.toContain("ci-contre");
  });

  it("la boîte GRANDIT avec son contenu — sinon replier ne servirait à rien", () => {
    const court = buildFallbackSvg({ labels: ["Court"] }, charte);
    const long = buildFallbackSvg(
      {
        labels: [
          "Un libellé nettement plus long qui occupera forcément plusieurs lignes une fois replié dans la largeur utile",
        ],
      },
      charte,
    );
    const hauteurDe = (svg: string) => Number(/viewBox="0 0 \d+ ([\d.]+)"/.exec(svg)?.[1]);
    expect(hauteurDe(long)).toBeGreaterThan(hauteurDe(court));
  });

  it("la pastille porte le rang, et le rang n'est PAS écrit deux fois", () => {
    const svg = buildFallbackSvg(
      { labels: ["1. Courrier vers l'extérieur", "2. Chiffre"] },
      charte,
    );
    const textes = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
    expect(textes).toEqual(["1", "Courrier vers l&apos;extérieur", "2", "Chiffre"]);
  });

  it("un libellé UNIQUE ne reçoit pas de pastille — numéroter un élément seul n'a pas de sens", () => {
    const svg = buildFallbackSvg({ labels: ["Un seul bloc"] }, charte);
    expect(svg).not.toContain("<circle");
  });
});

describe("buildFallbackSvg — injection XML par le contenu", () => {
  const HOSTILE = {
    labels: [`A > B & B < C`, `</text><rect x="0" y="0" width="800" height="800"/>`],
  };

  it("aucun chevron brut du contenu ne survit — la tentative de fermer <text> est neutralisée", () => {
    const svg = buildFallbackSvg(HOSTILE, charte);
    // Le nombre de <rect réels n'a pas bougé : 2 libellés → 2 boîtes + 1 fond.
    expect(svg.match(/<rect /g)).toHaveLength(3);
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&amp;");
  });

  it("le document hostile reste du XML bien formé : sharp le rasterise sans erreur", async () => {
    const svg = buildFallbackSvg(HOSTILE, charte);
    const png = await sharp(Buffer.from(svg, "utf8")).png().toBuffer();
    const meta = await sharp(png).metadata();
    expect(meta.width).toBe(820);
  });

  it("la hauteur du document suit le nombre de boîtes — 7 libellés ne débordent pas du viewBox", () => {
    const sept = Array.from({ length: 7 }, (_, i) => `Étape ${i + 1}`);
    const svg = buildFallbackSvg({ labels: sept }, charte);
    const hauteur = Number(/viewBox="0 0 820 ([\d.]+)"/.exec(svg)?.[1]);
    // 7 boîtes au plancher (46+28=74), 6 écarts de 46, 2 marges de 28.
    expect(hauteur).toBe(28 * 2 + 7 * 74 + 6 * 46);
  });
});

/* ================================================ le choix des libellés (D-092) */

describe("libellesDepuisMermaid — le secours relit le code refusé", () => {
  it("extrait les libellés des quatre formes de nœud", () => {
    const code = `flowchart TD\n  A["Un"] --> B(Deux)\n  B --> C{Trois}\n  C --> D[[Quatre]]`;
    expect(libellesDepuisMermaid(code)).toEqual(["Un", "Deux", "Trois", "Quatre"]);
  });

  it("aplatit les <br/> — une coupure décidée pour un autre gabarit ne survit pas ici", () => {
    expect(libellesDepuisMermaid(`A["Deux<br/>lignes"]`)).toEqual(["Deux lignes"]);
  });

  it("dédoublonne : un nœud cité plusieurs fois ne produit qu'une boîte", () => {
    const code = `flowchart TD\n A["Contrôler"] --> B["Écart"]\n B --> A["Contrôler"]`;
    expect(libellesDepuisMermaid(code)).toEqual(["Contrôler", "Écart"]);
  });

  it("un code illisible ne rend rien plutôt que du bruit", () => {
    expect(libellesDepuisMermaid("pas du mermaid du tout")).toEqual([]);
  });
});

describe("libellesDeSecours — l'ordre de préférence", () => {
  it("préfère TOUJOURS les libellés du dernier rendu au message", () => {
    const code = `flowchart TD\n A["Trier"] --> B["Écrire"]`;
    expect(libellesDeSecours(code, "Un message qui ne devrait pas servir")).toEqual([
      "Trier",
      "Écrire",
    ]);
  });

  it("sans code exploitable, découpe le message en PROPOSITIONS, jamais au compte de signes", () => {
    const message = "Trois copies. Deux supports. Une hors site.";
    expect(libellesDeSecours(null, message)).toEqual([
      "Trois copies",
      "Deux supports",
      "Une hors site",
    ]);
  });

  it("borne à sept, la limite de l'annexe 99 F.2", () => {
    const code = Array.from({ length: 12 }, (_, i) => `N${i}["Étape ${i}"]`).join("\n");
    expect(libellesDeSecours(code, "peu importe")).toHaveLength(7);
  });

  it("un message sans ponctuation reste UNE boîte plutôt que zéro", () => {
    expect(libellesDeSecours(null, "Un message d'un seul tenant")).toEqual([
      "Un message d'un seul tenant",
    ]);
  });
});

describe("replierEnLignes et sansNumerotation", () => {
  it("ne coupe jamais un mot en deux, même trop long pour la ligne", () => {
    const lignes = replierEnLignes("anticonstitutionnellement", 40, 21);
    expect(lignes).toEqual(["anticonstitutionnellement"]);
  });

  it("répartit les mots sur plusieurs lignes selon la largeur utile", () => {
    const lignes = replierEnLignes("un deux trois quatre cinq six sept huit", 120, 21);
    expect(lignes.length).toBeGreaterThan(1);
    expect(lignes.join(" ")).toBe("un deux trois quatre cinq six sept huit");
  });

  it("retire « 1. », « 2) » et « 3 · » en tête, et rien d'autre", () => {
    expect(sansNumerotation("1. Courrier")).toBe("Courrier");
    expect(sansNumerotation("2) Chiffre")).toBe("Chiffre");
    expect(sansNumerotation("3 · Écart")).toBe("Écart");
    expect(sansNumerotation("2026. une année")).toBe("une année");
    expect(sansNumerotation("Sans numéro")).toBe("Sans numéro");
  });

  it("un libellé RÉDUIT à son numéro garde son texte d'origine plutôt que de disparaître", () => {
    expect(sansNumerotation("4.")).toBe("4.");
  });
});

describe("propositionsDuMessage", () => {
  it("coupe sur la ponctuation forte et sur le tiret cadratin", () => {
    expect(propositionsDuMessage("Un fait ; une conséquence — une décision")).toEqual([
      "Un fait",
      "une conséquence",
      "une décision",
    ]);
  });
});
