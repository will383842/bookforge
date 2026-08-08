/**
 * Validateur de structure d'un chapitre (docs/09 §3) — « invariants vérifiés
 * MÉCANIQUEMENT, avant Tribunal ».
 *
 * Ces contrôles passent avant les juges pour une raison d'économie : faire juger par un
 * LLM un chapitre à qui il manque son « À retenir » consomme du quota pour apprendre ce
 * qu'une expression régulière sait dire gratuitement.
 *
 * La distinction erreur / avertissement est contractuelle : un terme de glossaire jamais
 * marqué est un AVERTISSEMENT (docs/09 §3, « → avertissement »), un `{{lexique:…}}` inconnu
 * est une ERREUR — le premier appauvrit le livre, le second produit un lien mort.
 */

import type { PivotNode } from "./parser";
import { pivotToPlainText, walkPivot } from "./parser";

export interface StructureIssue {
  code: string;
  message: string;
}

export interface StructureReport {
  ok: boolean;
  errors: StructureIssue[];
  warnings: StructureIssue[];
}

export interface ChapterStructureOptions {
  /** Termes réellement présents dans `GlossaryEntry`. */
  glossaryTerms?: readonly string[];
  /** `figKey` des `Asset` approuvés (docs/09 §3 : « avant fabrication »). */
  approvedFigKeys?: readonly string[];
  /** Bornes du nombre de puces de l'encadré « À retenir » (docs/09 §1 : 3 à 5). */
  aretenirBullets?: { min: number; max: number };
}

/** Puces d'un bloc : lignes commençant par `-`, `*` ou `1.` dans son texte. */
export function countBullets(nodes: readonly PivotNode[]): number {
  return pivotToPlainText(nodes)
    .split("\n")
    .filter((line) => /^\s*(?:[-*•]|\d+[.)])\s+\S/.test(line)).length;
}

/**
 * Contrôle un chapitre. Rend TOUS les défauts d'un coup : s'arrêter au premier obligerait
 * l'auteur — humain ou modèle — à autant d'allers-retours que de fautes.
 */
