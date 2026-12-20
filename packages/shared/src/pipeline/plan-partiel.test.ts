import { describe, expect, it } from "vitest";
import { buildRunPlan } from "./plan";
import {
  buildUpdateRunPlan,
  etapeDuVisuel,
  etapesCibles,
  type CorrespondanceVisuel,
} from "./plan-partiel";
import { launchOptionsSchema } from "../schemas/launch";
import { moldConfigSchema, moldStructureSchema } from "../schemas/mold";

/**
 * LES RUNS PARTIELS (docs/15 §1).
 *
 * Ce que ces plans décident n'est pas cosmétique : c'est le QUOTA. docs/15 §2 promet
 * qu'« une mise à jour d'un chapitre sur douze ne coûte qu'un douzième du quota ». Un plan
 * partiel trop large repaie ce qui n'a pas changé ; un plan trop étroit livre un livre
 * incohérent — la traduction qui pointe vers un chapitre disparu, la couverture composée
 * pour un autre nombre de pages. Les deux se testent AVANT d'être écrits (CLAUDE.md).
 */

/**
 * Le moule `essai` recopié, comme dans `plan.test.ts` : `packages/shared` ne dépend
 * d'aucun autre paquet BookForge (docs/02 §2), et importer les seeds inverserait la
 * dépendance.
 */
const MOULE = moldConfigSchema.parse({
  key: "essai",
  structure: moldStructureSchema.parse({
    items: [
      { kind: "preambule", presence: "required", targetWords: 500 },
      { kind: "introduction", presence: "required", targetWords: 900 },
      { kind: "chapitre", presence: "required" },
      { kind: "conclusion", presence: "required", targetWords: 800 },
      { kind: "essentiel", presence: "required", targetWords: 1_200 },
      { kind: "lexique", presence: "optional" },
    ],
  }),
  wordsPerChapter: { min: 2_200, max: 3_000 },
});
// Le défaut de langue est `["fr"]` (tâche 2.1) : ces plans testent la branche traduction.
const OPTIONS = launchOptionsSchema.parse({ title: "Un livre de test", locales: ["fr", "en"] });
const COMPLET = buildRunPlan({ options: OPTIONS, mold: MOULE });

/**
 * Le plan des visuels A5 de ce livre — la correspondance `figKey → étape`.
 *
 * Elle est fabriquée ici plutôt que lue : `packages/shared` ne touche pas la base, et c'est
 * précisément l'arbitrage de `buildUpdateRunPlan` (la correspondance ENTRE, la pureté
 * reste). L'ordre imite celui d'A5 — les schémas ne sont pas groupés, le graphique est au
 * milieu — parce que c'est l'ordre qui piège un comptage naïf : `I2:visuel:n` désigne le
 * n-ième SCHÉMA, pas le n-ième visuel.
 */
const A5: CorrespondanceVisuel[] = [
  { figKey: "schema-1", type: "schema" },
  { figKey: "graphe-couts", type: "chart" },
  ...Array.from({ length: COMPLET.visualCount - 1 }, (_, index) => ({
    figKey: `schema-${index + 2}`,
    type: "schema" as const,
  })),
  { figKey: "illu-1", type: "illustration" },
];

function planDe(
  kind: Parameters<typeof buildUpdateRunPlan>[0]["kind"],
  scope = {},
  visualPlan?: readonly CorrespondanceVisuel[],
) {
  return buildUpdateRunPlan({ options: OPTIONS, mold: MOULE, kind, scope, visualPlan });
}

/** Le COÛT LLM d'un plan — la seule grandeur que docs/15 §2 engage (voir plus bas). */
const coutLlm = (plan: ReturnType<typeof buildRunPlan>): number =>
  plan.steps.filter((etape) => etape.queue === "llm").reduce((total, e) => total + e.cost, 0);

