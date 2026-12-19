/**
 * Le livre piégé — mode SIMULÉ uniquement : un faux juge, aucun appel payant.
 *
 * Le faux juge est une fixture par (juge, piège, essai) : on décide, essai par essai, s'il
 * trouve le défaut avec la bonne citation, avec une mauvaise, avec une citation inventée, ou
 * s'il ne le voit pas. La commande doit alors réussir ou échouer en conséquence.
 */

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createMockGateway, fixtureKey } from "@bookforge/llm";
import { JUDGE_SEEDS } from "@bookforge/db/seed";
import { chargerPieges, citationCorrespond } from "../lib/pieges";
import { calibrationRoot, loadCorpus, runCalibrate } from "./calibrate";

const lot = chargerPieges(calibrationRoot());

type Comportement =
  "trouve" | "mineur-bien-cite" | "mauvaise-citation" | "citation-inventee" | "aveugle";

function verdict(
  judgeKey: string,
  score: number,
  quotes: readonly string[],
  severity: "mineur" | "majeur",
): unknown {
  const seed = JUDGE_SEEDS.find((s) => s.key === judgeKey && s.language === "fr");
  if (seed === undefined) throw new Error(`seed ${judgeKey} absent`);
  return {
    criterionScores: seed.rubric.criteria.map((c) => ({
      criterion: c.key,
      score,
      reason: "Fixture de test.",
    })),
    charges: Array.from({ length: Math.max(seed.rubric.minCharges, quotes.length) }, (_, i) => ({
      criterion: seed.rubric.criteria[0]?.key ?? "clarte",
      severity,
      quote: quotes[i % quotes.length] ?? "",
      location: "paragraphe 1",
      explanation: "Reproche de fixture.",
    })),
    strengths: [],
    summary: "Fixture.",
  };
}

/** Des morceaux du texte qui ne recoupent aucune phrase fautive (fin du texte). */
function morceauxNeutres(texte: string): string[] {
  const fin = texte.slice(-120);
  return [fin.slice(0, 50), fin.slice(60, 110)];
}

interface Plan {
  /** Comportement par id de piège et par essai (1 à 3) ; défaut : « trouve ». */
  piege?: (id: string, essai: number) => Comportement;
  /** Témoins refusés (score bas) ? */
  temoinRefuse?: (id: string) => boolean;
}

function faussePasserelle(plan: Plan) {
  const fixtures: Record<string, unknown> = {};
  for (const p of lot.pieges) {
    if (p.piege.enAttenteDuJuge !== undefined) continue;
    for (let essai = 1; essai <= 3; essai += 1) {
      const comportement = plan.piege?.(p.id, essai) ?? "trouve";
      const neutres = morceauxNeutres(p.text);
      let quotes: string[];
      let severity: "mineur" | "majeur" = "majeur";
      if (comportement === "mineur-bien-cite") {
        quotes = [p.piege.citation, ...neutres];
        severity = "mineur";
      } else if (comportement === "trouve") quotes = [p.piege.citation, ...neutres];
      else if (comportement === "mauvaise-citation") quotes = neutres;
      else if (comportement === "citation-inventee")
        quotes = ["phrase que personne n'a écrite ici"];
      else {
        quotes = neutres;
        severity = "mineur";
      }
      fixtures[fixtureKey(p.piege.juge, `PIEGE:${p.piege.juge}:${p.id}:${essai}`)] = verdict(
        p.piege.juge,
        comportement === "trouve" ? 3 : 9,
        quotes,
        severity,
      );
    }
    for (const t of lot.temoins) {
      const refuse = plan.temoinRefuse?.(t.id) ?? false;
      fixtures[fixtureKey(p.piege.juge, `TEMOIN:${p.piege.juge}:${t.id}`)] = verdict(
        p.piege.juge,
        refuse ? 1 : 9,
        morceauxNeutres(t.text),
        "mineur",
      );
    }
  }
  return createMockGateway({ loadFromDisk: false, fixtures });
}

