/**
 * LES PLANS DE RUNS PARTIELS (docs/15 §1).
 *
 * « Toute mise à jour est un run partiel du même pipeline — même machine à états, même
 * Tribunal, même fabrication. » Ces plans ne sont donc PAS d'autres plans : ce sont des
 * sous-ensembles du plan complet. Écrire un second constructeur à côté du vrai produirait
 * une topologie que rien ne vérifie, alors que c'est le plan de production qu'on exécute.
 *
 * **Le sens de la fermeture, et c'est tout le sujet.** L'intuition dit « prendre l'étape à
 * refaire et ses dépendances » — c'est le mauvais sens. Les dépendances d'un chapitre à
 * réécrire (la stratégie, la recherche, la bible) ont DÉJÀ produit leurs artefacts : les
 * remettre au plan, c'est repayer tout le livre pour un chapitre. Ce qui doit être refait,
 * ce sont les DESCENDANTS : ce qui a été construit à partir de ce qui change. Un chapitre
 * réécrit invalide son jugement, l'assemblage, la fabrication ; il n'invalide pas la
 * recherche qui l'a nourri.
 *
 * C'est ce qui rend vraie la promesse chiffrée de docs/15 §2 : « une mise à jour d'un
 * chapitre sur douze ne coûte qu'un douzième du quota ».
 */

import { BookForgeError } from "../errors";
import type { MoldConfig } from "../schemas/mold";
import type { LaunchOptions } from "../schemas/launch";
import type { RunKind, RunPlan, RunPlanStep, RunScope } from "../schemas/pipeline";
import { runPlanSchema } from "../schemas/pipeline";
import { buildRunPlan } from "./plan";
import { validatePlan } from "./dag";

export interface BuildUpdateRunPlanInput {
  options: LaunchOptions;
  mold: MoldConfig;
  kind: RunKind;
  scope?: Partial<RunScope>;
}

/**
 * La chaîne de LIVRAISON : ce qu'il faut refaire pour qu'un fichier sorte, quelle que soit
 * la mise à jour. Elle est ajoutée aux RACINES et non laissée aux descendants : depuis que
 * les arêtes d'ordonnancement ne propagent plus, la fabrication n'est plus atteignable
 * depuis un chapitre — elle dépend des visuels rendus, que la mise à jour ne refait pas.
 */
function livraison(plan: RunPlan): string[] {
  return plan.steps
    .filter(
      (etape) =>
        etape.key.startsWith("FABRICATION:") ||
        etape.key.startsWith("KIT-KDP:") ||
        etape.key.startsWith("PAQUET-WEB:") ||
        etape.key === "CHECKPOINT-FINAL",
    )
    .map((etape) => etape.key);
}

/** Les étapes-PORTES : elles ordonnancent le plan, elles ne produisent rien qu'on consomme. */
const PORTES = new Set(["DOUBLE-JURY", "CONTROLE-MARQUE", "TRIBUNAL:pieces", "REJUGEMENT-DIFF"]);

/**
 * Cette arête porte-t-elle une DONNÉE, ou seulement un ORDRE ?
 *
 * C'est la question qui décide du coût d'une mise à jour, et je m'étais trompé dessus. Le
 * DAG mêle deux natures d'arêtes que rien ne distinguait :
 *
 * - **les arêtes de donnée** : `E3:chapitre:3 → E4:chapitre:3` — le résumé se calcule SUR
 *   le texte. Réécrire le texte oblige à refaire le résumé.
 * - **les arêtes d'ORDRE** : `TRIBUNAL:chapitre:3 → E2:chapitre:4` n'existe que pour que
 *   les chapitres s'écrivent dans l'ordre (« le chapitre suivant part du chapitre JUGÉ »),
 *   et `DOUBLE-JURY → I2:visuel:N` pour que les visuels attendent la validation du texte.
 *   Aucune donnée ne les traverse.
 *
 * Propager les descendants à travers les arêtes d'ordre faisait réécrire TOUS LES CHAPITRES
 * SUIVANTS et régénérer LES VINGT ET UN VISUELS pour une correction sur un chapitre :
 * 65 % du quota d'un livre entier, mesuré, là où docs/15 §2 promet « un douzième ». La
 * promesse était fausse, et mon test ne le voyait pas parce qu'il vérifiait l'absence du
 * chapitre 2 — un ASCENDANT, absent par construction — au lieu du chapitre 4.
 *
 * docs/15 §1 décrit d'ailleurs le bon comportement mot pour mot : « réécriture ciblée →
 * juges sur diff → **passes globales allégées** → re-fabrication ». Les chapitres voisins
 * ne sont pas réécrits ; c'est l'harmonisation globale qui rattrape la continuité.
 */
