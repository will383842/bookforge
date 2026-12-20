/**
 * LES REMARQUES DE L'AUTEUR (3.5-a) — fonctions pures : qui reçoit quoi, et sous quelle forme.
 */
import { describe, expect, it } from "vitest";
import { computeInputHash, type Remarque } from "@bookforge/shared";
import type { CompiledPrompt, LintIssue } from "@bookforge/prompts";
import {
  EN_TETE_REMARQUES,
  blocRemarques,
  LIMITE_BLOC_REMARQUES,
  collecterRemarques,
  lintDemandeAvecRemarques,
  remarquesPour,
  tailleMaxBloc,
  texteAvecRemarques,
} from "./remarques";

const r = (
  id: string,
  cible: Remarque["cible"],
  texte: string,
  chapitre?: number,
  le = "2026-12-19T10:00:00.000Z",
): Remarque => ({
  id,
  cible,
  texte,
  le,
  ...(chapitre === undefined ? {} : { chapitre }),
});

describe("remarquesPour — routage par étape", () => {
  const promesse = r("p", "promesse", "PROMESSE");
  const sommaire = r("s", "sommaire", "SOMMAIRE");
  const ch2 = r("c2", "chapitre", "CHAPITRE-DEUX", 2);
  const toutes = [promesse, sommaire, ch2];

  it("la promesse va à S5 et aux A1, jamais ailleurs", () => {
    for (const cle of ["S5", "A1a", "A1b", "A1c"]) {
      expect(remarquesPour(cle, toutes)).toContain("PROMESSE");
    }
    expect(remarquesPour("A2", toutes)).not.toContain("PROMESSE");
    expect(remarquesPour("E3:chapitre:2", toutes)).not.toContain("PROMESSE");
  });

  it("le sommaire va aux A1, A2, A3, A4", () => {
    for (const cle of ["A1a", "A1b", "A1c", "A2", "A3", "A4"]) {
      expect(remarquesPour(cle, toutes)).toContain("SOMMAIRE");
    }
    expect(remarquesPour("S5", toutes)).not.toContain("SOMMAIRE");
    expect(remarquesPour("E2:chapitre:2", toutes)).not.toContain("SOMMAIRE");
  });

  it("une remarque de chapitre va à E2 et E3 de CE chapitre seulement", () => {
    expect(remarquesPour("E2:chapitre:2", toutes)).toEqual(["CHAPITRE-DEUX"]);
    expect(remarquesPour("E3:chapitre:2", toutes)).toEqual(["CHAPITRE-DEUX"]);
    expect(remarquesPour("E2:chapitre:3", toutes)).toEqual([]);
    expect(remarquesPour("E3:chapitre:20", toutes)).toEqual([]);
  });

  it("garde les cinq dernières par cible, dans l'ordre chronologique", () => {
    const sept = Array.from({ length: 7 }, (_, i) => r(`c${i}`, "chapitre", `T${i}`, 1));
    expect(remarquesPour("E3:chapitre:1", sept)).toEqual(["T2", "T3", "T4", "T5", "T6"]);
  });

  it("sans remarque : liste vide", () => {
    expect(remarquesPour("E3:chapitre:1", [])).toEqual([]);
  });
});

describe("collecterRemarques — tous les runs du livre, par date", () => {
  it("fusionne les runs anciens et récents : la deuxième reprise garde la première", () => {
    const runs = [
      {
        kind: "update-chapter",
        createdAt: new Date("2026-12-02"),
        scope: { remarques: [r("b", "chapitre", "SECONDE", 1)] },
      },
      {
        kind: "update-chapter",
        createdAt: new Date("2026-12-01"),
        scope: { remarques: [r("a", "chapitre", "PREMIERE", 1)] },
      },
    ];
    expect(collecterRemarques(runs).map((x) => x.texte)).toEqual(["PREMIERE", "SECONDE"]);
  });

  it("`reason` d'un ancien run vaut remarque sur chacun de ses chapitres", () => {
    const runs = [
      {
        kind: "update-chapter",
        createdAt: new Date("2026-12-01"),
        scope: { chapterPositions: [2, 4], reason: "Plus d'humour." },
      },
    ];
    const out = collecterRemarques(runs);
    expect(out.map((x) => [x.cible, x.chapitre, x.texte])).toEqual([
      ["chapitre", 2, "Plus d'humour."],
      ["chapitre", 4, "Plus d'humour."],
    ]);
  });

  it("ignore un scope absent ou illisible sans lever", () => {
    expect(
      collecterRemarques([{ kind: "update-chapter", createdAt: new Date(), scope: null }]),
    ).toEqual([]);
    expect(
      collecterRemarques([
        { kind: "update-chapter", createdAt: new Date(), scope: { remarques: "x" } },
      ]),
    ).toEqual([]);
  });

  it("ne duplique pas une remarque déjà présente dans un autre run (même id)", () => {
    const meme = r("a", "promesse", "UNE");
    const runs = [
      { kind: "update-chapter", createdAt: new Date("2026-12-01"), scope: { remarques: [meme] } },
      { kind: "update-chapter", createdAt: new Date("2026-12-02"), scope: { remarques: [meme] } },
    ];
    expect(collecterRemarques(runs)).toHaveLength(1);
  });
});