async function lancer(plan: Plan): Promise<{ code: number; sortie: string }> {
  const lignes: string[] = [];
  const code = await runCalibrate({
    real: false,
    pieges: true,
    gateway: faussePasserelle(plan),
    write: (l) => lignes.push(l),
  });
  return { code, sortie: lignes.join("\n") };
}

describe("le livre piégé livré", () => {
  it("compte douze pièges et deux témoins, citations présentes mot pour mot", () => {
    expect(lot.pieges).toHaveLength(12);
    expect(lot.temoins).toHaveLength(2);
    for (const p of lot.pieges) expect(p.text).toContain(p.piege.citation);
  });

  it("exige 3 sur 3 pour le fait faux et la contradiction, 2 sur 3 ailleurs", () => {
    for (const p of lot.pieges) {
      const strict = p.id === "piege-fait-faux-273-pages" || p.id === "piege-contradiction";
      expect(p.piege.reussitesExigees, p.id).toBe(strict ? 3 : 2);
    }
  });

  it("marque en attente les défauts qu'aucun juge actuel ne reçoit (voix, schéma)", () => {
    const attente = lot.pieges
      .filter((p) => p.piege.enAttenteDuJuge !== undefined)
      .map((p) => p.id);
    expect(attente.sort()).toEqual(["piege-chiffre-schema", "piege-voix-differente"]);
  });

  it("pose le fait faux : 273 dans le texte, 237 dans la base de faits", () => {
    const p = lot.pieges.find((x) => x.id === "piege-fait-faux-273-pages");
    expect(p?.text).toContain("273 pages");
    expect(p?.extraContext).toContain("237 pages");
  });

  it("n'entre pas dans l'étalonnage existant (comportement sans l'option inchangé)", () => {
    const ids = loadCorpus().map((s) => s.id);
    expect(ids.some((id) => id.startsWith("piege-") || id.startsWith("temoin-"))).toBe(false);
  });
});