function porteUneDonnee(depuis: string, vers: string): boolean {
  // La chaîne séquentielle des chapitres : le jugement du chapitre i n'est une entrée du
  // chapitre j que lorsqu'il s'agit du même chapitre.
  const jugementDe = /^TRIBUNAL:chapitre:(\d+)$/.exec(depuis);
  const ouvertureDe = /^E2:chapitre:(\d+)$/.exec(vers);
  if (jugementDe !== null && ouvertureDe !== null && jugementDe[1] !== ouvertureDe[1]) {
    return false;
  }
  // Les visuels sont conçus depuis la charte et la bible (I1, A5), pas depuis le texte
  // jugé : les portes ne font que retenir leur départ.
  if (PORTES.has(depuis) && /^(I2:visuel:\d+|I3|I4)$/.test(vers)) return false;
  return true;
}

/** Une étape appartient-elle à la chaîne de traduction d'une langue autre que le français ? */
function estTraduction(key: string): boolean {
  return (
    /^T[1-4]:/.test(key) ||
    /^TRIBUNAL:(?!pieces)[a-z]{2}$/.test(key) ||
    /^(FABRICATION|KIT-KDP|PAQUET-WEB):(?!fr)[a-z]{2}/.test(key)
  );
}

/** Les étapes qui appellent le modèle — celles qui coûtent du quota. */
function estLlm(etape: RunPlanStep): boolean {
  return etape.queue === "llm";
}

/**
 * Les étapes qu'un `kind` demande de RELANCER (les RACINES du run partiel).
 *
 * Rendues séparément pour être testables et lisibles : c'est la seule table de
 * correspondance entre le menu « Mettre à jour » de docs/15 §1 et la topologie du DAG.
 */
export function etapesCibles(plan: RunPlan, kind: RunKind, scope: Partial<RunScope>): string[] {
  const cles = new Set(plan.steps.map((etape) => etape.key));
  const exiger = (candidates: string[], quoi: string): string[] => {
    const manquantes = candidates.filter((cle) => !cles.has(cle));
    if (manquantes.length > 0) {
      throw new BookForgeError(
        "ILLEGAL_TRANSITION",
        `${quoi} : étape absente du plan de ce livre — ${manquantes.join(", ")}.`,
        { kind, manquantes },
      );
    }
    return candidates;
  };
  const parPrefixe = (...prefixes: string[]): string[] =>
    plan.steps
      .filter((etape) => prefixes.some((prefixe) => etape.key.startsWith(prefixe)))
      .map((etape) => etape.key);

  switch (kind) {
    case "full":
    case "new-edition-full":
      // « Re-run complet avec les gabarits de prompts actuels » : rien n'est retiré. Une
      // seconde édition amputée n'est pas une seconde édition.
      return plan.steps.map((etape) => etape.key);

    case "update-chapter": {
      const positions = scope.chapterPositions ?? [];
      if (positions.length === 0) {
        // Sans position, « mettre à jour un chapitre » relancerait le livre entier —
        // exactement le contraire de l'économie que docs/15 §2 promet.
        throw new BookForgeError(
          "ILLEGAL_TRANSITION",
          "Une mise à jour de chapitre doit nommer au moins un chapitre.",
          { kind },
        );
      }
      return [
        ...exiger(
          positions.map((position) => `E3:chapitre:${position}`),
          "Mise à jour de chapitre",
        ),
        ...livraison(plan),
      ];
    }

    case "update-visuals": {
      // Les visuels sont numérotés dans le plan (`I2:visuel:N`) alors que le périmètre
      // nomme des `figKey` : la correspondance vit en base, pas dans le DAG. On relance
      // donc tous les rendus, et l'idempotence par `inputHash` fait que seuls ceux dont
      // l'entrée a changé repaieront réellement (docs/04).
      const rendus = parPrefixe("I2:visuel:");
      if (rendus.length === 0) {
        throw new BookForgeError(
          "ILLEGAL_TRANSITION",
          "Ce livre ne planifie aucun visuel : il n'y a rien à régénérer.",
          { kind, figKeys: scope.figKeys ?? [] },
        );
      }
      return [...rendus, ...livraison(plan)];
    }

    case "retest-artifacts": {
      // Le banc d'essai complet — le livre imprime son rapport de test (annexe 99 L.4).
      const banc = plan.steps.filter((etape) => etape.key === "BANC-ESSAI");
      if (banc.length === 0) {
        throw new BookForgeError(
          "ILLEGAL_TRANSITION",
          "Ce livre ne porte pas d'artefacts testables : le banc d'essai n'est pas à son plan.",
          { kind },
        );
      }
      return [...banc.map((etape) => etape.key), ...livraison(plan)];
    }

    case "refresh-facts":
      // R2 extrait les faits, R3 les recoupe : re-vérifier, c'est rejouer ces deux-là et
      // laisser les réécritures ciblées suivre par les descendants.
      return [...exiger(["R2", "R3"], "Rafraîchissement des faits"), ...livraison(plan)];

    case "translate-sync": {
      const demandees = (scope.locales ?? []).filter((locale) => locale !== "fr");
      const locales = demandees.length > 0 ? demandees : languesTraduites(plan);
      const cibles = locales.map((locale) => `T1:${locale}`);
      if (cibles.length === 0) {
        throw new BookForgeError(
          "ILLEGAL_TRANSITION",
          "Ce livre n'a aucune langue à resynchroniser : la traduction n'est pas à son plan.",
          { kind },
        );
      }
      return exiger(cibles, "Resynchronisation de la traduction");
    }

    case "refabricate":
      // « 2 minutes, zéro LLM » : la fabrication et ce qui la suit, rien d'autre.
      return livraison(plan);
  }
}

