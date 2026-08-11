/**
 * Parseur pivot et validateur de structure (ADR-6, docs/09 §2-§3).
 *
 * docs/16 §2 exige **100 % de couverture** sur le parseur pivot. La raison est concrète :
 * une balise mal formée qui traverserait le parseur finirait IMPRIMÉE telle quelle dans le
 * livre livré, et personne ne s'en apercevrait avant l'impression.
 */

import { describe, expect, it } from "vitest";
import { BookForgeError } from "../errors";
import {
  ENCADRE_TYPES,
  countWords,
  parsePivot,
  pivotToPlainText,
  walkPivot,
  type PivotNode,
} from "./parser";
import { countBullets, validateChapterStructure, validateLiminaires } from "./structure";

/* ------------------------------------------------------------------------ parseur */

describe("balises reconnues (liste FERMÉE, docs/09 §2)", () => {
  it("lit du texte nu sans rien inventer", () => {
    expect(parsePivot("Bonjour le monde.")).toEqual([{ type: "text", value: "Bonjour le monde." }]);
  });

  it("rend un tableau vide sur une entrée vide", () => {
    expect(parsePivot("")).toEqual([]);
  });

  it("lit une figure et un terme de lexique", () => {
    expect(parsePivot("Voir {{fig:schema-1}} et {{lexique:amortissement}}.")).toEqual([
      { type: "text", value: "Voir " },
      { type: "fig", figKey: "schema-1" },
      { type: "text", value: " et " },
      { type: "lexique", term: "amortissement" },
      { type: "text", value: "." },
    ]);
  });

  it("tolère les espaces autour du nom et de l'argument", () => {
    expect(parsePivot("{{ fig : schema-1 }}")).toEqual([{ type: "fig", figKey: "schema-1" }]);
  });

  it("lit les blocs `aretenir` et `action` avec leur contenu", () => {
    const nodes = parsePivot("{{aretenir}}- un\n- deux{{/aretenir}}{{action}}Faites X{{/action}}");
    expect(nodes).toHaveLength(2);
    expect(nodes[0]?.type).toBe("aretenir");
    expect(nodes[1]?.type).toBe("action");
  });

  it("lit les quatre types d'encadré, et EUX SEULS", () => {
    for (const variant of ENCADRE_TYPES) {
      const nodes = parsePivot(`{{encadre:${variant}}}texte{{/encadre}}`);
      expect(nodes[0]).toMatchObject({ type: "encadre", variant });
    }
  });

  it("imbrique les blocs", () => {
    const nodes = parsePivot("{{encadre:exemple}}avant {{lexique:terme}} après{{/encadre}}");
    const encadre = nodes[0];
    expect(encadre?.type).toBe("encadre");
    if (encadre?.type !== "encadre") return;
    expect(encadre.children).toHaveLength(3);
    expect(encadre.children[1]).toEqual({ type: "lexique", term: "terme" });
  });
});