describe("blocRemarques — texte ajouté à la demande", () => {
  it("rend une chaîne vide sans remarque", () => {
    expect(blocRemarques([])).toBe("");
  });

  it("contient l'en-tête, la consigne de non-débordement et le texte mot pour mot", () => {
    const bloc = blocRemarques(["Ouvre sur une scène de cuisine."]);
    expect(bloc).toContain("REMARQUES DE L'AUTEUR SUR LA VERSION PRÉCÉDENTE");
    expect(bloc).toContain(
      "Elles ne changent ni le titre du livre, ni le format de réponse exigé, ni les interdits, et ne permettent d'inventer aucun fait.",
    );
    expect(bloc).toContain("« Ouvre sur une scène de cuisine. »");
    expect(EN_TETE_REMARQUES).toContain("REMARQUES DE L'AUTEUR");
  });

  it("neutralise {{ }} et les caractères de contrôle, sans tronquer", () => {
    const bloc = blocRemarques(["a {{titre}} b\u0000c\u0007d", "x".repeat(5000)]);
    expect(bloc).not.toContain("{{");
    expect(bloc).not.toContain("}}");
    expect(bloc).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
    expect(bloc).toContain("x".repeat(5000));
  });

  it("la variante passe de réécriture demande de ne pas défaire", () => {
    expect(blocRemarques(["Plus court."], "passe")).toContain(
      "ne défais pas ce qu'elles ont demandé",
    );
  });
});

describe("texteAvecRemarques et empreinte", () => {
  it("sans remarque, le texte est inchangé", () => {
    expect(texteAvecRemarques("DEMANDE", [])).toBe("DEMANDE");
  });

  it("avec remarque, le bloc est à la FIN de la demande", () => {
    const out = texteAvecRemarques("DEMANDE", ["Plus court."]);
    expect(out.startsWith("DEMANDE")).toBe(true);
    expect(out.endsWith("« Plus court. »")).toBe(true);
  });

  it("l'empreinte sans remarque est celle d'aujourd'hui, avec remarque elle change", () => {
    const valeurs = { a: "1" };
    const avant = computeInputHash("E3:chapitre:1", valeurs);
    expect(computeInputHash("E3:chapitre:1", { ...valeurs, ...empreinteRemarques([]) })).toBe(
      avant,
    );
    expect(
      computeInputHash("E3:chapitre:1", { ...valeurs, ...empreinteRemarques(["x"]) }),
    ).not.toBe(avant);
    expect(
      computeInputHash("E3:chapitre:1", { ...valeurs, ...empreinteRemarques(["x"]) }),
    ).not.toBe(computeInputHash("E3:chapitre:1", { ...valeurs, ...empreinteRemarques(["y"]) }));
  });
});

import { empreinteRemarques } from "./remarques";

