/**
 * `bookforge essai` — tout en MODE SIMULÉ : aucun test ne touche au quota ni au réseau.
 */

import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMockGateway, type LlmGateway } from "@bookforge/llm";
import { runEssai } from "./essai";
import { echapper } from "../lib/essai/page";

const EXEMPLE = fileURLToPath(new URL("../../essai/exemple", import.meta.url));

let tmp: string;
let dossier: string;
const lignes: string[] = [];
const write = (l: string): void => void lignes.push(l);

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "essai-"));
  dossier = join(tmp, "exemple");
  cpSync(EXEMPLE, dossier, { recursive: true });
  lignes.length = 0;
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const lire = (chemin: string): string => readFileSync(chemin, "utf8");

describe("essai complet, simulé", () => {
  it("produit la page, les trois textes, et ne touche pas aux originaux", async () => {
    const avant = ["introduction.md", "chapitre-1.md", "milieu.md", "description.json"].map((f) =>
      lire(join(dossier, f)),
    );
    const r = await runEssai({ dossier, reel: false, write });
    expect(r.code).toBe(0);
    expect(r.sortie).toBeDefined();
    const page = lire(join(r.sortie ?? "", "essai.html"));
    expect(page).toContain("Mode SIMULÉ");
    expect(page).toContain("De quoi ça parle ?");
    expect(page).toContain("Qu&#39;as-tu appris ?");
    expect(page).toContain("Que ferais-tu demain ?");
    expect(page).toContain("chapitre du milieu, seul");
    expect(page).toContain("Juge Enfant");
    expect(existsSync(join(r.sortie ?? "", "milieu.apres.md"))).toBe(true);
    const apres = ["introduction.md", "chapitre-1.md", "milieu.md", "description.json"].map((f) =>
      lire(join(dossier, f)),
    );
    expect(apres).toEqual(avant);
    // La sortie est dans un NOUVEAU dossier, pas par-dessus les originaux.
    expect(readdirSync(dossier).sort()).toEqual(
      ["chapitre-1.md", "description.json", "introduction.md", "milieu.md", "sorties"].sort(),
    );
    expect(r.controles.every((c) => c.etat === "reussi")).toBe(true);
  });

  it("deux essais de suite donnent deux dossiers distincts", async () => {
    const now = (): Date => new Date("2026-12-19T21:48:00Z");
    const a = await runEssai({ dossier, reel: false, write, now });
    const b = await runEssai({ dossier, reel: false, write, now });
    expect(a.sortie).not.toBe(b.sortie);
    expect(a.sortie).toContain("essai-2026-12-19-214800");
  });
});

describe("garde-fous de dépense", () => {
  it("--reel sans plafond est refusé, sans rien lancer", async () => {
    const r = await runEssai({ dossier, reel: true, write });
    expect(r.code).toBe(1);
    expect(r.sortie).toBeUndefined();
    expect(lignes.join("\n")).toContain("--reel ET un plafond");
    expect(existsSync(join(dossier, "sorties"))).toBe(false);
  });

  it("--reel avec un plafond nul ou négatif est refusé", async () => {
    for (const plafond of [0, -1, Number.NaN]) {
      const r = await runEssai({ dossier, reel: true, plafond, write });
      expect(r.code).toBe(1);
      expect(r.sortie).toBeUndefined();
    }
  });

  it("plafond atteint au deuxième passage : le premier texte est gardé, le reste « non fait »", async () => {
    // Plafond choisi entre le coût estimé d'une réécriture (~0,018 $) et celui de deux.
    const r = await runEssai({ dossier, reel: false, plafond: 0.03, write });
    expect(r.arrete).toBe(true);
    expect(r.code).toBe(1);
    const sortie = r.sortie ?? "";
    expect(existsSync(join(sortie, "introduction.apres.md"))).toBe(true);
    expect(existsSync(join(sortie, "chapitre1.apres.md"))).toBe(false);
    const page = lire(join(sortie, "essai.html"));
    expect(page).toContain("plafond");
    expect(page).toContain("non fait");
    // Un contrôle non exécuté n'est jamais « réussi ».
    const titre = r.controles.find((c) => c.nom.startsWith("Titre inchangé — Chapitre 1"));
    expect(titre?.etat).toBe("non fait");
    expect(r.depense).toBeLessThanOrEqual(0.03);
  });
});

describe("contrôles mécaniques", () => {
  /** Passerelle qui recopie l'original et y ajoute une phrase. */
  function passerelleQui(ajout: (texte: string) => string): LlmGateway {
    const mock = createMockGateway({
      loadFromDisk: false,
      fixtures: {
        "W3-simplificateur-radical": (r: { compiled: string }) => {
          const i = r.compiled.indexOf("Texte actuel du chapitre :\n");
          const texte = r.compiled
            .slice(i + "Texte actuel du chapitre :\n".length)
            .split("\n\nCe texte compte ")[0] as string;
          return {
            content: ajout(texte),
            wordCountBefore: 1,
            wordCountAfter: 1,
            tagsBefore: { fig: 0, encadre: 0, aretenir: 0, lexique: 0, action: 0 },
            tagsAfter: { fig: 0, encadre: 0, aretenir: 0, lexique: 0, action: 0 },
            averageSentenceWordsAfter: 10,
          };
        },
      },
    });
    return mock;
  }

  it("un nom d'inspiration dans le texte produit est signalé en échec", async () => {
    // Les juges ne sont pas simulés ici : on ne regarde que les contrôles mécaniques.
    const gateway = passerelleQui(
      (t) => `${t}\nComme l'écrit hector valmont-pierrat, c'est simple.`,
    );
    const r = await runEssai({ dossier, reel: false, gateway, write });
    const echecs = r.controles.filter((c) => c.etat === "echec");
    expect(echecs.length).toBeGreaterThan(0);
    expect(echecs[0]?.nom).toContain("inspiration");
    expect(r.code).toBe(1);
  });

  it("un titre modifié est signalé en échec", async () => {
    const gateway = passerelleQui((t) => t.replace("# Introduction", "# Préface"));
    const r = await runEssai({ dossier, reel: false, gateway, write });
    const echec = r.controles.find((c) => c.etat === "echec");
    expect(echec?.nom).toContain("Titre inchangé — Introduction");
    expect(echec?.detail).toContain("Préface");
  });
});

describe("page HTML", () => {
  it("neutralise une balise présente dans un texte", async () => {
    writeFileSync(
      join(dossier, "milieu.md"),
      "# Chapitre 6. Test\n\nUn texte avec <script>alert('x')</script> et <img src=x onerror=1> dedans.\n",
    );
    const r = await runEssai({ dossier, reel: false, write });
    const page = lire(join(r.sortie ?? "", "essai.html"));
    expect(page).not.toContain("<script>alert");
    expect(page).not.toContain("<img src=x");
    expect(page).toContain("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;");
  });

  it("échapper traite les cinq caractères dangereux", () => {
    expect(echapper(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;");
  });
});

describe("description", () => {
  it("un dossier sans description est refusé clairement", async () => {
    const r = await runEssai({ dossier: join(tmp, "vide"), reel: false, write });
    expect(r.code).toBe(1);
    expect(lignes.join("\n")).toContain("introuvable");
  });
});