describe("le parseur est STRICT — aucun passage silencieux", () => {
  const refus = (source: string, motif: RegExp): void => {
    expect(() => parsePivot(source), source).toThrow(BookForgeError);
    expect(() => parsePivot(source), source).toThrow(motif);
  };

  it("refuse une balise inconnue", () => {
    // Sans cela, `{{encadré:exemple}}` (avec accent) partirait à l'impression tel quel.
    refus("{{inconnue}}x{{/inconnue}}", /inconnue/i);
    refus("Texte {{note:ceci}} suite", /inconnue|Balise/i);
  });

  it("refuse un type d'encadré hors liste", () => {
    refus("{{encadre:avertissement}}x{{/encadre}}", /Type d'encadré inconnu/);
    refus("{{encadre}}x{{/encadre}}", /Type d'encadré inconnu/);
  });

  it("accepte l'encadré d'exercice — la promesse des moules guide et workbook (D-055/D-057)", () => {
    // `exerciseBoxes` promettait des encadrés d'exercice que personne n'implémentait : la
    // spécialisation du moule guide les IMPOSE au rédacteur, et le parseur les refusait —
    // premier chapitre réel mort sur « Type d'encadré inconnu "Exercice" » (2026-08-11).
    // La casse reste stricte : `Exercice` avec majuscule demeure une faute du rédacteur.
    expect(() => parsePivot("{{encadre:exercice}}Essayez ceci.{{/encadre}}")).not.toThrow();
    refus("{{encadre:Exercice}}x{{/encadre}}", /Type d'encadré inconnu/);
  });

  it("refuse une balise autonome sans valeur", () => {
    refus("{{fig:}}", /exige une valeur/);
    refus("{{lexique:   }}", /exige une valeur/);
    // Sans deux-points du tout : `{{fig}}` est une faute réelle, pas une hypothèse.
    refus("{{fig}}", /exige une valeur/);
    refus("{{lexique}}", /exige une valeur/);
  });

  it("refuse un argument sur une balise qui n'en attend pas", () => {
    // `{{action:suite}}` est une faute de frappe qu'il vaut mieux signaler qu'absorber.
    refus("{{action:suite}}x{{/action}}", /n'attend aucun argument/);
    refus("{{aretenir:3}}x{{/aretenir}}", /n'attend aucun argument/);
  });

  it("refuse un bloc jamais refermé", () => {
    refus("{{aretenir}}- un", /jamais refermée/);
    refus("{{encadre:action}}texte", /jamais refermée/);
  });

  it("refuse une fermeture orpheline", () => {
    refus("texte {{/aretenir}}", /sans ouverture/);
  });

  it("refuse des balises mal imbriquées", () => {
    refus("{{aretenir}}{{action}}x{{/aretenir}}{{/action}}", /mal imbriquées/);
  });

  it("dit TOUJOURS où est la faute", () => {
    // Un message sans position est inutilisable sur un chapitre de 3 000 mots.
    try {
      parsePivot("aaaa {{inconnue}}");
    } catch (error) {
      expect((error as BookForgeError).details.position).toBe(5);
      expect((error as BookForgeError).code).toBe("PIVOT_SYNTAX");
    }
  });
});

describe("utilitaires du pivot", () => {
  it("rend le texte brut, balises retirées", () => {
    const nodes = parsePivot("Avant {{fig:f1}} milieu {{encadre:citation}}dedans{{/encadre}} fin");
    expect(pivotToPlainText(nodes)).toBe("Avant  milieu dedans fin");
  });

  /**
   * Un TERME de lexique est un mot du texte ; une FIGURE ne l'est pas.
   *
   * `{{lexique:quota}}` s'imprime « quota » dans le livre — c'est un balisage, pas une
   * substitution. Le rendre invisible au texte brut avait trois conséquences, toutes
   * silencieuses : « Le {{lexique:quota}} est limité » devenait « Le  est limité » dans le
   * paquet web et dans les points « à retenir » injectés aux prompts ; les indices de
   * lisibilité (docs/08 §1 bis) mesuraient une phrase amputée ; et `countWords`
   * sous-comptait le livre, donc le nombre de pages, donc la LARGEUR DU DOS de la
   * couverture — une erreur qui ne se voit qu'à l'impression, sur un tirage payé.
   */
  it("garde les termes de lexique dans le texte brut, mais pas les figures", () => {
    expect(pivotToPlainText(parsePivot("Le {{lexique:quota}} est limité."))).toBe(
      "Le quota est limité.",
    );
    expect(pivotToPlainText(parsePivot("Avant {{fig:f1}} après"))).toBe("Avant  après");
  });

  it("compte les mots réels, sans compter la ponctuation isolée", () => {
    expect(countWords(parsePivot("un deux trois"))).toBe(3);
    expect(countWords(parsePivot("un {{fig:f}} deux — trois"))).toBe(3);
    // Le terme compte : il occupe une ligne dans le livre imprimé comme n'importe quel mot.
    expect(countWords(parsePivot("un {{lexique:deux}} trois"))).toBe(3);
    expect(countWords(parsePivot(""))).toBe(0);
  });

  it("parcourt l'arbre en profondeur", () => {
    const vus: string[] = [];
    walkPivot(parsePivot("{{encadre:exemple}}{{lexique:t}}{{/encadre}}"), (node: PivotNode) =>
      vus.push(node.type),
    );
    expect(vus).toEqual(["encadre", "lexique"]);
  });

  it("compte les puces sous toutes leurs formes", () => {
    expect(countBullets(parsePivot("- un\n* deux\n1. trois\n2) quatre"))).toBe(4);
    expect(countBullets(parsePivot("pas de puce ici"))).toBe(0);
    expect(countBullets(parsePivot("-\n- vraie puce"))).toBe(1);
  });
});

/* -------------------------------------------------------- validateur de structure */

const CHAPITRE_VALIDE =
  "Texte du chapitre avec {{lexique:amortissement}}.\n" +
  "{{aretenir}}\n- un\n- deux\n- trois\n{{/aretenir}}\n" +
  "{{action}}Faites la chose{{/action}}";

describe("invariants mécaniques du chapitre (docs/09 §3)", () => {
  it("accepte un chapitre conforme", () => {
    const rapport = validateChapterStructure(parsePivot(CHAPITRE_VALIDE), {
      glossaryTerms: ["amortissement"],
    });
    expect(rapport.ok).toBe(true);
    expect(rapport.errors).toEqual([]);
    expect(rapport.warnings).toEqual([]);
  });

  it("refuse un chapitre sans « À retenir »", () => {
    const rapport = validateChapterStructure(parsePivot("texte {{action}}x{{/action}}"));
    expect(rapport.ok).toBe(false);
    expect(rapport.errors.map((e) => e.code)).toContain("ARETENIR_MANQUANT");
  });

  it("refuse DEUX encadrés « À retenir »", () => {
    const source =
      "{{aretenir}}- a\n- b\n- c{{/aretenir}}{{aretenir}}- d{{/aretenir}}{{action}}x{{/action}}";
    const rapport = validateChapterStructure(parsePivot(source));
    expect(rapport.errors.map((e) => e.code)).toContain("ARETENIR_MULTIPLE");
  });

  it("exige 3 à 5 puces, bornes comprises", () => {
    const avec = (n: number): string =>
      `{{aretenir}}\n${Array.from({ length: n }, (_, i) => `- p${i}`).join("\n")}\n{{/aretenir}}{{action}}x{{/action}}`;

    for (const n of [3, 4, 5]) {
      expect(validateChapterStructure(parsePivot(avec(n))).ok, `${n} puces`).toBe(true);
    }
    for (const n of [0, 2, 6]) {
      const rapport = validateChapterStructure(parsePivot(avec(n)));
      expect(
        rapport.errors.map((e) => e.code),
        `${n} puces`,
      ).toContain("ARETENIR_PUCES");
    }
  });

  it("accepte des bornes de puces personnalisées", () => {
    const source = "{{aretenir}}\n- a\n- b\n{{/aretenir}}{{action}}x{{/action}}";
    expect(
      validateChapterStructure(parsePivot(source), { aretenirBullets: { min: 2, max: 4 } }).ok,
    ).toBe(true);
  });

  it("refuse un chapitre sans pas d'action", () => {
    const rapport = validateChapterStructure(parsePivot("{{aretenir}}- a\n- b\n- c{{/aretenir}}"));
    expect(rapport.errors.map((e) => e.code)).toContain("ACTION_MANQUANTE");
  });

  it("REFUSE un {{lexique:…}} absent du glossaire — ce serait un lien mort", () => {
    const rapport = validateChapterStructure(parsePivot(CHAPITRE_VALIDE), {
      glossaryTerms: ["autre-terme"],
    });
    expect(rapport.ok).toBe(false);
    expect(rapport.errors.map((e) => e.code)).toContain("LEXIQUE_INCONNU");
  });

  it("AVERTIT seulement quand un terme du glossaire n'est jamais marqué", () => {
    // docs/09 §3 distingue les deux : le premier appauvrit le livre, le second le casse.
    const rapport = validateChapterStructure(parsePivot(CHAPITRE_VALIDE), {
      glossaryTerms: ["amortissement", "jamais-marqué"],
    });
    expect(rapport.ok).toBe(true);
    expect(rapport.warnings.map((w) => w.code)).toContain("LEXIQUE_NON_MARQUE");
  });

  it("compare les termes sans tenir compte de la casse", () => {
    const rapport = validateChapterStructure(parsePivot(CHAPITRE_VALIDE), {
      glossaryTerms: ["Amortissement"],
    });
    expect(rapport.ok).toBe(true);
    expect(rapport.warnings).toEqual([]);
  });

  it("refuse un visuel sans asset approuvé", () => {
    const source = `Voir {{fig:schema-1}}.\n${CHAPITRE_VALIDE}`;
    const rapport = validateChapterStructure(parsePivot(source), {
      glossaryTerms: ["amortissement"],
      approvedFigKeys: ["autre-schema"],
    });
    expect(rapport.errors.map((e) => e.code)).toContain("FIG_NON_APPROUVE");
  });

  it("accepte un visuel approuvé", () => {
    const source = `Voir {{fig:schema-1}}.\n${CHAPITRE_VALIDE}`;
    const rapport = validateChapterStructure(parsePivot(source), {
      glossaryTerms: ["amortissement"],
      approvedFigKeys: ["schema-1"],
    });
    expect(rapport.ok).toBe(true);
  });

  it("ne contrôle ni lexique ni visuels quand les référentiels ne sont pas fournis", () => {
    // Aux étapes précoces du DAG, le glossaire et les assets n'existent pas encore :
    // exiger leur cohérence à ce moment-là bloquerait un chapitre parfaitement valide.
    const source = `{{fig:inconnu}} {{lexique:inconnu}}\n${CHAPITRE_VALIDE}`;
    expect(validateChapterStructure(parsePivot(source)).ok).toBe(true);
  });

  it("rend TOUS les défauts d'un coup, pas seulement le premier", () => {
    // S'arrêter au premier obligerait l'auteur à autant d'allers-retours que de fautes.
    const rapport = validateChapterStructure(parsePivot("texte nu"));
    expect(rapport.errors.map((e) => e.code).sort()).toEqual([
      "ACTION_MANQUANTE",
      "ARETENIR_MANQUANT",
    ]);
  });
});

describe("validateLiminaires — « aucun ne manque, dans cet ordre » (docs/09 §3)", () => {
  it("accepte les liminaires complets dans l'ordre canonique", () => {
    const rapport = validateLiminaires([
      "copyright",
      "message-aux-lecteurs",
      "avertissement",
      "resume",
      "chapitre",
    ]);
    expect(rapport.ok).toBe(true);
    expect(rapport.warnings).toEqual([]);
  });

  it("REFUSE un livre sans page de copyright", () => {
    // docs/09 §3, mot pour mot : « un livre sans page de copyright ne part pas en
    // fabrication ». Ce n'est pas un livre mal fait, c'est un livre qu'on ne peut pas
    // publier.
    const rapport = validateLiminaires(["message-aux-lecteurs", "avertissement", "resume"]);
    expect(rapport.ok).toBe(false);
    expect(rapport.errors.map((e) => e.code)).toContain("liminaire-manquant");
    expect(rapport.errors[0]?.message).toMatch(/copyright/);
  });

  it("REFUSE un avertissement placé APRÈS le résumé", () => {
    // Un avertissement qui se lit après avoir donné envie se lit trop tard.
    const rapport = validateLiminaires([
      "copyright",
      "message-aux-lecteurs",
      "resume",
      "avertissement",
    ]);
    expect(rapport.ok).toBe(false);
    expect(rapport.errors.map((e) => e.code)).toContain("liminaire-hors-ordre");
  });

  it("un résumé ABSENT est un avertissement, pas une erreur (D-031)", () => {
    // L'édition anglaise n'en a pas tant que le Bureau du Buzz EN n'a pas produit le sien :
    // en faire une erreur bloquerait une fabrication légitime.
    const rapport = validateLiminaires(["copyright", "message-aux-lecteurs", "avertissement"]);
    expect(rapport.ok).toBe(true);
    expect(rapport.warnings.map((w) => w.code)).toContain("resume-absent");
  });
});
