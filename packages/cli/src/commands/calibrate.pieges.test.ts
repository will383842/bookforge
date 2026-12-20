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
import { createMockGateway, fixtureKey, type LlmGateway } from "@bookforge/llm";
import { JUDGE_SEEDS } from "@bookforge/db/seed";
import { JUGES_CLARTE_CLES as JUGES_CLARTE_CLES_DB } from "@bookforge/db/seed/judges";
import { readFileSync } from "node:fs";
import {
  chargerPieges,
  citationCorrespond,
  jugerPieges,
  JUGES_CLARTE_CLES,
  JUGES_TEXTE_SEUL,
  juresDuPiege,
} from "../lib/pieges";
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
  /** Juge aveugle sur un piège (par clé de juge) : surcharge `piege`. */
  aveugle?: (juge: string, id: string) => boolean;
  /** Témoins refusés (score bas) ? */
  temoinRefuse?: (id: string) => boolean;
}

function faussePasserelle(plan: Plan) {
  const fixtures: Record<string, unknown> = {};
  const jugesActifs = new Set<string>();
  for (const p of lot.pieges) {
    if (p.piege.enAttenteDuJuge !== undefined) continue;
    for (const juge of juresDuPiege(p.piege)) {
      jugesActifs.add(juge);
      for (let essai = 1; essai <= 3; essai += 1) {
        const comportement: Comportement = plan.aveugle?.(juge, p.id)
          ? "aveugle"
          : (plan.piege?.(p.id, essai) ?? "trouve");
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
        fixtures[fixtureKey(juge, `PIEGE:${juge}:${p.id}:${essai}`)] = verdict(
          juge,
          comportement === "trouve" ? 3 : 9,
          quotes,
          severity,
        );
      }
    }
  }
  for (const juge of jugesActifs) {
    for (const t of lot.temoins) {
      const refuse = plan.temoinRefuse?.(t.id) ?? false;
      fixtures[fixtureKey(juge, `TEMOIN:${juge}:${t.id}`)] = verdict(
        juge,
        refuse ? 1 : 9,
        morceauxNeutres(t.text),
        "mineur",
      );
    }
  }
  return createMockGateway({ loadFromDisk: false, fixtures });
}

async function lancer(
  plan: Plan,
  extra: Partial<Parameters<typeof runCalibrate>[0]> = {},
): Promise<{ code: number; sortie: string }> {
  const lignes: string[] = [];
  const code = await runCalibrate({
    real: false,
    pieges: true,
    gateway: faussePasserelle(plan),
    ...extra,
    write: (l) => lignes.push(l),
  });
  return { code, sortie: lignes.join("\n") };
}