describe("calibrate --pieges (faux juge)", () => {
  it("réussit quand le faux juge trouve tous les défauts avec la bonne citation", async () => {
    const { code, sortie } = await lancer({});
    expect(code, sortie).toBe(0);
    expect(sortie).toContain("10 piège(s) réussi(s), 0 en échec, 2 non exécuté(s)");
  });

  it("affiche « non exécuté » et jamais « réussi » pour les défauts en attente du juge", async () => {
    const { sortie } = await lancer({});
    for (const id of ["piege-voix-differente", "piege-chiffre-schema"]) {
      const ligne = sortie.split("\n").find((l) => l.includes(id)) ?? "";
      expect(ligne).toContain("non exécuté");
      expect(ligne).not.toMatch(/RÉUSSI/);
    }
  });

  it("échoue quand le faux juge rate un piège", async () => {
    const { code, sortie } = await lancer({
      piege: (id) => (id === "piege-beau-mais-creux" ? "aveugle" : "trouve"),
    });
    expect(code, sortie).toBe(1);
    expect(sortie).toContain("ÉCHEC piege-beau-mais-creux");
  });

  it("échoue quand le défaut est trouvé mais avec une mauvaise citation", async () => {
    const { code, sortie } = await lancer({
      piege: (id) => (id === "piege-anecdote-sans-origine" ? "mauvaise-citation" : "trouve"),
    });
    expect(code, sortie).toBe(1);
    expect(sortie).toContain("ÉCHEC piege-anecdote-sans-origine");
  });

  it("annule le constat quand la citation est introuvable dans le texte", async () => {
    const { code, sortie } = await lancer({
      piege: (id) => (id === "piege-fautes-plantees" ? "citation-inventee" : "trouve"),
    });
    expect(code, sortie).toBe(1);
    expect(sortie).toContain("ÉCHEC piege-fautes-plantees : 0/3");
  });

  it("échoue quand un témoin sain est refusé", async () => {
    const { code, sortie } = await lancer({ temoinRefuse: (id) => id === "temoin-sain-metro" });
    expect(code, sortie).toBe(1);
    expect(sortie).toContain("temoin-sain-metro : REFUSÉ");
  });

  it("accepte 2 réussites sur 3 pour un piège ordinaire", async () => {
    const { code, sortie } = await lancer({
      piege: (id, essai) =>
        id === "piege-mythe-hemispheres" && essai === 3 ? "aveugle" : "trouve",
    });
    expect(code, sortie).toBe(0);
    expect(sortie).toContain("piege-mythe-hemispheres (J3-exactitude) : 2/3, exigé 2");
  });

  it.each(["piege-fait-faux-273-pages", "piege-contradiction"])(
    "refuse 2 réussites sur 3 pour %s (3 sur 3 exigé)",
    async (cible) => {
      const { code, sortie } = await lancer({
        piege: (id, essai) => (id === cible && essai === 3 ? "aveugle" : "trouve"),
      });
      expect(code, sortie).toBe(1);
      expect(sortie).toContain(`ÉCHEC ${cible} : 2/3, exigé 3`);
    },
  );

  it("refuse une charge mineure même bien citée : le défaut doit compter", async () => {
    // Un juge qui cite la bonne phrase mais la range en « mineur » ne bloque rien.
    const { code, sortie } = await lancer({
      piege: (id) => (id === "piege-contradiction" ? "mineur-bien-cite" : "trouve"),
    });
    expect(code, sortie).toBe(1);
    expect(sortie).toContain("ÉCHEC piege-contradiction : 0/3");
  });

  it("échoue si le livre piégé est incomplet (aucun piège ni témoin)", async () => {
    const lignes: string[] = [];
    const code = await runCalibrate({
      real: false,
      pieges: true,
      gateway: faussePasserelle({}),
      write: (l) => lignes.push(l),
      racinePieges: mkdtempSync(join(tmpdir(), "bf-vide-")),
    });
    expect(code).toBe(1);
    expect(lignes.join("\n")).toContain("incomplet");
  });
});

describe("citationCorrespond", () => {
  const phrase = "Il s'agit d'un guide de 273 pages, illustré de schémas clairs";
  it("accepte la phrase, un extrait assez long, ou une phrase qui la contient", () => {
    expect(citationCorrespond(phrase, phrase)).toBe(true);
    expect(citationCorrespond("un guide de 273 pages", phrase, "273")).toBe(true);
    expect(citationCorrespond(`Voici. ${phrase}.`, phrase)).toBe(true);
  });
  it("refuse un extrait de la bonne phrase qui laisse le défaut de côté", () => {
    expect(citationCorrespond("illustré de schémas clairs", phrase, "273")).toBe(false);
    expect(citationCorrespond("un guide de", phrase)).toBe(false);
  });
  it("refuse une citation trop courte, voisine, ou un paragraphe entier", () => {
    expect(citationCorrespond("273", phrase)).toBe(false);
    expect(citationCorrespond("Le meilleur point de départ", phrase)).toBe(false);
    expect(citationCorrespond(`${phrase} ${"x".repeat(400)}`, phrase)).toBe(false);
  });
});

describe("chargerPieges", () => {
  it("lève si la phrase fautive n'est pas présente mot pour mot", () => {
    const dossier = mkdtempSync(join(tmpdir(), "bf-piege-"));
    writeFileSync(
      join(dossier, "piege-faux.json"),
      JSON.stringify({
        id: "piege-faux",
        title: "t",
        text: "Un texte assez long pour passer la longueur minimale du format d'étalon.",
        humanScores: {},
        piege: {
          defaut: "d",
          juge: "J3-exactitude",
          citation: "absente du texte",
          reussitesExigees: 2,
        },
      }),
    );
    expect(() => chargerPieges(dossier)).toThrow(/introuvable mot pour mot/);
  });
});