describe("buildUpdateRunPlan — chaque `kind` de docs/15 §1", () => {
  it("update-chapter ne réécrit QUE les chapitres demandés", () => {
    const plan = planDe("update-chapter", { chapterPositions: [3] });
    const cles = plan.steps.map((etape) => etape.key);

    expect(cles).toContain("E3:chapitre:3");
    // Le chapitre 2 n'est pas réécrit : c'est là que vit l'économie promise.
    expect(cles).not.toContain("E3:chapitre:2");
    // Mais il est re-fabriqué : un EPUB ne se compose pas d'un seul chapitre.
    expect(cles.some((cle) => cle.startsWith("F"))).toBe(true);
    // Et le checkpoint reste bloquant : une mise à jour se valide comme une génération.
    expect(plan.steps.find((etape) => etape.key === "CHECKPOINT-FINAL")?.humanGate).toBe(true);
  });

  it("update-chapter compte les CHAPITRES, pas les pièces du livre", () => {
    // Le piège : `Chapter.position` compte les liminaires (0 = préambule, 1 = introduction,
    // 2 = premier chapitre), tandis que les clés du plan comptent les chapitres
    // (`E3:chapitre:1` = premier chapitre). Confondre les deux décale d'un rang : on
    // réécrit le chapitre voisin, on dépense le quota sur un texte que personne n'a
    // signalé, et le vrai défaut reste en place.
    const plan = planDe("update-chapter", { chapterPositions: [1] });
    expect(plan.steps.map((etape) => etape.key)).toContain("E3:chapitre:1");
    // Et le rang 0 n'existe pas : ce serait une pièce liminaire, pas un chapitre.
    expect(() => planDe("update-chapter", { chapterPositions: [0] })).toThrow();
  });

  /**
   * LE TEST QUI MANQUAIT, et son absence a coûté cher.
   *
   * L'ancien test vérifiait que le chapitre 2 n'était pas au plan quand on demandait le
   * 3 — un ASCENDANT, absent par construction dès que la fermeture va vers l'aval. Il ne
   * regardait jamais le chapitre 4, qui, lui, y était. Le test portait le nom « ne réécrit
   * QUE les chapitres demandés », il était vert, et le produit réécrivait tout le livre à
   * partir du chapitre demandé : 65 % du quota, là où docs/15 §2 promet un douzième.
   *
   * On mesure donc le COÛT, la seule grandeur que le dossier engage.
   */

  it("update-chapter ne touche NI aux chapitres voisins, NI aux visuels", () => {
    const plan = planDe("update-chapter", { chapterPositions: [2] });
    const cles = plan.steps.map((etape) => etape.key);

    expect(cles).toContain("E3:chapitre:2");
    // L'assertion qui manquait : le chapitre SUIVANT est en aval, et il ne doit pas être
    // réécrit. docs/15 §1 le dit — « passes globales allégées », pas réécriture en chaîne.
    expect(cles).not.toContain("E3:chapitre:3");
    expect(cles).not.toContain("E2:chapitre:3");
    // Les visuels sont conçus depuis la charte, pas depuis le texte jugé : les régénérer
    // pour une correction de texte, c'est repayer vingt et une conceptions pour rien.
    expect(cles.filter((cle) => cle.startsWith("I2:visuel:"))).toEqual([]);
    // Mais le livre se refabrique : un EPUB ne se compose pas d'un seul chapitre.
    expect(cles.some((cle) => cle.startsWith("FABRICATION:"))).toBe(true);
  });

  it("update-chapter d'UN chapitre coûte une fraction du run complet (docs/15 §2)", () => {
    const complet = coutLlm(COMPLET);
    const unChapitre = coutLlm(planDe("update-chapter", { chapterPositions: [2] }));
    // « Une mise à jour d'un chapitre sur douze ne coûte qu'un douzième du quota. » Le
    // douzième exact n'est pas atteignable — la re-fabrication et les passes globales
    // allégées coûtent quelque chose — mais l'ordre de grandeur, lui, est contractuel :
    // sous le quart d'un livre entier. Cette assertion échouait à 65 % avant la correction
    // des arêtes d'ordonnancement.
    expect(unChapitre).toBeLessThan(complet * 0.25);
    expect(unChapitre).toBeGreaterThan(0);
  });

  it("update-visuals ne réécrit aucun texte et coûte moins qu'un quart du livre", () => {
    const plan = planDe("update-visuals", { figKeys: ["schema-1"] }, A5);
    expect(plan.steps.map((etape) => etape.key).some((cle) => cle.startsWith("E3:"))).toBe(false);
    expect(coutLlm(plan)).toBeLessThan(coutLlm(COMPLET) * 0.25);
  });

  it("update-chapter refuse une position qui n'existe pas dans le plan", () => {
    // Une position forgée produirait un run qui n'avance pas, sans erreur nulle part.
    expect(() => planDe("update-chapter", { chapterPositions: [999] })).toThrow();
  });

  it("update-chapter sans position ne réécrit rien plutôt que tout", () => {
    // « Mettre à jour un chapitre » sans dire lequel relancerait le livre entier : le
    // contraire de l'économie que docs/15 §2 promet.
    expect(() => planDe("update-chapter", { chapterPositions: [] })).toThrow();
  });

  it("update-visuals régénère les figures demandées sans toucher au texte", () => {
    const plan = planDe("update-visuals", { figKeys: ["schema-1"] }, A5);
    const cles = plan.steps.map((etape) => etape.key);
    expect(cles.some((cle) => cle.startsWith("I2:visuel:"))).toBe(true);
    // Aucune écriture de chapitre : ce serait payer un chapitre pour changer une image.
    expect(cles.some((cle) => cle.startsWith("E3:"))).toBe(false);
  });

  /* ------------------------------------------------------------------------------------
   * LES TROIS CIBLAGES de docs/15 §1. Ils étaient PROMIS par le dossier, AVOUÉS à l'écran,
   * et le plan ne les tenait pas : désigner une figure coûtait le prix des vingt et une,
   * resynchroniser la traduction retraduisait le livre entier, rafraîchir les faits refaisait
   * la recherche initiale. Chacun se mesure ici en COÛT, pas en présence — un plan qui
   * contient bien l'étape demandée ET vingt de plus est vert et ruineux.
   * ---------------------------------------------------------------------------------- */

  it("update-visuals sur UNE figure ne reconçoit pas les vingt autres", () => {
    const toutes = planDe("update-visuals", {}, A5);
    const une = planDe("update-visuals", { figKeys: ["schema-3"] }, A5);

    // La mesure : ce que coûte une figure sur vingt et une doit être une FRACTION de ce que
    // coûtent les vingt et une. Avant le lot 9, les deux plans étaient identiques —
    // 19,8 points de quota dans les deux cas, soit 7,5 % du livre pour une seule image.
    // RE-MESURE après DT-20 (2026-08-09) : une figure vaut toujours **3,8 points** (1,2 % du
    // livre), le rafraîchissement complet passe à **61,8 points** (19,0 %) — il reconçoit
    // désormais les graphiques et les illustrations, qu'il laissait derrière lui. L'écart
    // entre cibler et tout reprendre est donc SEIZE fois, contre cinq auparavant.
    expect(coutLlm(une)).toBeLessThan(coutLlm(toutes) / 4);

    const cles = une.steps.map((etape) => etape.key);
    // `schema-3` est le troisième SCHÉMA du plan A5, et le quatrième visuel : la convention
    // compte les schémas (`visuelPlanifie`, worker), pas les entrées du plan.
    expect(cles).toContain("I2:visuel:3");
    expect(cles).toContain("RENDU:visuel:3");
    // Les VOISINS, seule assertion qui prouve quelque chose : le chapitre 4 du lot 9, mais
    // pour les images.
    expect(cles).not.toContain("I2:visuel:2");
    expect(cles).not.toContain("I2:visuel:4");
    expect(cles.filter((cle) => cle.startsWith("I2:visuel:"))).toEqual(["I2:visuel:3"]);
    // Le contrôle J11 reste, lui : une figure remplacée sans être regardée part en
    // fabrication telle quelle (docs/11 §1.4).
    expect(cles).toContain("I5");
  });

  it("update-visuals résout un GRAPHIQUE vers son créneau, jamais vers un schéma", () => {
    // Le piège de la numérotation : `graphe-couts` est le DEUXIÈME visuel du plan A5 mais
    // n'est pas un schéma. Le compter comme tel régénérerait `I2:visuel:2` — une autre
    // figure, dans un autre chapitre, sans que rien ne le signale.
    expect(etapeDuVisuel(A5, "graphe-couts")).toBe("I3:graphique:1");
    expect(etapeDuVisuel(A5, "schema-2")).toBe("I2:visuel:2");
    expect(etapeDuVisuel(A5, "illu-1")).toBe("I4:illustration:1");

    const cles = planDe("update-visuals", { figKeys: ["graphe-couts"] }, A5).steps.map(
      (etape) => etape.key,
    );
    expect(cles).toContain("I3:graphique:1");
    expect(cles).toContain("RENDU:graphique:1");
    expect(cles.filter((cle) => cle.startsWith("I2:visuel:"))).toEqual([]);
  });

  /**
   * DT-20 — LE SECOND GRAPHIQUE, celui qui n'existait pour personne.
   *
   * Ce test échoue mot pour mot sur la version d'avant : `etapeDuVisuel` y rendait
   * `undefined` pour tout graphique au-delà du premier, et le plan partiel REFUSAIT la
   * mise à jour (« le plan de run ne réserve qu'une seule étape pour son type »). Le refus
   * était honnête tant que l'étape n'existait pas ; maintenant elle existe.
   */
  it("update-visuals cible le DEUXIÈME graphique et la DEUXIÈME illustration (DT-20)", () => {
    const plusieurs: CorrespondanceVisuel[] = [
      ...A5,
      { figKey: "graphe-second", type: "chart" },
      { figKey: "illu-2", type: "illustration" },
    ];
    expect(etapeDuVisuel(plusieurs, "graphe-second")).toBe("I3:graphique:2");
    expect(etapeDuVisuel(plusieurs, "illu-2")).toBe("I4:illustration:2");

    const cles = planDe("update-visuals", { figKeys: ["graphe-second"] }, plusieurs).steps.map(
      (etape) => etape.key,
    );
    expect(cles).toContain("I3:graphique:2");
    expect(cles).toContain("RENDU:graphique:2");
    // Le VOISIN, seule assertion qui prouve le ciblage : régénérer le premier graphique à la
    // place du second est exactement le défaut que le refus d'avant évitait.
    expect(cles).not.toContain("I3:graphique:1");
    expect(cles).not.toContain("RENDU:graphique:1");
  });

  it("un rafraîchissement COMPLET des visuels reprend les trois familles (DT-20)", () => {
    const cles = planDe("update-visuals", {}, A5).steps.map((etape) => etape.key);
    // « Rafraîchir les visuels » qui ne reprendrait que les schémas laisserait graphiques et
    // illustrations à la charte d'avant — le défaut de DT-20, un cran plus loin.
    expect(cles.some((cle) => cle.startsWith("I2:visuel:"))).toBe(true);
    expect(cles.some((cle) => cle.startsWith("I3:graphique:"))).toBe(true);
    expect(cles.some((cle) => cle.startsWith("I4:illustration:"))).toBe(true);
    /**
     * ET LE PRIX, dit plutôt que découvert : mesuré le 2026-08-09 sur ce moule (21 visuels),
     * un rafraîchissement complet passe de **19,8 à 61,8 points de quota** — de 7,5 % à
     * **19,0 %** du livre entier (325,8 points). Ce n'est pas une régression : c'est ce que
     * coûte réellement de reconcevoir 21 schémas, 21 graphiques et 21 illustrations au lieu
     * des 21 schémas + 1 + 1 d'avant. Le ciblage par `figKeys` reste la voie normale — une
     * figure coûte 3,8 points (1,2 %).
     */
    expect(coutLlm(planDe("update-visuals", {}, A5))).toBeLessThan(coutLlm(COMPLET) * 0.2);
  });

  it("update-visuals REFUSE de deviner quand la correspondance manque ou ne dit rien", () => {
    // Sans le plan A5, la correspondance `figKey → I2:visuel:N` est inconnaissable. Le code
    // d'avant relançait alors TOUT en invoquant l'idempotence — un refus coûte zéro, un
    // élargissement silencieux coûte le livre.
    expect(() => planDe("update-visuals", { figKeys: ["schema-1"] })).toThrow(/plan des visuels/);
    // Une figure absente du plan A5 : la clé vient d'une case cochée postée, pas d'une
    // vérité. C'est désormais la SEULE cause de refus (DT-20 a supprimé l'autre).
    expect(() => planDe("update-visuals", { figKeys: ["schema-inconnu"] }, A5)).toThrow(
      /schema-inconnu/,
    );
  });

  it("refabricate ne contient AUCUN appel LLM — docs/15 §1 : « 2 minutes, zéro LLM »", () => {
    const plan = planDe("refabricate");
    const llm = plan.steps.filter((etape) => etape.queue === "llm");
    expect(llm.map((etape) => etape.key)).toEqual([]);
    expect(plan.steps.length).toBeGreaterThan(0);
  });

  /**
   * LA COUVERTURE DANS LA RE-FABRICATION — le premier cas d'usage nommé par docs/15 §1.
   *
   * « `refabricate` : fabrication seule (COUVERTURE CHANGÉE, thème, correction typo
   * manuelle) », et docs/11 §3 : « la re-fabrication ebook après changement de couverture
   * est un run partiel de 2 minutes ». Le plan ne portait pourtant que la chaîne de
   * livraison, qui LIT la couverture composée sans jamais la recomposer : un fond importé
   * ou une couleur changée ne serait jamais entré dans le fichier remis au lecteur.
   *
   * Ce test échoue sur la version d'avant : `livraison()` ne rend que `FABRICATION:*`,
   * `KIT-KDP:*`, `PAQUET-WEB:*` et `CHECKPOINT-FINAL`.
   */
  it("refabricate RECOMPOSE la couverture, et toujours sans un appel au modèle", () => {
    const plan = planDe("refabricate");
    const cles = plan.steps.map((etape) => etape.key);
    expect(cles).toContain("COUVERTURE");
    // `COUVERTURE` est une étape de RENDU : la recomposition ne coûte pas un point de quota,
    // et la promesse chiffrée tient. Mesuré : 0,0 point LLM.
    expect(coutLlm(plan)).toBe(0);
    expect(plan.steps.find((etape) => etape.key === "COUVERTURE")?.queue).toBe("render");
    // I6 (la CONCEPTION des directions) reste dehors : recomposer n'est pas reconcevoir.
    expect(cles).not.toContain("I6");
    // J11-COUVERTURE est sur la file `llm` : la coupe l'écarte, et le geste qui lance ce
    // plan porte la réserve (apps/worker/src/commands.ts).
    expect(cles).not.toContain("J11-COUVERTURE");
    // La dépendance I6 est élaguée, sans quoi le run attendrait une étape qu'il n'exécute
    // jamais.
    expect(plan.steps.find((etape) => etape.key === "COUVERTURE")?.dependsOn).toEqual([]);
  });

  /**
   * LA FABRICATION ATTEND LA COUVERTURE — l'arête qui a disparu à la coupe (D-100).
   *
   * La fabrication ne dépendait que de `J11-COUVERTURE`. Dans un run complet l'ordre
   * tenait, le juge dépendant de la couverture ; mais un run partiel écarte la file
   * `llm`, et l'arête vers `COUVERTURE` partait avec le juge. Les deux étapes devenaient
   * des racines parallèles : selon laquelle finissait la première, l'EPUB embarquait la
   * couverture PRÉCÉDENTE ou AUCUNE. Mesuré sur le livre pilote — un EPUB français sans
   * une seule image de couverture, qu'epubcheck accepte sans un mot.
   */
  it("refabricate : la fabrication DÉPEND de la couverture, une fois le juge coupé", () => {
    const plan = planDe("refabricate");
    const fabrication = plan.steps.find((etape) => etape.key === "FABRICATION:fr:ebook");
    expect(fabrication).toBeDefined();
    expect(fabrication?.dependsOn).toContain("COUVERTURE");
    // Et l'ordre est réellement exécutable : la couverture n'attend rien, la fabrication
    // l'attend. Un cycle ou une arête pendante rendrait le run insoluble.
    expect(plan.steps.find((etape) => etape.key === "COUVERTURE")?.dependsOn).toEqual([]);
  });

  /**
   * Le même contrat sur une langue TRADUITE : la fabrication anglaise attend la couverture
   * ANGLAISE, jamais celle du livre — c'est ce qui évite un EPUB anglais sous couverture
   * française (D-100).
   */
  it("refabricate bilingue : chaque langue attend SA couverture", () => {
    const plan = planDe("refabricate", { locales: ["en"] });
    const cles = plan.steps.map((etape) => etape.key);
    expect(cles).toContain("COUVERTURE:en");
    expect(plan.steps.find((e) => e.key === "FABRICATION:en:ebook")?.dependsOn).toContain(
      "COUVERTURE:en",
    );
    // Toujours zéro appel au modèle : composer n'est pas concevoir.
    expect(coutLlm(plan)).toBe(0);
  });

  it("translate-sync ciblé ne retraduit QUE les chapitres FR modifiés (docs/12 §2)", () => {
    const tout = planDe("translate-sync", { locales: ["en"] });
    const cible = planDe("translate-sync", { locales: ["en"], chapterPositions: [2] });

    // docs/12 §2, cité par docs/15 §1 : « l'outil calcule les chapitres FR modifiés et ne
    // retraduit QUE ceux-là ». Avant ce commit, `scope.chapterPositions` n'était jamais lu
    // pour ce `kind` : les deux plans coûtaient 27,5 points — le livre anglais entier.
    expect(coutLlm(cible)).toBeLessThan(coutLlm(tout) / 3);

    const cles = cible.steps.map((etape) => etape.key);
    expect(cles).toContain("T2:en:chapitre:2");
    // Les voisins : c'est là que vit l'économie, et c'est là qu'un test qui regarde
    // seulement « le chapitre 2 est-il là ? » ne prouve rien.
    expect(cles).not.toContain("T2:en:chapitre:1");
    expect(cles).not.toContain("T2:en:chapitre:3");
    // La bible de traduction n'est PAS refaite : le glossaire figé est ce qui donne au livre
    // EN son unité d'un bout à l'autre (docs/12 §1.1).
    expect(cles).not.toContain("T1:en");
    // Mais l'harmonisation et le Tribunal EN suivent — « T3 allégée → juges EN sur diff ».
    expect(cles).toContain("T3:en");
    expect(cles).toContain("TRIBUNAL:en");
    // Et pas une ligne de français n'est réécrite.
    expect(cles.some((cle) => cle.startsWith("E3:"))).toBe(false);
  });

  it("translate-sync SANS chapitre nommé retraduit bien tout le livre", () => {
    // Le revers du ciblage, et le vrai risque de la correction : la chaîne `T2 → T2` est
    // désormais une arête d'ORDRE, donc partir de la seule bible T1 ne ramènerait que le
    // premier chapitre. Une resynchronisation complète qui ne traduit qu'un chapitre sur
    // huit livrerait un livre anglais amputé, sans une erreur nulle part.
    const cles = planDe("translate-sync", { locales: ["en"] }).steps.map((etape) => etape.key);
    for (let chapitre = 1; chapitre <= COMPLET.chapterCount; chapitre += 1) {
      expect(cles, `chapitre ${chapitre} manquant`).toContain(`T2:en:chapitre:${chapitre}`);
    }
    expect(cles).toContain("T1:en");
    expect(cles).toContain("T2:en:piece:introduction");
  });

  it("translate-sync refuse un chapitre que le livre n'a pas", () => {
    // Une position forgée produirait un run qui n'avance pas : la clé `T2:en:chapitre:999`
    // n'existe dans aucun plan.
    expect(() => planDe("translate-sync", { locales: ["en"], chapterPositions: [999] })).toThrow();
  });

  it("translate-sync ne retraduit que les langues demandées", () => {
    const plan = planDe("translate-sync", { locales: ["en"] });
    const cles = plan.steps.map((etape) => etape.key);
    expect(cles.some((cle) => cle.startsWith("T1:en"))).toBe(true);
    // La traduction part du FR VALIDÉ : elle ne réécrit pas le français au passage.
    expect(cles.some((cle) => cle.startsWith("E3:"))).toBe(false);
  });

  it("new-edition-full rend le plan COMPLET, sans exception", () => {
    // « Re-run complet avec les gabarits actuels » : toute étape retirée serait une
    // seconde édition qui n'est pas une édition.
    const plan = planDe("new-edition-full");
    expect(plan.steps.map((etape) => etape.key)).toEqual(COMPLET.steps.map((etape) => etape.key));
  });

  it("refresh-facts vérifie les faits DU LIVRE au lieu de refaire la recherche initiale", () => {
    const plan = planDe("refresh-facts");
    const cles = plan.steps.map((etape) => etape.key);

    // W5 (`W5-verificateur-final-faits`) repasse le manuscrit COMPLET contre la base de
    // `Fact` et rend la « liste des faits périmés » de docs/15 §1. C'est la seule étape du
    // pipeline qui re-vérifie l'EXISTANT.
    expect(cles).toContain("W5");
    // R2 dépouille UNE page web pour en extraire des faits neufs, R3 les recoupe : ce sont
    // les gabarits de la recherche INITIALE. Les rejouer ne re-vérifiait rien — cela
    // refaisait la recherche, puis l'architecture, la voix, le premier chapitre et les
    // vingt et un visuels : 57,8 points, 22 % du quota d'un livre entier.
    expect(cles).not.toContain("R2");
    expect(cles).not.toContain("R3");
    expect(cles).not.toContain("A3");
    expect(cles).not.toContain("A4");
    expect(cles.filter((cle) => cle.startsWith("I2:visuel:"))).toEqual([]);
    // Le défaut le plus absurde du plan d'avant, et qu'aucune assertion ne voyait : le
    // chapitre 1 était réécrit — lui seul, parce qu'il est le seul à descendre de la voix
    // d'auteur sans passer par un jugement — et les sept autres non.
    expect(cles.some((cle) => cle.startsWith("E3:"))).toBe(false);

    // 0,05 → 0,12 le 2026-08-09 : la chaîne d'adaptation orale (U1 par pièce + U5) est
    // désormais dans l'aval de TOUT le manuscrit, et la fermeture la reprend. Ce n'est pas
    // gratuit et ce n'est pas neutre : ces points sont dépensés même quand W5 ne trouve
    // AUCUN fait périmé. Une fermeture plus fine (sauter la chaîne U quand aucune étape n'a
    // changé le texte) rendrait ces points ; elle se paiera d'une règle de fermeture à deux
    // régimes — à trancher séparément.
    //
    // RE-MESURE après DT-20 (2026-08-09) : le plan partiel est INCHANGÉ à 30,0 points — un
    // rafraîchissement de faits ne touche à aucun visuel. C'est le DÉNOMINATEUR qui bouge :
    // le plan complet passe de 285,8 à 325,8 points (les créneaux de graphique et
    // d'illustration, un par visuel), donc la part tombe de ~10,5 % à **9,2 %**. Le seuil
    // reste à 0,12 : le desserrer serait gratuit, le resserrer ferait de ce test une alarme
    // sur la taille du plan complet plutôt que sur le périmètre du run partiel.
    expect(coutLlm(plan)).toBeLessThan(coutLlm(COMPLET) * 0.12);
  });

  it("refresh-facts réécrit les chapitres NOMMÉS, et eux seuls", () => {
    // « → réécritures CIBLÉES » (docs/15 §1). Les chapitres sont ceux que l'appelant tire de
    // `Fact.usedIn` : le plan ne lit pas la base, il reçoit la liste.
    const plan = planDe("refresh-facts", { chapterPositions: [2] });
    const cles = plan.steps.map((etape) => etape.key);

    expect(cles).toContain("E3:chapitre:2");
    expect(cles).toContain("TRIBUNAL:chapitre:2");
    expect(cles).not.toContain("E3:chapitre:1");
    expect(cles).not.toContain("E3:chapitre:3");
    expect(cles).toContain("W5");
    // Toujours en dessous des 22 % d'avant, chapitre réécrit ET chaîne orale compris
    // (0,12 → 0,18 le 2026-08-09, même cause que ci-dessus : U1/U5 dans l'aval).
    // RE-MESURE après DT-20 : 47,0 points, inchangés — **14,4 %** du complet (contre ~16,4 %
    // avant, par le seul effet du dénominateur : 285,8 → 325,8 points).
    expect(coutLlm(plan)).toBeLessThan(coutLlm(COMPLET) * 0.18);
  });

  it("refresh-facts ne retraduit pas le livre : c'est un autre kind (docs/15 §1)", () => {
    // La fermeture de W5 atteint le contrôle de marque, donc `T1:en`, donc toute la chaîne
    // anglaise. Sans la coupe, corriger un chiffre français retraduirait le livre entier —
    // et refabriquer l'EPUB anglais sans en changer un mot livrerait une édition identique
    // à la précédente, portant toujours le chiffre périmé.
    const cles = planDe("refresh-facts", { chapterPositions: [2] }).steps.map((e) => e.key);
    expect(cles.filter((cle) => /^T[1-4]:/.test(cle))).toEqual([]);
    expect(cles.filter((cle) => cle.startsWith("FABRICATION:en"))).toEqual([]);
    expect(cles).toContain("FABRICATION:fr:ebook");
  });

  it("retest-artifacts cible son banc d'essai, ou refuse", () => {
    // Le banc d'essai n'est au plan que pour les moules qui portent des artefacts : le
    // moule « essai » n'en a pas, et le refuser explicitement vaut mieux qu'un run vide.
    expect(() => planDe("retest-artifacts")).toThrow();
  });

  it("tout plan partiel reste un plan VALIDE et strictement plus court que le complet", () => {
    for (const kind of [
      "update-chapter",
      "update-visuals",
      "refresh-facts",
      "translate-sync",
      "refabricate",
    ] as const) {
      const scope =
        kind === "update-chapter"
          ? { chapterPositions: [2] }
          : kind === "update-visuals"
            ? { figKeys: ["schema-1"] }
            : kind === "translate-sync"
              ? { locales: ["en" as const], chapterPositions: [2] }
              : { chapterPositions: [2] };
      const plan = planDe(kind, scope, A5);
      // Les dépendances sont intactes : le plan partiel passe le même validateur.
      const cles = new Set(plan.steps.map((etape) => etape.key));
      for (const etape of plan.steps) {
        for (const dependance of etape.dependsOn) {
          expect(cles.has(dependance), `${etape.key} dépend de ${dependance}, absent`).toBe(true);
        }
      }
      expect(plan.steps.length).toBeLessThan(COMPLET.steps.length);
      expect(plan.steps.length).toBeGreaterThan(0);
    }
  });
});