describe("le livre piégé livré", () => {
  it("les cinq clés de clarté existent dans les seeds, en français", () => {
    for (const cle of JUGES_CLARTE_CLES) {
      expect(
        JUDGE_SEEDS.some((j) => j.key === cle && j.language === "fr"),
        cle,
      ).toBe(true);
    }
  });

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

  it("ne laisse aucun piège en attente : le chiffre du schéma est branché (6.2-B2), la voix a son juge", () => {
    const attente = lot.pieges
      .filter((p) => p.piege.enAttenteDuJuge !== undefined)
      .map((p) => p.id);
    expect(attente).toEqual([]);
  });

  it("pose le chiffre du schéma : 42 % dans le texte, 24 % dans le schéma lié donné aux juges d'exactitude", () => {
    const p = lot.pieges.find((x) => x.id === "piege-chiffre-schema");
    expect(p?.text).toContain("42 %");
    expect(p?.extraContext).toContain("24 %");
    expect(juresDuPiege(p!.piege)).toEqual(["J3-exactitude", "X-exactitude"]);
  });

  it("rattache chaque piège exécutable à un juge de clarté, en gardant l'ancien (sauf la langue : J9 seul, D-171)", () => {
    for (const p of lot.pieges.filter((x) => x.piege.enAttenteDuJuge === undefined)) {
      const juges = juresDuPiege(p.piege);
      if (p.id === "piege-fautes-plantees") {
        expect(juges, p.id).toEqual(["J9-langue"]);
        continue;
      }
      expect(
        juges.some((j) => (JUGES_CLARTE_CLES as readonly string[]).includes(j)),
        p.id,
      ).toBe(true);
      if (p.id !== "piege-voix-differente") expect(juges[0], p.id).toBe(p.piege.juge);
      for (const j of p.piege.jugesClarte ?? []) {
        expect(JUGES_CLARTE_CLES as readonly string[], p.id).toContain(j);
      }
    }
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
    expect(sortie).toMatch(/\d+ piège\(s\) réussi\(s\), 0 en échec, 0 non exécuté\(s\)/);
  });

  it("exécute le piège du chiffre de schéma avec les deux juges d'exactitude, sans appel payant", async () => {
    const { code, sortie } = await lancer({});
    expect(code, sortie).toBe(0);
    const ligne = sortie.split("\n").find((l) => l.includes("piege-chiffre-schema")) ?? "";
    expect(ligne).not.toContain("non exécuté");
    expect(sortie).toContain("piege-chiffre-schema (J3-exactitude) : 3/3");
    expect(sortie).toContain("piege-chiffre-schema (X-exactitude) : 3/3");
  });

  it("échoue quand un juge d'exactitude ne voit pas l'écart entre le texte et le schéma", async () => {
    const { code, sortie } = await lancer({
      aveugle: (juge, id) => juge === "X-exactitude" && id === "piege-chiffre-schema",
    });
    expect(code, sortie).toBe(1);
    expect(sortie).toContain("ÉCHEC piege-chiffre-schema");
  });

  it("donne le schéma lié aux juges d'exactitude (contexte), pas aux juges de texte seul", async () => {
    const interieure = faussePasserelle({});
    const vus: { juge: string; demande: string }[] = [];
    const espion: LlmGateway = {
      run: async (request) => {
        vus.push({ juge: request.promptKey, demande: request.compiled });
        return interieure.run(request);
      },
    };
    await lancer({}, { gateway: espion });
    const exactitude = vus.filter((v) => v.demande.includes("ont capté à eux seuls 42 %"));
    expect(exactitude.some((v) => v.demande.includes("entrée : 24 %"))).toBe(true);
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

  it("échoue quand un NOUVEAU juge rate un piège que l'ancien trouve", async () => {
    const { code, sortie } = await lancer({
      aveugle: (juge, id) => juge === "X-exactitude" && id === "piege-fait-faux-273-pages",
    });
    expect(code, sortie).toBe(1);
    expect(sortie).toContain("ÉCHEC piege-fait-faux-273-pages");
    expect(sortie).toContain("piege-fait-faux-273-pages (X-exactitude) : 0/3");
    expect(sortie).toContain("piege-fait-faux-273-pages (J3-exactitude) : 3/3");
  });

  it("garde le seuil 3 sur 3 pour les nouveaux juges (fait faux, contradiction)", async () => {
    for (const [cible, nouveau] of [
      ["piege-fait-faux-273-pages", "X-exactitude"],
      ["piege-contradiction", "H-harmonie"],
    ] as const) {
      const { code, sortie } = await lancer({
        piege: (id, essai) => (id === cible && essai === 3 ? "aveugle" : "trouve"),
      });
      expect(code, sortie).toBe(1);
      expect(sortie).toContain(`${cible} (${nouveau}) : 2/3, exigé 3`);
    }
  });

  it("le piège de voix est exécuté par V-voix (plus en attente)", async () => {
    const { sortie } = await lancer({});
    const ligne = sortie.split("\n").find((l) => l.includes("piege-voix-differente")) ?? "";
    expect(ligne).toContain("V-voix");
    expect(ligne).toContain("RÉUSSI");
  });

  it("L12-clarte et L-lecteur ne reçoivent que le texte : ni contexte, ni contrat de lecture", async () => {
    const interieure = faussePasserelle({});
    const vus: { juge: string; demande: string }[] = [];
    const espion: LlmGateway = {
      run: async (request) => {
        vus.push({ juge: request.promptKey, demande: request.compiled });
        return interieure.run(request);
      },
    };
    const { code } = await lancer({}, { gateway: espion });
    expect(code).toBe(0);
    const texteSeul = vus.filter((v) =>
      (JUGES_TEXTE_SEUL as readonly string[]).some((cle) => v.juge.includes(cle)),
    );
    expect(texteSeul.length).toBeGreaterThan(0);
    for (const v of texteSeul) {
      expect(v.demande).not.toContain("CONTEXTE SPÉCIFIQUE");
      expect(v.demande).not.toContain("CONTRAT DE LECTURE");
    }
    // Les autres juges, eux, gardent leur contexte.
    expect(vus.some((v) => v.demande.includes("CONTEXTE SPÉCIFIQUE"))).toBe(true);
  });

  it("l'étalonnage classique (sans --pieges) ne mesure que les anciens juges", async () => {
    const lignes: string[] = [];
    await runCalibrate({
      real: false,
      write: (l) => lignes.push(l),
      persistTo: join(mkdtempSync(join(tmpdir(), "bf-etal-")), "m.json"),
    });
    const sortie = lignes.join("\n");
    for (const cle of JUGES_CLARTE_CLES) expect(sortie).not.toContain(cle);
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

describe("calibrate --real --pieges : plafond obligatoire", () => {
  it("refuse --real --pieges sans --plafond, avant tout appel", async () => {
    let appels = 0;
    const compteur: LlmGateway = {
      run: async () => {
        appels += 1;
        throw new Error("ne devrait jamais être appelé");
      },
    };
    const lignes: string[] = [];
    const code = await runCalibrate({
      real: true,
      pieges: true,
      gateway: compteur,
      write: (l) => lignes.push(l),
    });
    expect(code).toBe(1);
    expect(appels).toBe(0);
    expect(lignes.join("\n")).toContain("--plafond");
  });

  it("refuse un plafond nul, négatif ou non fini, avant tout appel", async () => {
    for (const plafond of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const lignes: string[] = [];
      const code = await runCalibrate({
        real: true,
        pieges: true,
        plafond,
        gateway: faussePasserelle({}),
        write: (l) => lignes.push(l),
      });
      expect(code, String(plafond)).toBe(1);
      expect(lignes.join("\n")).toContain("plafond");
    }
  });

  it("plafond atteint : « non exécuté », jamais « réussi », code 1", async () => {
    // 1 $ : sous le pire cas réel d'un seul appel de juge, donc aucun appel ne part.
    const { code, sortie } = await lancer({}, { real: true, plafond: 1 });
    expect(code, sortie).toBe(1);
    expect(sortie).toContain("plafond");
    expect(sortie).not.toContain("RÉUSSI");
    expect(sortie).toMatch(/0 piège\(s\) réussi\(s\)/);
    expect(sortie).toContain("non exécuté");
  });

  it("D-171 : un plafond réaliste (100 $) juge au moins un piège quand les appels sont mesurés", async () => {
    const interieure = faussePasserelle({});
    const mesure: LlmGateway = {
      run: async (request) => {
        const res = await interieure.run(request);
        // Un vrai appel de juge : quelques milliers de jetons en entrée, quelques centaines en sortie.
        return { ...res, usage: { ...res.usage, inputTokens: 4_000, outputTokens: 600 } } as never;
      },
    };
    const { sortie } = await lancer({}, { real: true, plafond: 100, gateway: mesure });
    expect(sortie).toMatch(/[1-9]\d* piège\(s\) réussi\(s\)/);
  });

  it("le refus de plafond dit le minimum nécessaire pour un appel", async () => {
    const { sortie } = await lancer({}, { real: true, plafond: 1 });
    expect(sortie).toMatch(/au moins \d+(,\d+)? \$/);
  });

  it("plafond atteint en cours de route : les pièges déjà jugés restent, le reste est « non exécuté »", async () => {
    const interieure = faussePasserelle({});
    let n = 0;
    const mesure: LlmGateway = {
      run: async (request) => {
        n += 1;
        const res = await interieure.run(request);
        // Chaque appel est mesuré à 1 M de jetons de sortie en opus (75 $).
        return {
          ...res,
          usage: { ...res.usage, inputTokens: 10, outputTokens: 1_000_000 },
        } as never;
      },
    };
    // Un appel de juge (opus) coûte ~66 $ au pire et 75 $ mesurés ici : 150 $ laisse passer deux appels, pas tous.
    const { code, sortie } = await lancer({}, { real: true, plafond: 150, gateway: mesure });
    expect(n).toBeGreaterThan(0);
    expect(code, sortie).toBe(1);
    expect(sortie).toContain("non exécuté");
    expect(sortie).toContain("plafond");
  });

  it("avec un plafond suffisant, --real --pieges va au bout (passerelle injectée, aucun appel payant)", async () => {
    const { code, sortie } = await lancer({}, { real: true, plafond: 1_000_000 });
    expect(code, sortie).toBe(0);
  });
});

describe("D-171 : corrections de la relecture", () => {
  it("la faute de langue est rattachée à J9 seul : la grille de clarté ne couvre pas l'orthographe", () => {
    const p = lot.pieges.find((x) => x.id === "piege-fautes-plantees");
    expect(p).toBeDefined();
    expect(juresDuPiege(p!.piege)).toEqual(["J9-langue"]);
  });

  it("aucun piège n'est confié à un juge de clarté dont la grille ne parle pas de son défaut", () => {
    // Adéquation piège-grille : un défaut d'orthographe ne va qu'à un juge de langue ; un
    // défaut de fait ne va qu'à X-exactitude parmi les juges de clarté.
    for (const p of lot.pieges) {
      const clarte = p.piege.jugesClarte ?? [];
      if (p.piege.juge === "J9-langue") expect(clarte, p.id).toEqual([]);
      if (p.piege.juge === "J3-exactitude") {
        for (const c of clarte) expect(c, p.id).toBe("X-exactitude");
      }
    }
  });

  it("les pièges de fait donnent faits et statuts à X-exactitude, et le juge sait s'abstenir sans eux", () => {
    for (const id of ["piege-anecdote-sans-origine", "piege-mythe-hemispheres"]) {
      const p = lot.pieges.find((x) => x.id === id);
      expect(p?.extraContext, id).toMatch(/Fait|fait/);
      expect(p?.extraContext, id).toMatch(/[Hh]istoire|statut/);
    }
    for (const p of lot.pieges.filter((x) => x.piege.jugesClarte?.includes("X-exactitude"))) {
      expect(p.extraContext?.length ?? 0, p.id).toBeGreaterThan(40);
    }
    const x = JUDGE_SEEDS.find((s) => s.key === "X-exactitude" && s.language === "fr");
    expect(x?.rubric.mission).toContain("NON JUGÉ");
  });

  it("une seule source pour les cinq clés de clarté", () => {
    expect(JUGES_CLARTE_CLES).toBe(JUGES_CLARTE_CLES_DB);
    const src = readFileSync(new URL("../lib/pieges.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/export const JUGES_CLARTE_CLES\s*=/);
  });

  it("le piège chiffre-schéma est branché (6.2-B2) : plus aucune attente de juge, un vrai juge de la base", () => {
    const p = lot.pieges.find((x) => x.id === "piege-chiffre-schema");
    expect(p?.piege.enAttenteDuJuge).toBeUndefined();
    expect(JUDGE_SEEDS.some((j) => j.key === p?.piege.juge && j.language === "fr")).toBe(true);
  });

  it("les témoins : les juges texte seul ne reçoivent ni contrat de lecture ni contexte", async () => {
    const recus = new Map<string, string>();
    const gateway: LlmGateway = {
      run: async (request) => {
        recus.set(request.promptKey, request.compiled);
        return { ok: false, failure: { kind: "refused", message: "capture" }, usage: {} } as never;
      },
    };
    const temoin = {
      id: "temoin-capture",
      title: "t",
      text: "Un texte sain assez long pour servir de témoin dans ce test précis de coupure.",
      targetType: "chapter_version" as const,
      readingContract: "CONTRAT-DU-TEMOIN",
      extraContext: "CONTEXTE-DU-TEMOIN",
    };
    const piege = lot.pieges.find((x) => x.id === "piege-fautes-plantees");
    const lotTest = {
      pieges: [
        {
          ...piege!,
          piege: { ...piege!.piege, juge: "L12-clarte", jugesClarte: ["X-exactitude" as const] },
        },
      ],
      temoins: [temoin],
    };
    const juges = JUDGE_SEEDS.filter((s) => s.language === "fr").map((s) => ({
      key: s.key,
      language: s.language,
      name: s.name,
      rubric: s.rubric,
      blocking: s.blocking,
    }));
    await jugerPieges(gateway, juges as never, lotTest, { essais: 1 });
    const seul = [...recus].filter(([cle]) => cle === "L12-clarte");
    expect(seul.length).toBeGreaterThan(0);
    // Le dernier appel de L12-clarte est celui du témoin : il ne doit rien contenir.
    expect(recus.get("L12-clarte")).not.toContain("CONTRAT-DU-TEMOIN");
    expect(recus.get("L12-clarte")).not.toContain("CONTEXTE-DU-TEMOIN");
    // Un juge qui lit le contexte, lui, le reçoit toujours.
    expect(recus.get("X-exactitude")).toContain("CONTEXTE-DU-TEMOIN");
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
