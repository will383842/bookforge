/**
 * Validations BLOQUANTES de l'EPUB (docs/13 §1.4) — « résultats dans `Export.checksLog` » :
 * epubcheck ZÉRO erreur, poids < 5 Mo, ancres internes valides, images toutes présentes
 * et approuvées, balises pivot toutes consommées.
 *
 * Chaque check rend un verdict NOMMÉ ; l'appelant (la fabrication) échoue sur le premier
 * check bloquant rouge — jamais un avertissement là où le document dit « bloquant ».
 */

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { javaBinary } from "@bookforge/shared";
import { lexiqueAnchor } from "./xhtml.js";
import type { EpubBuildReport } from "./builder.js";

// `javaBinary` vient de `@bookforge/shared` et n'est plus défini ici : le doctor du CLI
// appliquait sa propre règle (PATH seulement) et déclarait « NON PRÊT » sur une machine où
// cette validation-ci fonctionnait. Une règle par appelant, c'est une divergence en attente.
export { javaBinary };

const require = createRequire(import.meta.url);

/* --------------------------------------------------------------- epubcheck */

/** Racine du dépôt — les outils vivent dans `.tools/` (scripts/install-tools.mjs). */
function repoRoot(): string {
  return resolve(dirname(require.resolve("@bookforge/fabrication/package.json")), "..", "..");
}

/** Le jar epubcheck : surcharge d'environnement, sinon `.tools/epubcheck/`. */
export function epubcheckJar(
  root: string = repoRoot(),
  env: NodeJS.ProcessEnv = process.env,
): string {
  const override = env.EPUBCHECK_JAR;
  return override !== undefined && override.length > 0
    ? resolve(override)
    : join(root, ".tools", "epubcheck", "epubcheck.jar");
}

export interface EpubcheckResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  /** La version d'epubcheck qui a jugé — l'honnêteté du rapport (docs/13 §1.4). */
  checker: string;
}

const epubcheckJsonSchema = z
  .object({
    checker: z.object({ checkerVersion: z.string() }).passthrough(),
    messages: z.array(
      z
        .object({
          severity: z.string(),
          message: z.string(),
          locations: z
            .array(
              z.object({ path: z.string().nullish(), line: z.number().nullish() }).passthrough(),
            )
            .default([]),
        })
        .passthrough(),
    ),
  })
  .passthrough();

/**
 * Lance le VRAI epubcheck sur un fichier. Zéro erreur = ok ; les warnings sont LISTÉS,
 * jamais bloquants (docs/13 §1.4 : « zéro erreur (warnings listés) »). Un epubcheck
 * introuvable ou illisible LÈVE — le gate du lot 6 n'a pas de mode dégradé.
 */
export function runEpubcheck(epubPath: string): EpubcheckResult {
  const jar = epubcheckJar();
  if (!existsSync(jar)) {
    throw new Error(
      `epubcheck introuvable (${jar}) : lancez \`node scripts/install-tools.mjs\` — le ` +
        `gate « zéro erreur » ne se contourne pas.`,
    );
  }
  const resultat = spawnSync(javaBinary(), ["-jar", jar, "--json", "-", epubPath], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  if (resultat.error !== undefined) {
    throw new Error(`epubcheck n'a pas pu être lancé : ${resultat.error.message}`);
  }
  // epubcheck mêle à stdout le JSON demandé ET son résumé humain (« Aucune erreur… ») :
  // seul l'objet JSON nous concerne, délimité par ses accolades extrêmes.
  const debut = resultat.stdout.indexOf("{");
  const fin = resultat.stdout.lastIndexOf("}");
  if (debut === -1 || fin <= debut) {
    throw new Error(`Sortie epubcheck sans JSON : ${resultat.stdout.slice(0, 300)}`);
  }
  const parse = epubcheckJsonSchema.safeParse(JSON.parse(resultat.stdout.slice(debut, fin + 1)));
  if (!parse.success) {
    throw new Error(`Sortie epubcheck illisible : ${parse.error.issues[0]?.message ?? "?"}`);
  }
  const formater = (message: (typeof parse.data.messages)[number]): string => {
    const lieu = message.locations[0];
    const ou =
      lieu?.path == null ? "" : ` (${lieu.path}${lieu.line == null ? "" : `:${lieu.line}`})`;
    return `${message.message}${ou}`;
  };
  const errors = parse.data.messages
    .filter((message) => message.severity === "ERROR" || message.severity === "FATAL")
    .map(formater);
  const warnings = parse.data.messages
    .filter((message) => message.severity === "WARNING")
    .map(formater);
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    checker: `EPUBCheck ${parse.data.checker.checkerVersion}`,
  };
}

/* ------------------------------------------------------------ autres checks */

export interface EpubCheckEntry {
  check: string;
  ok: boolean;
  detail: string;
  blocking: boolean;
}

/** Budget K.3 : < 5 Mo, STRICT. */
export const EPUB_WEIGHT_BUDGET_BYTES = 5 * 1024 * 1024;

/**
 * Les validations mécaniques sur le rapport de construction (docs/13 §1.4) — celles qui
 * ne demandent pas de relire le zip : poids, ancres, figures approuvées, balises.
 */