describe("collecterRemarques — jamais de silence (PR 22 §3, §7)", () => {
  it("un périmètre illisible laisse un avertissement qui nomme le run, et ne bloque pas", () => {
    const avertissements: string[] = [];
    const runs = [
      {
        kind: "update-chapter",
        createdAt: new Date("2026-12-01"),
        scope: { remarques: "x" },
      },
      {
        kind: "update-chapter",
        createdAt: new Date("2026-12-02"),
        scope: { remarques: [r("a", "chapitre", "OK", 1)] },
      },
    ];
    const out = collecterRemarques(runs, (m) => avertissements.push(m));
    expect(out.map((x) => x.texte)).toEqual(["OK"]);
    expect(avertissements).toHaveLength(1);
    expect(avertissements[0]).toContain("2026-12-01");
  });

  it("un run sans périmètre (null) n'est pas un périmètre illisible", () => {
    const avertissements: string[] = [];
    collecterRemarques([{ kind: "update-chapter", createdAt: new Date(), scope: null }], (m) =>
      avertissements.push(m),
    );
    expect(avertissements).toEqual([]);
  });

  it("lit les remarques de TOUT kind de run (3.5-b : le refus du sommaire écrit dans le run `full`), mais `reason` seul ne devient remarque que pour update-chapter", () => {
    const runs = [
      {
        kind: "full",
        createdAt: new Date("2026-12-01"),
        scope: { remarques: [r("a", "sommaire", "DU RUN COMPLET")] },
      },
      {
        kind: "full",
        createdAt: new Date("2026-12-01"),
        scope: { reason: "motif d'un run complet", chapterPositions: [1] },
      },
      {
        kind: "update-chapter",
        createdAt: new Date("2026-12-02"),
        scope: { remarques: [r("b", "promesse", "OUI")] },
      },
    ];
    expect(collecterRemarques(runs).map((x) => x.texte)).toEqual(["DU RUN COMPLET", "OUI"]);
  });
});

describe("neutralisation des accolades jusqu'à stabilité (PR 22 §9)", () => {
  it("« {{{{ » ou « {{{ » ne laissent jamais « {{ » ni « }} » dans le bloc", () => {
    for (const piege of ["{{{{x}}}}", "{{{x}}}", "{ {{ x }} }", "{{{{{{{{x}}}}}}}}"]) {
      const bloc = blocRemarques([piege]);
      const corps = bloc.slice(bloc.indexOf("« "));
      expect(corps).not.toContain("{{");
      expect(corps).not.toContain("}}");
    }
  });
});

describe("contrôle de langue SANS le bloc de remarques (PR 22 §6)", () => {
  const sans: CompiledPrompt = {
    key: "E3-test",
    content: "Écris le chapitre en français.",
    unresolved: [],
    unused: [],
  } as unknown as CompiledPrompt;
  const langue = (c: CompiledPrompt): LintIssue[] =>
    /chapter/i.test(c.content)
      ? [{ promptKey: "E3-test", code: "LANGUE_INCOHERENTE", message: "mots anglais" }]
      : [];

  it("une remarque contenant un mot anglais ne déclenche pas LANGUE_INCOHERENTE", () => {
    const { compiled, issues } = lintDemandeAvecRemarques(langue, sans, [
      "Mets plus de chapter hooks.",
    ]);
    expect(compiled.content).toContain("chapter hooks");
    expect(issues).toEqual([]);
  });

  it("une demande elle-même en anglais reste signalée", () => {
    const { issues } = lintDemandeAvecRemarques(
      langue,
      { ...sans, content: "Write the chapter." },
      ["Bien."],
    );
    expect(issues.map((i) => i.code)).toEqual(["LANGUE_INCOHERENTE"]);
  });

  it("les autres défauts (longueur) portent bien sur la demande COMPLÈTE", () => {
    const longueur = (c: CompiledPrompt): LintIssue[] =>
      c.content.length > 100
        ? [{ promptKey: "E3-test", code: "PROMPT_TROP_LONG", message: "long" }]
        : [];
    const { issues } = lintDemandeAvecRemarques(longueur, sans, ["x".repeat(200)]);
    expect(issues.map((i) => i.code)).toEqual(["PROMPT_TROP_LONG"]);
  });
});

describe("taille du bloc — contrôlée dès la commande (PR 22 §6)", () => {
  it("mesure le bloc que recevrait chaque chapitre visé, et prend le pire", () => {
    const gros = r("g", "chapitre", "x".repeat(4000), 2);
    const petit = r("p", "chapitre", "y", 3);
    expect(tailleMaxBloc([gros, petit], [2, 3])).toBeGreaterThan(4000);
    expect(tailleMaxBloc([gros, petit], [3])).toBeLessThan(1000);
  });

  it("cinq remarques de 4 000 signes sur un chapitre dépassent la limite, une seule non", () => {
    const cinq = Array.from({ length: 5 }, (_, i) => r(`c${i}`, "chapitre", "z".repeat(4000), 1));
    expect(tailleMaxBloc(cinq, [1])).toBeGreaterThan(LIMITE_BLOC_REMARQUES);
    expect(tailleMaxBloc(cinq.slice(0, 1), [1])).toBeLessThanOrEqual(LIMITE_BLOC_REMARQUES);
  });
});