export function validateChapterStructure(
  nodes: readonly PivotNode[],
  options: ChapterStructureOptions = {},
): StructureReport {
  const errors: StructureIssue[] = [];
  const warnings: StructureIssue[] = [];

  // Le bloc « À retenir » est retenu SOUS SON TYPE ÉTROIT plutôt que dans un tableau de
  // `PivotNode` : cela évite un repli `? … : 0` que rien ne pourrait jamais exercer, et que
  // l'exigence de 100 % de couverture aurait signalé à juste titre.
  let aretenirNode: Extract<PivotNode, { type: "aretenir" }> | undefined;
  let aretenirCount = 0;
  const actions: PivotNode[] = [];
  const lexiqueTerms: string[] = [];
  const figKeys: string[] = [];

  walkPivot(nodes, (node) => {
    if (node.type === "aretenir") {
      aretenirCount += 1;
      aretenirNode ??= node;
    } else if (node.type === "action") actions.push(node);
    else if (node.type === "lexique") lexiqueTerms.push(node.term);
    else if (node.type === "fig") figKeys.push(node.figKey);
  });

  // --- « À retenir » : exactement un, avec 3 à 5 puces -------------------------------
  const bornes = options.aretenirBullets ?? { min: 3, max: 5 };
  if (aretenirCount > 1) {
    errors.push({
      code: "ARETENIR_MULTIPLE",
      message: `Le chapitre a ${aretenirCount} encadrés « À retenir » ; il en faut exactement un.`,
    });
  } else if (!aretenirNode) {
    errors.push({
      code: "ARETENIR_MANQUANT",
      message: "Le chapitre n'a pas d'encadré « À retenir » — invariant mécanique de docs/09 §3.",
    });
  } else {
    const bullets = countBullets(aretenirNode.children);
    if (bullets < bornes.min || bullets > bornes.max) {
      errors.push({
        code: "ARETENIR_PUCES",
        message: `L'encadré « À retenir » compte ${bullets} puce(s) ; docs/09 §1 en exige ${bornes.min} à ${bornes.max}.`,
      });
    }
  }

  // --- Pas d'action concret ---------------------------------------------------------
  if (actions.length === 0) {
    errors.push({
      code: "ACTION_MANQUANTE",
      message: "Le chapitre n'a aucun pas d'action `{{action}}` — docs/09 §3 en exige au moins un.",
    });
  }

  // --- Lexique : lien mort interdit, terme non marqué signalé ------------------------
  if (options.glossaryTerms) {
    const connus = new Set(options.glossaryTerms.map((term) => term.toLowerCase()));
    for (const term of lexiqueTerms) {
      if (!connus.has(term.toLowerCase())) {
        errors.push({
          code: "LEXIQUE_INCONNU",
          message: `Le terme « ${term} » est marqué {{lexique:…}} mais absent du glossaire : le lien serait mort.`,
        });
      }
    }
    const marques = new Set(lexiqueTerms.map((term) => term.toLowerCase()));
    for (const term of options.glossaryTerms) {
      if (!marques.has(term.toLowerCase())) {
        warnings.push({
          code: "LEXIQUE_NON_MARQUE",
          message: `Le terme de glossaire « ${term} » n'est marqué nulle part dans ce chapitre.`,
        });
      }
    }
  }

  // --- Visuels : tout `{{fig:…}}` doit être un asset approuvé -----------------------
  if (options.approvedFigKeys) {
    const approuves = new Set(options.approvedFigKeys);
    for (const figKey of figKeys) {
      if (!approuves.has(figKey)) {
        errors.push({
          code: "FIG_NON_APPROUVE",
          message: `Le visuel « ${figKey} » n'a pas d'asset approuvé : la fabrication produirait un trou.`,
        });
      }
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

/* ------------------------------------------- liminaires complets (docs/09 §3) */

/**
 * L'ORDRE CANONIQUE des liminaires (docs/09 §1). Les `kind` sont ceux que la fabrication
 * assemble ; le faux-titre et la page de titre sont composés par le générateur print et
 * n'ont pas de pièce en base — ils sont donc hors de ce contrôle, qui porte sur ce que
 * le pipeline PRODUIT.
 */
export const LIMINAIRES_ORDONNES = [
  "copyright",
  "message-aux-lecteurs",
  "avertissement",
  "resume",
] as const;

/**
 * « Liminaires complets : […] présents, dans cet ordre, et aucun ne manque. Un livre sans
 * page de copyright ne part pas en fabrication » (docs/09 §3).
 *
 * Cet invariant était le seul de la liste de docs/09 §3 à n'avoir aucun code. Les autres —
 * un `{{aretenir}}` par chapitre, les termes du lexique, les figures approuvées, la
 * discipline recto — sont vérifiés ; celui-ci ne l'était pas, et c'est le plus grossier :
 * un livre sans page de copyright n'est pas un livre mal fait, c'est un livre qu'on ne peut
 * pas publier.
 *
 * Le contrôle porte sur l'ORDRE autant que sur la présence. Un avertissement placé après le
 * résumé se lit après avoir donné envie — donc trop tard — et une page de copyright qui
 * dériverait ailleurs qu'en verso de la page de titre sortirait de la convention que
 * docs/09 §1 pose sans exception.
 *
 * `resume` est OPTIONNEL : docs/12 laisse l'édition anglaise sans résumé tant que le Bureau
 * du Buzz EN n'a pas produit le sien (D-031). Son absence n'est donc pas une erreur ; sa
 * mauvaise place, si.
 */
export function validateLiminaires(kinds: readonly string[]): StructureReport {
  const errors: StructureIssue[] = [];
  const warnings: StructureIssue[] = [];

  const obligatoires = LIMINAIRES_ORDONNES.filter((kind) => kind !== "resume");
  for (const attendu of obligatoires) {
    if (!kinds.includes(attendu)) {
      errors.push({
        code: "liminaire-manquant",
        message:
          `Liminaire manquant : « ${attendu} » (docs/09 §1 et §3). ` +
          (attendu === "copyright"
            ? "Un livre sans page de copyright ne part pas en fabrication."
            : "Les liminaires sont contractuels, pas décoratifs."),
      });
    }
  }
  if (!kinds.includes("resume")) {
    warnings.push({
      code: "resume-absent",
      message:
        "Aucun résumé intérieur (docs/09 §1, ligne 8) : normal pour une édition traduite " +
        "tant que le Bureau du Buzz EN n'a pas produit le sien (D-031), anormal en français.",
    });
  }

  // L'ordre, sur les seuls liminaires réellement présents : on ne reproche pas une place à
  // une pièce absente, on l'a déjà signalée au-dessus.
  const presents = LIMINAIRES_ORDONNES.filter((kind) => kinds.includes(kind));
  const rangs = presents.map((kind) => kinds.indexOf(kind));
  for (let i = 1; i < rangs.length; i += 1) {
    if ((rangs[i] ?? 0) < (rangs[i - 1] ?? 0)) {
      errors.push({
        code: "liminaire-hors-ordre",
        message:
          `Liminaire hors d'ordre : « ${presents[i]} » précède « ${presents[i - 1]} ». ` +
          `L'ordre de docs/09 §1 est ${LIMINAIRES_ORDONNES.join(" → ")}.`,
      });
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}