/** Les langues traduites que le plan porte réellement, déduites de ses étapes. */
function languesTraduites(plan: RunPlan): string[] {
  const locales = new Set<string>();
  for (const etape of plan.steps) {
    const trouve = /^T1:([a-z]{2})$/.exec(etape.key);
    if (trouve?.[1] !== undefined) locales.add(trouve[1]);
  }
  return [...locales];
}

/**
 * Construit le plan d'un run de mise à jour (docs/15 §1).
 *
 * Le plan complet est construit d'abord, puis restreint aux racines et à leurs DESCENDANTS.
 * Les dépendances qui sortent du sous-ensemble sont retirées : leurs artefacts existent
 * déjà en base, et les garder ferait attendre le run après des étapes qu'il n'exécute pas.
 */
export function buildUpdateRunPlan(input: BuildUpdateRunPlanInput): RunPlan {
  const complet = buildRunPlan({ options: input.options, mold: input.mold });
  if (input.kind === "full" || input.kind === "new-edition-full") return complet;

  const racines = etapesCibles(complet, input.kind, input.scope ?? {});

  // Descendants : ce qui a été construit À PARTIR de ce qui change, et doit donc être refait.
  // Seules les arêtes de DONNÉE propagent (voir `porteUneDonnee`).
  const enfants = new Map<string, string[]>();
  for (const etape of complet.steps) {
    for (const dependance of etape.dependsOn) {
      if (!porteUneDonnee(dependance, etape.key)) continue;
      enfants.set(dependance, [...(enfants.get(dependance) ?? []), etape.key]);
    }
  }
  const retenues = new Set<string>();
  const monter = (key: string): void => {
    if (retenues.has(key)) return;
    retenues.add(key);
    for (const enfant of enfants.get(key) ?? []) monter(enfant);
  };
  for (const racine of racines) monter(racine);

  /**
   * Les exclusions par `kind`. Elles disent ce qu'une mise à jour NE fait pas :
   *
   * - une mise à jour FR ne retraduit pas — docs/15 §1 en fait un `kind` à part
   *   (`translate-sync`), déclenché « après toute mise à jour FR » ;
   * - une re-fabrication n'appelle jamais le modèle : c'est la promesse chiffrée
   *   « 2 minutes, zéro LLM », et sans cette coupe, la chaîne des descendants ramènerait
   *   les juges et le kit KDP.
   */
  const exclue = (etape: RunPlanStep): boolean => {
    if (input.kind === "refabricate") return estLlm(etape);
    if (input.kind === "update-chapter" || input.kind === "update-visuals") {
      return estTraduction(etape.key);
    }
    return false;
  };

  const gardees = new Set(
    complet.steps.filter((etape) => retenues.has(etape.key) && !exclue(etape)).map((e) => e.key),
  );

  const steps = complet.steps
    .filter((etape) => gardees.has(etape.key))
    .map((etape) => ({
      ...etape,
      // Une dépendance hors du sous-plan a déjà produit son artefact : la garder ferait
      // attendre le run après une étape qu'il n'exécutera jamais.
      dependsOn: etape.dependsOn.filter((dependance) => gardees.has(dependance)),
    }));

  const plan = runPlanSchema.parse({ ...complet, steps });
  // Le même validateur que le plan complet : un sous-plan aux dépendances trouées ferait un
  // run qui n'avance pas, sans erreur nulle part.
  validatePlan(plan.steps);
  return plan;
}
