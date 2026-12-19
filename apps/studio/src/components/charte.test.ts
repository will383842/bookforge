/**
 * La charte : aucune teinte entre 170° et 260° (pas de bleu) dans `globals.css` et dans
 * `components/`, aucun texte sous 14 px, contrastes des couples de la charte, et les
 * petites fonctions pures des composants communs.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ANCIENS_ECRANS, ONGLETS_CONSOLE, SECTIONS } from "../lib/navigation";
import { formaterDollars, libelleEtatGeneral, teinteCouverture, type EtatGeneral } from "./etats";

const RACINE = join(import.meta.dirname, "..");

function fichiers(dossier: string): string[] {
  const sortie: string[] = [];
  for (const entree of readdirSync(dossier, { withFileTypes: true })) {
    const chemin = join(dossier, entree.name);
    if (entree.isDirectory()) sortie.push(...fichiers(chemin));
    else if (/\.(tsx?|css)$/.test(entree.name) && !/\.test\.ts$/.test(entree.name)) {
      sortie.push(chemin);
    }
  }
  return sortie;
}

const SOURCES = [
  join(RACINE, "app", "globals.css"),
  ...fichiers(join(RACINE, "components")),
  ...fichiers(join(RACINE, "app")),
];

function teinteHex(hex: string): number | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
  if (m === null) return null;
  let v = m[1]!;
  if (v.length === 3) v = [...v].map((c) => c + c).join("");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d < 0.04) return null; // gris : pas de teinte
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

function luminance(hex: string): number {
  const v = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(v.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

describe("aucune teinte interdite (170° à 260°)", () => {
  it("lit au moins globals.css et les composants", () => {
    expect(SOURCES.length).toBeGreaterThan(5);
  });

  it("aucune couleur hexadécimale bleue", () => {
    for (const fichier of SOURCES) {
      const texte = readFileSync(fichier, "utf8");
      for (const m of texte.matchAll(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g)) {
        const h = teinteHex(m[0]);
        if (h === null) continue;
        expect(h < 170 || h > 260, `${m[0]} (${Math.round(h)}°) dans ${fichier}`).toBe(true);
      }
    }
  });

  it("aucun oklch/hsl littéral dans la plage, aucune classe de la palette bleue", () => {
    for (const fichier of SOURCES) {
      const texte = readFileSync(fichier, "utf8");
      for (const m of texte.matchAll(
        /(?:oklch|oklab|lch)\(\s*[\d.]+%?\s+[\d.]+\s+(\d+(?:\.\d+)?)/g,
      )) {
        const h = Number(m[1]);
        expect(h < 170 || h > 260, `teinte ${h}° dans ${fichier}`).toBe(true);
      }
      for (const m of texte.matchAll(/hsla?\(\s*(\d+(?:\.\d+)?)/g)) {
        const h = Number(m[1]);
        expect(h < 170 || h > 260, `teinte ${h}° dans ${fichier}`).toBe(true);
      }
      expect(texte, fichier).not.toMatch(/\b(?:cyan|sky|blue|teal)-\d{2,3}\b/);
    }
  });

  it("la vignette de couverture ne produit jamais une teinte interdite", () => {
    for (let degre = -720; degre < 1100; degre++) {
      const h = teinteCouverture(degre) % 360;
      expect(h < 170 || h > 260, `entrée ${degre} → ${h}°`).toBe(true);
    }
  });
});

describe("les jetons de la charte", () => {
  const css = readFileSync(join(RACINE, "app", "globals.css"), "utf8");
  it("pose les couleurs de la charte", () => {
    for (const hex of [
      "#faf8f3",
      "#f0e9da",
      "#2a2520",
      "#b23f16",
      "#8c3010",
      "#eb8560",
      "#1a1815",
      "#e5a419",
      "#1c5b38",
      "#d9ecdf",
      "#8c1d5e",
      "#f6dcea",
    ]) {
      expect(css.toLowerCase()).toContain(hex);
    }
  });

  it("garde les noms de jetons de l'ancien Studio", () => {
    for (const nom of [
      "fond",
      "fond-carte",
      "fond-doux",
      "bord",
      "encre",
      "encre-douce",
      "accent",
      "accent-doux",
      "accent-encre",
      "succes",
      "succes-doux",
      "alerte",
      "alerte-doux",
      "danger",
      "danger-doux",
    ]) {
      expect(css).toContain(`--color-${nom}:`);
    }
  });

  it("tient 4,5:1 sur les couples texte/fond de la charte", () => {
    const couples: [string, string][] = [
      ["#1a1815", "#faf8f3"],
      ["#524b41", "#faf8f3"],
      ["#524b41", "#f0e9da"],
      ["#ffffff", "#b23f16"],
      ["#ffffff", "#8c3010"],
      ["#8c3010", "#f5e3d8"],
      ["#1c5b38", "#d9ecdf"],
      ["#8c1d5e", "#f6dcea"],
      ["#6b4700", "#fbeccb"],
      ["#1a1815", "#e5a419"],
      ["#f7f3ea", "#2a2520"],
      ["#b5aa9c", "#2a2520"],
      ["#8c3010", "#f7f3ea"],
    ];
    for (const [t, f] of couples) {
      expect(contraste(t, f), `${t} sur ${f}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("n'autorise aucun texte sous 14 px dans les composants", () => {
    expect(css).toMatch(/--text-xs:\s*0\.875rem/);
    for (const fichier of SOURCES) {
      const texte = readFileSync(fichier, "utf8");
      for (const m of texte.matchAll(/text-\[(\d+(?:\.\d+)?)(px|rem)\]/g)) {
        const px = Number(m[1]) * (m[2] === "rem" ? 16 : 1);
        expect(px, `${m[0]} dans ${fichier}`).toBeGreaterThanOrEqual(14);
      }
    }
  });
});

describe("petites fonctions des composants communs", () => {
  it("formate les centimes entiers en dollars", () => {
    expect(formaterDollars(6000)).toBe("60 $");
    expect(formaterDollars(1250)).toBe("12,50 $");
    expect(formaterDollars(5)).toBe("0,05 $");
    expect(formaterDollars(0)).toBe("0 $");
  });

  it("refuse un montant qui n'est pas un entier positif", () => {
    expect(formaterDollars(12.5)).toBe("—");
    expect(formaterDollars(-1)).toBe("—");
    expect(formaterDollars(Number.NaN)).toBe("—");
  });

  it("donne un libellé français à chaque état général", () => {
    const etats: EtatGeneral[] = [
      "brouillon",
      "en_cours",
      "a_toi_de_jouer",
      "arrete",
      "credits_epuises",
      "plafond_atteint",
      "en_panne",
      "termine",
      "ancien",
    ];
    const libelles = etats.map(libelleEtatGeneral);
    expect(new Set(libelles).size).toBe(etats.length);
    expect(libelleEtatGeneral("a_toi_de_jouer")).toBe("À toi de jouer");
  });
});

describe("la coque : défauts corrigés après relecture", () => {
  const css = readFileSync(join(RACINE, "app", "globals.css"), "utf8");
  const lire = (...chemin: string[]): string => readFileSync(join(RACINE, ...chemin), "utf8");

  it("scanne aussi app/ (écrans)", () => {
    expect(SOURCES.some((f) => f.includes(`${join(RACINE, "app")}/livre`))).toBe(true);
  });

  it("colore les radios et curseurs natifs avec l'accent, jamais le bleu système", () => {
    expect(css).toMatch(/html\s*\{[^}]*accent-color:\s*var\(--color-accent\)/s);
  });

  it("le texte courant et les titres sortent droits : Fraunces italique est réservée à l'accent", () => {
    const edition = /--font-edition:([^;]*);/.exec(css)?.[1] ?? "";
    expect(edition).not.toContain("police-accent");
    expect(edition).not.toMatch(/fraunces/i);
    expect(css).toMatch(/\.accent-italique\s*\{[^}]*font-family:\s*var\(--font-accent\)/s);
    expect(css).toMatch(/--font-accent:[^;]*police-accent/);
  });

  it("le bandeau mobile porte data-menu : son focus est visible sur fond mocha", () => {
    const menu = lire("components", "coque-menu.tsx");
    const entete = /<header\b[^>]*>/s.exec(menu)?.[0] ?? "";
    expect(entete).toContain("data-menu");
  });

  it("n'empêche plus le défilement horizontal par un masquage", () => {
    expect(css).not.toMatch(/overflow-x:\s*(?:clip|hidden)/);
    expect(css).toMatch(/pre\s*,?[^{]*\{[^}]*overflow-x:\s*auto/s);
    expect(css).toMatch(/table[^{]*\{[^}]*overflow-x:\s*auto/s);
  });

  it("le filet d'erreur ne parle pas de base de données pour tout échec", () => {
    const frontiere = lire("components", "frontiere-erreur.tsx");
    expect(frontiere).not.toMatch(/base de données/i);
  });

  it("error.tsx et global-error.tsx existent, en français, avec Réessayer", () => {
    for (const nom of ["error.tsx", "global-error.tsx"]) {
      const chemin = join(RACINE, "app", nom);
      expect(existsSync(chemin), nom).toBe(true);
      const texte = readFileSync(chemin, "utf8");
      expect(texte).toContain('"use client"');
      expect(texte).not.toMatch(/base de données/i);
      expect(texte).toMatch(/reset|reessayer|Réessayer/);
    }
  });

  it("chaque lien du menu et des onglets mène à une page qui existe", () => {
    const existe = (href: string): boolean => {
      const segments = href.split("/").filter(Boolean);
      const dossier = join(RACINE, "app", ...segments);
      return existsSync(join(dossier, "page.tsx"));
    };
    const liens = [
      ...SECTIONS.filter((s) => s.disponible).map((s) => s.href),
      ...ANCIENS_ECRANS.map((e) => e.href),
    ];
    for (const href of liens) expect(href).toMatch(/^\/[a-z-]*$/);
    for (const href of liens) expect(existe(href), href).toBe(true);
    for (const onglet of ONGLETS_CONSOLE.filter((o) => o.disponible)) {
      const page = join(RACINE, "app", "livre", "[id]", onglet.segment, "page.tsx");
      expect(existsSync(page), onglet.segment).toBe(true);
    }
  });

  it("les ancres internes de la coque ont leur cible", () => {
    const layout = lire("app", "layout.tsx");
    expect(layout).toContain('href="#contenu"');
    expect(layout).toContain('id="contenu"');
    const systeme = lire("components", "barre-systeme.tsx");
    expect(systeme).toContain("href={`#${ANCRE_ALERTES}`}");
    expect(systeme).toContain("id={ANCRE_ALERTES}");
  });
});
