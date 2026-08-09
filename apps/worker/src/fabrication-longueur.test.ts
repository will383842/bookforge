/**
 * LE CONTRÔLE DE LONGUEUR FINALE (docs/06 §3).
 *
 * Le défaut qu'il ferme : RIEN ne comparait la longueur du manuscrit fini à `targetWords`.
 * Le livre pilote est sorti à 5 278 mots pour 8 000 visés — 34 % sous l'objectif — et il est
 * parti vers le kit KDP sans un mot nulle part. docs/06 §3 l'exige pourtant noir sur blanc :
 * « le compteur de mots réel est suivi par chapitre et le Juge Structure BLOQUE si l'écart
 * au contrat dépasse ±15 % du total ».
 *
 * Trois choses se prouvent ici, et la troisième est celle qui compte :
 *
 * 1. la mesure elle-même (bornes exactes, tags qui ne sont pas des mots) ;
 * 2. le fait qu'elle porte sur les pièces ASSEMBLÉES — le livre livré — et pas sur une
 *    intention ;
 * 3. le fait qu'elle BLOQUE en mode réel et pas en mode simulé. Ce point-là ne se prouve pas
 *    en appelant la fonction pure : il dépend de `config.llm.mode`, lu à l'exécution. On lui
 *    donne donc une vraie racine de données TEMPORAIRE (`mkdtempSync`, jamais `~/BookForge`)
 *    avec son `config.json`, comme `banc-cablage.test.ts` le fait pour les secrets.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetRuntimeCache } from "@bookforge/shared";
import type { LlmMode } from "@bookforge/shared";
import {
  TOLERANCE_LONGUEUR,
  checkLongueur,
  compterLesMots,
  controleDeLongueur,
} from "./fabrication";
import type { RunContext } from "./context";

/* ============================================================ la mesure des mots */

describe("compterLesMots — ce qui est un mot du livre, et ce qui n'en est pas", () => {
  it("ne compte pas les balises pivot : elles ne se lisent pas", () => {
    // Un texte gonflé de `{{fig:…}}` passerait la borne grâce à des balises. Ce qu'on mesure
    // doit être ce que le lecteur reçoit.
    expect(compterLesMots("un deux trois")).toBe(3);
    expect(compterLesMots("un {{fig:schema-flux}} deux")).toBe(2);
    expect(compterLesMots("un {{lexique:sauvegarde}} {{fig:a}} deux trois")).toBe(3);
  });

  it("ne compte ni la ponctuation seule, ni les blancs multiples", () => {
    expect(compterLesMots("  un   deux  \n\n trois  ")).toBe(3);
    expect(compterLesMots("un — deux")).toBe(2);
    expect(compterLesMots("")).toBe(0);
  });
});

/* ================================================= la borne, aux deux extrémités */

describe("controleDeLongueur — la borne de docs/06 §3, aux deux bouts", () => {
  const base = { locale: "fr", simule: false };

  it("le cas du livre pilote : 5 278 mots pour 8 000 visés BLOQUE en mode réel", () => {
    const verdict = controleDeLongueur({ ...base, cible: 8_000, mots: 5_278 });
    expect(verdict.ok).toBe(false);
    expect(verdict.blocking).toBe(true);
    // Le détail porte les DEUX nombres et l'écart : un rouge qui ne dit pas de combien
    // n'aide personne à décider quoi reprendre.
    expect(verdict.detail).toContain("5278");
    expect(verdict.detail).toContain("8000");
    expect(verdict.detail).toContain("-34.0 %");
  });

  it("un livre TROP LONG est refusé comme un livre trop court (±15 %, pas −15 %)", () => {
    // La borne est symétrique dans le document. Ne contrôler que le manque laisserait passer
    // un livre de 40 000 mots vendu pour 25 000 — un pavé que le Juge Structure refuserait.
    const verdict = controleDeLongueur({ ...base, cible: 8_000, mots: 12_000 });
    expect(verdict.ok).toBe(false);
    expect(verdict.blocking).toBe(true);
    expect(verdict.detail).toContain("+50.0 %");
  });

  it("la borne EXACTE passe, le mot d'après ne passe plus", () => {
    // Le test qui attrape un `<` mis pour un `<=` : à ±15 % pile, le livre est conforme.
    const cible = 10_000;
    const basse = Math.round(cible * (1 - TOLERANCE_LONGUEUR));
    const haute = Math.round(cible * (1 + TOLERANCE_LONGUEUR));
    expect(controleDeLongueur({ ...base, cible, mots: basse }).ok).toBe(true);
    expect(controleDeLongueur({ ...base, cible, mots: haute }).ok).toBe(true);
    expect(controleDeLongueur({ ...base, cible, mots: basse - 1 }).ok).toBe(false);
    expect(controleDeLongueur({ ...base, cible, mots: haute + 1 }).ok).toBe(false);
  });

  it("en mode SIMULÉ, le même écart est mesuré, dit, et NON bloquant", () => {
    // Les fixtures ont une longueur fixe : la mesure dit la taille des fixtures, pas celle
    // de la rédaction. Bloquer là-dessus arrêterait toute démonstration — y compris le Livre
    // d'Or — sur un constat qui n'a aucun sens dans ce mode.
    const verdict = controleDeLongueur({ ...base, simule: true, cible: 8_000, mots: 5_278 });
    expect(verdict.ok).toBe(false);
    expect(verdict.blocking).toBe(false);
    // Et il DIT pourquoi il ne bloque pas : un non-bloquant sans raison écrite est un
    // contrôle qu'on finit par croire vert.
    expect(verdict.detail).toMatch(/mode simulé/i);
    expect(verdict.detail).toMatch(/en mode réel/i);
  });

  it("une langue traduite n'est pas jugée sur le contrat FRANÇAIS", () => {
    // Un texte anglais fait mécaniquement 10 à 15 % de moins pour le même contenu : lui
    // appliquer la borne produirait un rouge structurel à chaque traduction.
    const verdict = controleDeLongueur({ cible: 8_000, mots: 6_000, locale: "en", simule: false });
    expect(verdict.ok).toBe(true);
    expect(verdict.blocking).toBe(false);
    expect(verdict.detail).toMatch(/sans objet/i);
    // La mesure est quand même archivée : elle sert à qui regarde.
    expect(verdict.detail).toContain("6000");
  });

  it("un contrat de longueur absent ne devient pas un vert par division par zéro", () => {
    const verdict = controleDeLongueur({ ...base, cible: 0, mots: 5_278 });
    expect(verdict.ok).toBe(true);
    expect(verdict.detail).toMatch(/rien à comparer/i);
  });
});