describe("etapesCibles — ce qu'un kind demande de RELANCER", () => {
  it("nomme des étapes qui existent réellement dans le plan complet", () => {
    const connues = new Set(COMPLET.steps.map((etape) => etape.key));
    for (const kind of ["update-visuals", "refresh-facts", "refabricate"] as const) {
      const cibles = etapesCibles(COMPLET, kind, {});
      expect(cibles.length, `aucune cible pour ${kind}`).toBeGreaterThan(0);
      for (const cible of cibles) {
        expect(connues.has(cible), `cible inconnue pour ${kind} : ${cible}`).toBe(true);
      }
    }

    // Le ciblage passe par la même porte : une figure résolue doit nommer une étape du plan,
    // pas une clé plausible. `I2:visuel:22` sur un livre qui en compte 21 partirait sans
    // rien exécuter.
    const ciblees = etapesCibles(COMPLET, "update-visuals", { figKeys: ["schema-2"] }, A5);
    expect(ciblees).toContain("I2:visuel:2");
    for (const cible of ciblees) expect(connues.has(cible)).toBe(true);
  });
});

describe("update-chapter et remarques (3.5-a)", () => {
  const remarque = {
    id: "r1",
    cible: "chapitre" as const,
    chapitre: 2,
    texte: "Ouvre sur une scène.",
    le: "2026-12-19T10:00:00.000Z",
  };

  it("sans remarque : le plan part de E3 comme avant", () => {
    const plan = planDe("update-chapter", { chapterPositions: [2] });
    const cles = plan.steps.map((e) => e.key);
    expect(cles).toContain("E3:chapitre:2");
    expect(cles).not.toContain("E2:chapitre:2");
  });

  it("avec une remarque : le plan part de E2 (sinon l'ouverture ne change pas)", () => {
    const plan = planDe("update-chapter", { chapterPositions: [2], remarques: [remarque] });
    const cles = plan.steps.map((e) => e.key);
    expect(cles).toContain("E2:chapitre:2");
    expect(cles).toContain("E3:chapitre:2");
    expect(cles).not.toContain("E2:chapitre:3");
  });

  it("une remarque sur un AUTRE chapitre ne déplace pas le départ", () => {
    const plan = planDe("update-chapter", {
      chapterPositions: [3],
      remarques: [remarque],
    });
    expect(plan.steps.map((e) => e.key)).not.toContain("E2:chapitre:3");
  });
});

