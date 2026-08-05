/**
 * VÉRIF-PROMPTS — niveau 1, le linter mécanique (docs/07 §4).
 *
 * « Étape BLOQUANTE du DAG, juste après la compilation S2. […] Échec = blocage immédiat
 * avec message précis. »
 *
 * C'est une exigence utilisateur explicite, et son intérêt est économique autant que
 * qualitatif : chacun de ces défauts se paierait sinon en appels LLM ratés, sur les 57
 * prompts d'un livre. Une variable non résolue ou une section manquante se détecte
 * gratuitement ici ; découverte à l'exécution, elle coûte un chapitre.
 *
 * docs/16 §2 exige 100 % de couverture sur ce module.
 */

import type { CompiledPrompt } from "./compiler";
import { CONTRACT_SECTIONS, type PromptTemplate } from "./template";

export interface LintIssue {
  promptKey: string;
  code: string;
  message: string;
}

export interface LintReport {
  ok: boolean;
  errors: LintIssue[];
  warnings: LintIssue[];
}

export interface LintOptions {
  /** Schémas de sortie réellement disponibles (docs/07 §2). */
  knownSchemas?: readonly string[];
  /** Langue attendue du livre : `fr` ou `en` (docs/12). */
  language?: "fr" | "en";
  /** Interdits du moule, qui DOIVENT figurer dans le prompt compilé (docs/10). */
  moldForbidden?: readonly string[];
}

/**
 * Mots outils français très courants. Leur présence dans un prompt censé être anglais
 * trahit une consigne restée en français — docs/07 §4 : « cohérence langue ». On teste des
 * mots ENTIERS pour ne pas confondre « nous » et « nouseless ».
 */
const FRENCH_MARKERS = [
  "vous",
  "votre",
  "doit",
  "chapitre",
  "écris",
  "rédige",
  "réponds",
  "livre",
  "lecteur",
];

/** Mots outils anglais, symétriquement, pour un prompt censé être français. */
const ENGLISH_MARKERS = ["you must", "the reader", "write the", "chapter", "answer with"];

function has(content: string, needle: string): boolean {
  return new RegExp(`(?:^|[^\\p{L}])${escape(needle)}(?:[^\\p{L}]|$)`, "iu").test(content);
}