/* ====================================== le mode réel décide, et il est lu vraiment */

describe("checkLongueur — c'est `config.llm.mode` qui décide si le livre part ou non", () => {
  let racine: string;
  const avant = process.env["BOOKFORGE_HOME"];

  const poserLeMode = (mode: LlmMode): void => {
    writeFileSync(
      join(racine, "config.json"),
      JSON.stringify({ llm: { mode, concurrency: 1 } }),
      "utf8",
    );
    resetRuntimeCache();
  };

  /** Le strict nécessaire de `RunContext` : ce contrôle ne lit que la cible et la locale. */
  const ctx = (targetWords: number): RunContext =>
    ({
      step: { key: "FABRICATION:fr:ebook", locale: "fr" },
      options: { targetWords },
    }) as unknown as RunContext;

  /** Le livre LIVRÉ : les pièces telles qu'elles sont remises au générateur. */
  const pieces = (mots: number): { content: string }[] => [
    { content: Array.from({ length: mots }, (_, i) => `mot${i}`).join(" ") },
  ];

  beforeEach(() => {
    racine = mkdtempSync(join(tmpdir(), "bookforge-longueur-"));
    mkdirSync(join(racine, "books"), { recursive: true });
    process.env["BOOKFORGE_HOME"] = racine;
    resetRuntimeCache();
  });

  afterEach(() => {
    if (avant === undefined) delete process.env["BOOKFORGE_HOME"];
    else process.env["BOOKFORGE_HOME"] = avant;
    resetRuntimeCache();
    rmSync(racine, { recursive: true, force: true });
  });

  it("mode `claude-max` : un livre à 34 % sous l'objectif ARRÊTE la fabrication", () => {
    poserLeMode("claude-max");
    const verdict = checkLongueur(ctx(8_000), pieces(5_278));
    expect(verdict.ok).toBe(false);
    // `blocking: true` est ce qui fait lever `runEbookFabrication` : le livre ne part pas au
    // kit KDP. C'est le passage exact que le pilote a franchi en silence.
    expect(verdict.blocking).toBe(true);
  });

  it("mode `mock` : le même livre passe, mesuré et signalé", () => {
    poserLeMode("mock");
    const verdict = checkLongueur(ctx(8_000), pieces(5_278));
    expect(verdict.ok).toBe(false);
    expect(verdict.blocking).toBe(false);
  });

  it("un livre conforme est vert dans les deux modes", () => {
    for (const mode of ["mock", "claude-max"] as const) {
      poserLeMode(mode);
      const verdict = checkLongueur(ctx(8_000), pieces(7_800));
      expect(verdict.ok, mode).toBe(true);
      expect(verdict.blocking, mode).toBe(false);
    }
  });
});

/* ============================================================== le CÂBLAGE */

/**
 * LE TEST QUE LA FONCTION PURE NE PEUT PAS REMPLACER.
 *
 * Un contrôle juste et appelé par personne, ce dépôt en a promené plusieurs (D-034,
 * `rearmerLesPausesQuota`). Et la leçon du jour est plus précise encore : vérifier une
 * présence dans le format SOURCE ne prouve rien sur le format LIVRÉ. Ce test vérifie donc
 * que le contrôle est poussé dans les listes de contrôles des DEUX fabrications — celle de
 * l'EPUB et celle du PDF d'impression —, chacune sur les pièces réellement remises à son
 * générateur, et pas sur les `Chapter` de la base.
 */
describe("le contrôle est BRANCHÉ dans les deux fabrications", () => {
  const SOURCE = readFileSync(fileURLToPath(new URL("./fabrication.ts", import.meta.url)), "utf8");
  /** Le source sans ses commentaires : un nom cité dans une explication n'est pas un appel. */
  const CODE = SOURCE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  it("l'EPUB le mesure sur `piecesAssemblees` — le livre remis au générateur", () => {
    expect(CODE).toContain("checkLongueur(ctx, piecesAssemblees)");
    // Et il entre dans `checks`, la liste qui part dans `Export.checksLog` et remonte au
    // point de contrôle humain.
    expect(CODE).toMatch(/checks\.push\(longueur\)/);
  });

  it("le PDF d'impression le mesure sur les pièces de `entreesPrint`", () => {
    expect(CODE).toMatch(
      /controles\.push\(checkLongueur\(ctx, entreesPrint\(ctx, glossaire\)\.pieces\)\)/,
    );
  });

  it("un rouge non bloquant est DIT au journal, pas seulement archivé", () => {
    // « Un avertissement que personne ne lit ne vaut rien » : la colonne `Json` ne se lit que
    // si on va la chercher, le journal se lit tout seul.
    expect(CODE).toMatch(/log\.warn\([^)]*longueur/s);
  });
});
