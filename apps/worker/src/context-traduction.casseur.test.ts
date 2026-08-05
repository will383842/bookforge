/**
 * RELECTURE ADVERSARIALE — LE CONTEXTE DE TRADUCTION (docs/17 §5, rôle « casseur », lot 7).
 *
 * `context.ts` promet pour la branche T : la pièce SOURCE française retrouvée sans ambiguïté
 * (`pieceSourcePourTraduction`), un inventaire de balises MÉCANIQUE et complet
 * (`inventaireBalises` — c'est lui qui arme la vérification post-T2), la bible T1 exigée
 * jamais inventée, et une continuité EN qui dit la vérité. Ce fichier attaque chaque
 * promesse là où elle peut mentir : les clés d'étape difformes, les balises nichées dans
 * les encadrés, le T1 absent, et le chapitre 3 qui se croit premier.
 *
 * Tout est PUR (aucune base, aucun réseau). Les défauts trouvés sont marqués
 * `DÉFAUT TROUVÉ` — ils échouent volontairement, c'est leur rôle.
 */

import { describe, expect, it } from "vitest";
import { BookForgeError, type RunPlanStep } from "@bookforge/shared";
import { inventaireBalises, resolveVariables } from "./context";
import type { PieceEcrite, RunContext } from "./context";

/* ------------------------------------------------------------------ outillage */

function piece(
  position: number,
  kind: string,
  title: string,
  content: string,
  summary: string | null = null,
): PieceEcrite {
  return { position, kind, title, content, wordCount: content.split(/\s+/).length, summary };
}

function etape(key: string): RunPlanStep {
  const locale = key.split(":")[1];
  return {
    key,
    dependsOn: [],
    cost: 1,
    queue: "llm",
    mechanical: false,
    humanGate: false,
    ...(locale !== undefined && /^[a-z]+$/.test(locale) ? { locale } : {}),
  } as RunPlanStep;
}

/** Contexte minimal : UNIQUEMENT ce que les résolveurs de traduction touchent. */
function ctxTraduction(input: {
  stepKey: string;
  piecesSource?: readonly PieceEcrite[];
  pieces?: readonly PieceEcrite[];
  outputs?: ReadonlyMap<string, unknown>;
}): RunContext {
  return {
    step: etape(input.stepKey),
    piecesSource: input.piecesSource ?? [],
    pieces: input.pieces ?? [],
    outputs: input.outputs ?? new Map<string, unknown>(),
  } as unknown as RunContext;
}

/* ================================ l'inventaire des balises (l'arme du post-T2) */

describe("inventaireBalises — les balises NICHÉES comptent, et dans l'ordre (docs/12 §1.2)", () => {
  it("descend DANS les enfants d'un encadré : fig et lexique nichés sont inventoriés, après leur encadré", () => {
    // Si l'inventaire s'arrêtait au premier niveau, une figure posée dans un encadré
    // pourrait disparaître de la traduction SANS que la vérification post-T2 le voie —
    // l'inventaire est la seule vérité qu'elle compare.
    const inventaire = inventaireBalises([
      {
        title: "Chapitre 1",
        content:
          "Avant. {{encadre:exemple}}Un exemple : {{fig:schema-regle-3-2-1}} " +
          "et {{lexique:sauvegarde}}.{{/encadre}} Après.",
      },
    ]);
    expect(inventaire).toEqual([
      { piece: "Chapitre 1", kind: "encadre:exemple", value: "" },
      { piece: "Chapitre 1", kind: "fig", value: "schema-regle-3-2-1" },
      { piece: "Chapitre 1", kind: "lexique", value: "sauvegarde" },
    ]);
  });

  it("inventorie un {{aretenir}} IMBRIQUÉ dans un encadré, parent d'abord", () => {
    const inventaire = inventaireBalises([
      {
        title: "Chapitre 2",
        content: "{{encadre:attention}}{{aretenir}}Trois copies.{{/aretenir}}{{/encadre}}",
      },
    ]);
    expect(inventaire.map((balise) => balise.kind)).toEqual(["encadre:attention", "aretenir"]);
  });

  it("distingue {{encadre:action}} de {{action}} — deux kinds, pas un", () => {
    // « action » est à la fois un TYPE d'encadré et une balise bloc autonome (parser.ts).
    // Si l'inventaire les confondait, une traduction qui transforme l'un en l'autre
    // passerait la vérification post-T2 avec un contenu structurellement différent.
    const inventaire = inventaireBalises([
      {
        title: "Chapitre 3",
        content: "{{encadre:action}}Faites-le.{{/encadre}} {{action}}Maintenant.{{/action}}",
      },
    ]);
    expect(inventaire.map((balise) => balise.kind)).toEqual(["encadre:action", "action"]);
  });

  it("garde l'ordre d'APPARITION sur un chapitre mélangé — c'est l'ordre que le post-T2 compare", () => {
    const inventaire = inventaireBalises([
      {
        title: "Chapitre 4",
        content:
          "Un. {{fig:a}} Deux. {{aretenir}}Trois {{lexique:terme}} quatre.{{/aretenir}} " +
          "Cinq. {{fig:b}}",
      },
    ]);
    expect(inventaire.map((balise) => `${balise.kind}:${balise.value}`)).toEqual([
      "fig:a",
      "aretenir:",
      "lexique:terme",
      "fig:b",
    ]);
  });
});