describe("PR 47, second passage, point 2 : l'accord du début ne porte pas de donnée", () => {
  const AVEC = launchOptionsSchema.parse({
    title: "Un livre de test",
    locales: ["fr", "en"],
    checkpointTrial: true,
  });
  const planAvecOuSans = (kind: Parameters<typeof buildUpdateRunPlan>[0]["kind"], avec: boolean) =>
    buildUpdateRunPlan({
      options: avec ? AVEC : OPTIONS,
      mold: MOULE,
      kind,
      scope: { chapterPositions: [1] },
    });
  const sansDebut = (plan: ReturnType<typeof buildRunPlan>) =>
    plan.steps.map((e) => e.key).filter((cle) => cle !== "CHECKPOINT-DEBUT");

  for (const kind of ["update-chapter", "refresh-facts"] as const) {
    it(`${kind} sur le chapitre 1 : même plan avec et sans checkpointTrial, rien ne repaie le chapitre 2`, () => {
      const avec = planAvecOuSans(kind, true);
      const sans = planAvecOuSans(kind, false);
      expect(sansDebut(avec)).toEqual(sansDebut(sans));
      expect(avec.steps.map((e) => e.key)).not.toContain("E3:chapitre:2");
      // Aucune étape restante n'attend une étape absente du plan.
      const presentes = new Set(avec.steps.map((e) => e.key));
      for (const etape of avec.steps) {
        for (const dep of etape.dependsOn) expect(presentes.has(dep)).toBe(true);
      }
    });
  }
});