export function validateEpubReport(
  report: EpubBuildReport,
  contexte: {
    /** figKeys PLANIFIÉES par A5 (types rendus) — « toutes images présentes ». */
    plannedFigKeys: readonly string[];
    /** figKeys dont l'Asset est `approved` — « et approuvées » (J11). */
    approvedFigKeys: readonly string[];
    /** Termes du lexique réellement embarqués — les ancres des liens doivent exister. */
    glossaryTerms: readonly string[];
  },
): EpubCheckEntry[] {
  const checks: EpubCheckEntry[] = [];

  checks.push({
    check: "poids < 5 Mo (K.3)",
    ok: report.bytes < EPUB_WEIGHT_BUDGET_BYTES,
    detail: `${(report.bytes / 1024 / 1024).toFixed(2)} Mo`,
    blocking: true,
  });

  const approuvees = new Set(contexte.approvedFigKeys);
  const nonApprouvees = report.figuresUsed.filter((figKey) => !approuvees.has(figKey));
  checks.push({
    check: "images toutes approuvées (J11)",
    ok: nonApprouvees.length === 0,
    detail:
      nonApprouvees.length === 0
        ? `${report.figuresUsed.length} figure(s), toutes approuvées`
        : `non approuvées : ${nonApprouvees.join(", ")}`,
    blocking: true,
  });

  const posees = new Set(report.figuresUsed);
  const manquantes = contexte.plannedFigKeys.filter((figKey) => !posees.has(figKey));
  checks.push({
    check: "toutes les figures planifiées sont posées",
    ok: manquantes.length === 0,
    detail:
      manquantes.length === 0 ? "plan A5 couvert" : `absentes du texte : ${manquantes.join(", ")}`,
    blocking: true,
  });

  // Les liens de lexique pointent vers des ancres qui EXISTENT : un terme lié mais
  // absent du glossaire embarqué serait un lien mort dans le livre. Sans page lexique
  // (moins de 6 termes approuvés, docs/09), il n'y a AUCUN lien — le contrôle le dit.
  if (report.lexiqueLinked) {
    // La comparaison utilise LA MÊME normalisation que les liens réels (`lexiqueAnchor`) :
    // juger « numerique » mort quand l'ancre de « numérique » le résout bloquait un livre
    // correct — deux normalisations différentes jugeaient la même chose (casseur lot 6, B9).
    const embarques = new Set(contexte.glossaryTerms.map((terme) => lexiqueAnchor(terme)));
    const morts = [...new Set(report.lexiqueTermsUsed)].filter(
      (terme) => !embarques.has(lexiqueAnchor(terme)),
    );
    checks.push({
      check: "liens de lexique tous résolus",
      ok: morts.length === 0,
      detail:
        morts.length === 0
          ? `${report.lexiqueTermsUsed.length} lien(s)`
          : `liens morts : ${morts.join(", ")}`,
      blocking: true,
    });
  } else {
    checks.push({
      check: "liens de lexique tous résolus",
      ok: true,
      detail:
        `aucune page lexique embarquée (docs/09 : seuil de 6 termes) : ` +
        `${report.lexiqueTermsUsed.length} terme(s) rendus en emphase, sans lien`,
      blocking: true,
    });
  }

  // « Balises pivot toutes consommées » : le générateur scanne CHAQUE corps XHTML rendu
  // et rapporte les résidus `{{…}}` passés en texte. La première version rendait ce
  // check toujours vert (il listait des comptes) — un check bloquant qui ne peut pas
  // rougir est un vert menteur (relecture lot 6, I3).
  /**
   * XHTML BIEN FORMÉ — le contrôle qui manquait entre le générateur et epubcheck.
   *
   * epubcheck l'attrape, mais tout à la fin, dans un message d'analyseur XML qui parle de
   * `000-chapitre.xhtml:15` et jamais du texte du livre. Or la cause est toujours en amont
   * (une séparation `---` devenue `<hr>`), et l'auteur du manuscrit n'a pas à lire un
   * message de parseur pour l'apprendre. Le contrôle est ici parce que la fabrication doit
   * savoir DIRE ce qui ne va pas, pas seulement échouer.
   */
  checks.push({
    check: "XHTML bien formé (éléments vides auto-fermés)",
    ok: report.malformedXhtml.length === 0,
    detail:
      report.malformedXhtml.length === 0
        ? "tout élément vide est auto-fermé"
        : `balises non refermées, FATALES pour un analyseur XML : ` +
          `${[...new Set(report.malformedXhtml)].join(", ")}`,
    blocking: true,
  });

  checks.push({
    check: "balises pivot consommées",
    ok: report.unconsumedTags.length === 0,
    detail:
      report.unconsumedTags.length === 0
        ? Object.entries(report.tagsConsumed)
            .map(([tag, compte]) => `${tag}×${compte}`)
            .join(", ")
        : `résidus passés en texte : ${report.unconsumedTags.join(", ")}`,
    blocking: true,
  });

  return checks;
}

/** Un corps XHTML qui contient encore `{{` a laissé passer une balise : bloquant. */
export function findUnconsumedTags(xhtmlBodies: readonly string[]): string[] {
  const residus: string[] = [];
  for (const corps of xhtmlBodies) {
    for (const restant of corps.match(/\{\{[^}]*\}\}/g) ?? []) {
      residus.push(restant);
    }
  }
  return residus;
}