function escape(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Contrôle UN prompt compilé. Rend tous ses défauts : bloquer au premier obligerait à
 * autant de recompilations que de fautes, sur 57 prompts.
 */
export function lintPrompt(
  template: PromptTemplate,
  compiled: CompiledPrompt,
  options: LintOptions = {},
): LintIssue[] {
  const issues: LintIssue[] = [];
  const add = (code: string, message: string): void => {
    issues.push({ promptKey: template.key, code, message });
  };

  // 1. Aucune variable résiduelle — elle partirait telle quelle au modèle.
  if (compiled.unresolved.length > 0) {
    add(
      "VARIABLE_NON_RESOLUE",
      `Variables non résolues : ${compiled.unresolved.join(", ")}. Elles seraient envoyées telles quelles au modèle.`,
    );
  }

  // 2. Bornes de longueur du gabarit.
  const length = compiled.content.length;
  if (template.minChars !== undefined && length < template.minChars) {
    add(
      "TROP_COURT",
      `Prompt compilé de ${length} caractères, minimum ${template.minChars} : contexte probablement manquant.`,
    );
  }
  if (template.maxChars !== undefined && length > template.maxChars) {
    add(
      "TROP_LONG",
      `Prompt compilé de ${length} caractères, maximum ${template.maxChars} : risque de dilution des consignes.`,
    );
  }

  // 3. Schéma de sortie référencé existant.
  if (options.knownSchemas && !options.knownSchemas.includes(template.outputSchema)) {
    add(
      "SCHEMA_INCONNU",
      `Le schéma de sortie « ${template.outputSchema} » n'existe pas : la validation serait impossible.`,
    );
  }

  // 4. Sections obligatoires du contrat (docs/07 §2).
  //    Une édition manuelle n'y échappe pas : c'est justement quand on réécrit un prompt à
  //    la main qu'on oublie une section.
  for (const section of CONTRACT_SECTIONS) {
    if (!compiled.content.toUpperCase().includes(section)) {
      add("SECTION_MANQUANTE", `Section obligatoire « ${section} » absente du prompt compilé.`);
    }
  }

  // 5. Cohérence de langue. Les gabarits de TRADUCTION (famille T) sont bilingues par
  // NATURE : consignes françaises, matière anglaise injectée (bible, guide de voix,
  // résumés EN) — la règle tirerait dans les deux sens quelle que soit la langue
  // choisie. L'exemption est portée par la clé, pas par un drapeau oubliable (D-031).
  // `/^T\d-/` plutôt que `startsWith("T")` : la famille de traduction est T1..T4, et un
  // futur gabarit nommé « TEST-… » ou « TITRE-… » ne doit pas hériter de l'exemption par
  // accident (relecture lot 7, M4).
  const bilingueParNature = /^T\d-/.test(template.key);
  if (bilingueParNature) {
    // rien — les autres contrôles s'appliquent intégralement.
  } else if (options.language === "en") {
    const intrus = FRENCH_MARKERS.filter((word) => has(compiled.content, word));
    if (intrus.length > 0) {
      add(
        "LANGUE_INCOHERENTE",
        `Prompt anglais contenant des consignes françaises : ${intrus.join(", ")}.`,
      );
    }
  } else if (options.language === "fr") {
    // Frontières de mot, comme pour le français : un `includes` nu faisait détecter
    // « chapter » à l'intérieur du NOM DE VARIABLE `chapterBrief`, et bloquait un prompt
    // parfaitement français à cause de son propre contexte injecté.
    const intrus = ENGLISH_MARKERS.filter((phrase) => has(compiled.content, phrase));
    if (intrus.length > 0) {
      add(
        "LANGUE_INCOHERENTE",
        `Prompt français contenant des consignes anglaises : ${intrus.join(", ")}.`,
      );
    }
  }

  // 6. Interdits du moule réellement injectés (docs/10).
  for (const forbidden of options.moldForbidden ?? []) {
    if (!compiled.content.includes(forbidden)) {
      add(
        "INTERDIT_NON_INJECTE",
        `L'interdit du moule « ${forbidden} » n'apparaît pas dans le prompt : le modèle ne le connaîtra pas.`,
      );
    }
  }

  return issues;
}

/**
 * Contrôle l'ENSEMBLE des prompts compilés d'un livre. C'est la forme qu'appelle le DAG :
 * un rapport unique, bloquant, plutôt que 57 échecs successifs.
 */
export function lintPromptSet(
  entries: readonly { template: PromptTemplate; compiled: CompiledPrompt }[],
  options: LintOptions = {},
): LintReport {
  const errors: LintIssue[] = [];
  const warnings: LintIssue[] = [];

  for (const { template, compiled } of entries) {
    errors.push(...lintPrompt(template, compiled, options));
  }

  // Variables fournies mais jamais utilisées : le contrat a dérivé quelque part. C'est un
  // AVERTISSEMENT — le prompt reste exécutable, mais quelqu'un doit regarder.
  for (const { template, compiled } of entries) {
    if (compiled.unused.length > 0) {
      warnings.push({
        promptKey: template.key,
        code: "VARIABLE_INUTILISEE",
        message: `Variables fournies mais jamais utilisées : ${compiled.unused.join(", ")}.`,
      });
    }
  }

  // Clés en double : deux gabarits de même clé rendraient le référentiel de 57 faux, et le
  // `PromptSnapshot` du run ne saurait plus lequel il a figé.
  const seen = new Set<string>();
  for (const { template } of entries) {
    if (seen.has(template.key)) {
      errors.push({
        promptKey: template.key,
        code: "CLE_EN_DOUBLE",
        message: `La clé « ${template.key} » apparaît plusieurs fois dans le jeu de prompts.`,
      });
    }
    seen.add(template.key);
  }

  return { ok: errors.length === 0, errors, warnings };
}