/* ====================================== la pièce source désignée par la clé T2 */

const SOURCES_FR: PieceEcrite[] = [
  piece(0, "preambule", "Préambule", "Le préambule français."),
  piece(1, "introduction", "Introduction", "L'introduction française."),
  piece(2, "chapitre", "Chapitre 1 — Les deux disques", "Je garde mes photos sur deux disques."),
  piece(3, "chapitre", "Chapitre 2 — La copie distante", "La copie distante dort ailleurs."),
  piece(4, "conclusion", "Conclusion", "La conclusion française."),
];

describe("pieceSourcePourTraduction — la clé désigne UNE pièce, jamais une autre", () => {
  it("DÉFAUT TROUVÉ : `T2:en:chapitre:0` sert l'INTRODUCTION comme chapitre source au lieu de refuser", () => {
    // context.ts:516-527 : la pièce est retrouvée par POSITION (`POSITION_CHAPITRE_1 + i - 1`)
    // avec un `find` SANS filtre sur `kind`. Pour i = 0, la position vaut 1 — l'introduction.
    // Le résolveur, qui promet pourtant « Le chapitre source N n'existe pas en français :
    // rien à traduire », rend le texte de l'introduction comme s'il était le chapitre 0, en
    // silence. Même motif à l'autre bord : `chapitre:n+1` servirait la CONCLUSION.
    // `persist.ts:82-87` (`pieceSourceDeTraduction`) partage exactement le même défaut.
    // Le plan ne génère jamais ces clés aujourd'hui — défense en profondeur, mineur — mais
    // le `find` doit filtrer `kind === "chapitre"` pour que le message d'erreur dise vrai.
    const ctx = ctxTraduction({ stepKey: "T2:en:chapitre:0", piecesSource: SOURCES_FR });
    expect(() => resolveVariables(["sourceChapter"], ctx)).toThrow(BookForgeError);
  });

  it("refuse un chapitre AU-DELÀ du manuscrit (`chapitre:9`) en nommant le chapitre", () => {
    const ctx = ctxTraduction({ stepKey: "T2:en:chapitre:9", piecesSource: SOURCES_FR });
    expect(() => resolveVariables(["sourceChapter"], ctx)).toThrow(/chapitre source 9/i);
  });

  it("refuse `T2:en:piece:kind-inexistant` en nommant le kind", () => {
    const ctx = ctxTraduction({ stepKey: "T2:en:piece:kind-inexistant", piecesSource: SOURCES_FR });
    expect(() => resolveVariables(["sourceChapter"], ctx)).toThrow(/kind-inexistant/);
  });

  it("refuse une clé T2 qui ne désigne AUCUNE pièce (`T2:en` nu)", () => {
    const ctx = ctxTraduction({ stepKey: "T2:en", piecesSource: SOURCES_FR });
    expect(() => resolveVariables(["sourceChapter"], ctx)).toThrow(/n'en désigne aucune/);
  });

  it("tolère une locale à TROIS lettres (`T2:eng:chapitre:1`) — la regex `[a-z]+` ne valide pas la locale", () => {
    // Constaté, non échoué : la locale de la clé n'est pas confrontée à `localeSchema` ici.
    // Le plan ne génère que des locales à deux lettres validées au lancement — mais toute
    // clé forgée `T2:<n'importe quoi en minuscules>:chapitre:1` résout le chapitre 1. La
    // défense réelle est en amont (launchOptionsSchema) ; noté pour mémoire.
    const ctx = ctxTraduction({ stepKey: "T2:eng:chapitre:1", piecesSource: SOURCES_FR });
    const valeurs = resolveVariables(["sourceChapter"], ctx);
    expect(valeurs["sourceChapter"]).toBe("Je garde mes photos sur deux disques.");
  });

  it("retrouve une pièce par kind (`T2:en:piece:conclusion`) et fournit son inventaire de balises", () => {
    const ctx = ctxTraduction({ stepKey: "T2:en:piece:conclusion", piecesSource: SOURCES_FR });
    const valeurs = resolveVariables(["sourceChapter", "sourceTags"], ctx);
    expect(valeurs["sourceChapter"]).toBe("La conclusion française.");
    expect(JSON.parse(valeurs["sourceTags"] ?? "null")).toEqual([]);
  });
});

/* ============================================= la bible T1 et la continuité EN */

describe("bibleDeTraduction — T1 absent n'est jamais inventé", () => {
  it("lève ILLEGAL_TRANSITION en nommant `T1:en` quand la bible n'a pas été produite", () => {
    const ctx = ctxTraduction({ stepKey: "T2:en:chapitre:1", piecesSource: SOURCES_FR });
    expect(() => resolveVariables(["translationBible"], ctx)).toThrow(/T1:en/);
  });

  it("styleGuideEn : sans champ `styleGuideEn`, la bible ENTIÈRE part au modèle — repli silencieux documenté", () => {
    // context.ts:372-375 : `bible.styleGuideEn ?? bible`. Une bible T1 qui a renommé ou
    // oublié le champ n'échoue pas : tout l'objet est injecté à la place du guide de voix.
    // Le schéma de sortie de T1 est censé garantir le champ — le repli ne se déclenche
    // que sur des données héritées ou rejouées. Constaté et épinglé, pas échoué.
    const bible = { glossary: [{ source: "sauvegarde", target: "backup" }] };
    const ctx = ctxTraduction({
      stepKey: "T2:en:chapitre:1",
      piecesSource: SOURCES_FR,
      outputs: new Map([["T1:en", bible]]),
    });
    const valeurs = resolveVariables(["styleGuideEn"], ctx);
    expect(JSON.parse(valeurs["styleGuideEn"] ?? "null")).toEqual(bible);
  });
});

describe("resumesPrecedentsEnTraduction — la continuité EN doit dire la vérité", () => {
  it("DÉFAUT TROUVÉ : pour le chapitre 3, la variable jure « NONE — this is the first chapter. »", () => {
    // Trois faits se combinent en un mensonge structurel :
    //  1. plan.ts:533-541 — TOUTES les étapes `T2:en:chapitre:i` ne dépendent QUE de
    //     `T1:en` : les chapitres se traduisent en PARALLÈLE. Au moment où le chapitre 3
    //     se traduit, les chapitres EN 1-2 n'existent généralement pas encore ;
    //  2. context.ts:572-584 — le résolveur lit `ctx.pieces` (le manuscrit EN en
    //     construction) et, ne trouvant rien, rend « NONE — this is the first chapter. » ;
    //  3. persist.ts:625-637 — T2 persiste `summary: null` : même traduits, les chapitres
    //     EN n'ont JAMAIS de résumé — la variable ne peut porter que des `summary: null`.
    // Le gabarit T2 injecte cette valeur comme « Ce que le lectorat anglophone a déjà lu,
    // pour la continuité » : le modèle du chapitre 3 reçoit l'affirmation FAUSSE qu'il
    // ouvre le livre. Attendu : « summaries not yet available » (ou une vraie dépendance
    // séquentielle), jamais « first chapter » pour un chapitre qui ne l'est pas.
    const ctx = ctxTraduction({ stepKey: "T2:en:chapitre:3", pieces: [] });
    const valeurs = resolveVariables(["previousSummariesEn"], ctx);
    expect(valeurs["previousSummariesEn"]).not.toBe("NONE — this is the first chapter.");
  });

  it("rend « NONE » à bon droit pour le PREMIER chapitre", () => {
    const ctx = ctxTraduction({ stepKey: "T2:en:chapitre:1", pieces: [] });
    expect(resolveVariables(["previousSummariesEn"], ctx)["previousSummariesEn"]).toBe(
      "NONE — this is the first chapter.",
    );
  });

  it("rend « SANS OBJET » pour une pièce hors chapitres (`T2:en:piece:conclusion`)", () => {
    const ctx = ctxTraduction({ stepKey: "T2:en:piece:conclusion", pieces: [] });
    expect(resolveVariables(["previousSummariesEn"], ctx)["previousSummariesEn"]).toContain(
      "SANS OBJET",
    );
  });

  it("ne compte que les chapitres EN STRICTEMENT ANTÉRIEURS au chapitre courant", () => {
    const piecesEn = [
      piece(1, "introduction", "Introduction", "The English introduction."),
      piece(2, "chapitre", "Chapter One", "Two disks.", "Two disks, one habit."),
      piece(3, "chapitre", "Chapter Two", "The remote copy.", "The remote copy sleeps."),
      piece(4, "chapitre", "Chapter Three", "The habit.", "The weekly habit."),
    ];
    const ctx = ctxTraduction({ stepKey: "T2:en:chapitre:3", pieces: piecesEn });
    const valeurs = JSON.parse(
      resolveVariables(["previousSummariesEn"], ctx)["previousSummariesEn"] ?? "null",
    ) as { englishTitle: string; sourceSummaryFr: string }[];
    // Ni l'introduction (hors chapitres), ni le chapitre 3 lui-même.
    expect(valeurs.map((entree) => entree.englishTitle)).toEqual(["Chapter One", "Chapter Two"]);
    // Le résumé de continuité vient de E4 et est FRANÇAIS : le champ le NOMME plutôt que
    // de faire passer du français pour de l'anglais (correction B3, D-031).
    expect(valeurs.every((entree) => typeof entree.sourceSummaryFr === "string")).toBe(true);
  });
});
