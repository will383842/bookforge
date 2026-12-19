/**
 * `bookforge calibrate` — l'étalonnage des juges (docs/08 §2.2).
 *
 * « Fait noter par chaque juge un corpus de textes de qualité connue (vos livres exemples
 * notés par VOUS + fixtures) et affiche l'écart juge/humain. Les seuils se règlent sur ces
 * données, pas au doigt mouillé. À refaire quand les gabarits de juges changent. »
 *
 * Par défaut la commande tourne en MOCK (ADR-8) : elle prouve la chaîne sans toucher au
 * quota. `--real` fait noter le corpus par de vrais appels — c'est le geste utile, à faire
 * volontairement, jamais en CI (même règle que `smoke`, D-021).
 *
 * Le corpus vit dans `packages/cli/calibration/` : des textes de qualité CONNUE, notés par
 * un humain. Il est versionné — l'écart mesuré n'a de sens que si la référence ne bouge pas
 * entre deux mesures.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  calibrationFileSegments,
  errorMessage,
  getRuntime,
  judgeRubricSchema,
} from "@bookforge/shared";
import { createMockGateway, type LlmGateway } from "@bookforge/llm";
import { calibrateJudges, type CalibrationSample, type JudgeInfo } from "@bookforge/tribunal";
import { JUDGE_SEEDS } from "@bookforge/db/seed";
import { Budget, PasserelleBornee, validerPlafond } from "../lib/essai/plafond";
import { chargerPieges, jugerPieges, JUGES_CLARTE_CLES, piegeSchema } from "../lib/pieges";

/** Un fichier du corpus : texte + notes humaines par juge. */
const sampleFileSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    /**
     * Langue du texte. Défaut `fr` — les deux premiers exemples du corpus sont français
     * et n'ont pas à être réécrits. Étalonner des juges ANGLAIS sur des textes français
     * mesurerait l'écart d'autre chose que ce qu'on croit (docs/12 §2, relecture lot 7).
     */
    language: z.enum(["fr", "en"]).default("fr"),
    /**
     * Ce que le texte EST. Un extrait isolé est un `chapter_version` ; un texte portant
     * plusieurs chapitres et leurs coutures est un `book`. Chaque grille déclare les cibles
     * qu'elle accepte, et J17 n'accepte que `book` (docs/08 §1) : sans ce champ, tout le
     * corpus partait en `chapter_version` et J17 notait des transitions inexistantes.
     */
    targetType: z
      .enum(["chapter_version", "book", "asset", "audio_segment", "artifact"])
      .default("chapter_version"),
    readingContract: z.string().optional(),
    extraContext: z.string().optional(),
    text: z.string().min(50),
    humanScores: z.record(z.number().min(0).max(10)),
    /** Fichiers du livre piégé (`piege-*`, `temoin-*`) : jugés par `--pieges`, pas par l'étalonnage. */
    piege: piegeSchema.optional(),
    temoin: z.literal(true).optional(),
  })
  .strict();

/** Racine du corpus, résolue depuis ce fichier — jamais un chemin en dur. */
export function calibrationRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "calibration");
}

export function loadCorpus(
  root: string = calibrationRoot(),
  locale: "fr" | "en" = "fr",
): CalibrationSample[] {
  if (!existsSync(root)) return [];
  const samples: CalibrationSample[] = [];
  for (const name of readdirSync(root)) {
    if (!name.endsWith(".json")) continue;
    // Un fichier de corpus illisible LÈVE : un étalonnage sur un corpus partiel afficherait
    // des écarts calculés sur autre chose que la référence versionnée.
    const sample = sampleFileSchema.parse(JSON.parse(readFileSync(join(root, name), "utf8")));
    // Le corpus est filtré PAR LANGUE : les juges anglais se mesurent sur des textes
    // anglais, ou ne se mesurent pas.
    if (sample.language !== locale) continue;
    // Le livre piégé a sa propre épreuve (`pieges`) : il ne change pas l'étalonnage existant.
    if (sample.piege !== undefined || sample.temoin !== undefined) continue;
    samples.push(sample);
  }
  return samples;
}

export interface CalibrateOptions {
  real: boolean;
  locale?: "fr" | "en";
  /** Passerelle injectable — les tests ne consomment jamais de quota. */
  gateway?: LlmGateway;
  corpus?: CalibrationSample[];
  write?: (line: string) => void;
  /**
   * Fichier où PERSISTER la mesure. docs/08 §4 range les « comparaisons d'étalonnage »
   * dans le rapport qualité : sans persistance, l'écart affiché ici mourait dans le
   * terminal et `Edition.qualityReport.calibration` restait vide pour toujours. Par
   * défaut : `<racine de données>/calibration/dernier-etalonnage.json` — le worker le
   * relit au moment d'écrire le rapport.
   */
  persistTo?: string;
  /**
   * Épreuve du livre piégé : chaque piège est jugé trois fois, les témoins sains aussi sont
   * jugés. Remplace l'étalonnage (rien n'est archivé). Code 1 au moindre échec. Sans cette
   * option, la commande se comporte exactement comme avant.
   */
  pieges?: boolean;
  /**
   * Plafond de dépense en dollars, pour `--real --pieges`. OBLIGATOIRE dans ce cas : sans lui,
   * refus avant tout appel. Plafond atteint = les essais restants sont « non exécutés ».
   */
  plafond?: number;
  /** Dossier du livre piégé — par défaut le corpus d'étalonnage. */
  racinePieges?: string;
}

/**
 * Emplacement par défaut de la dernière mesure, sous la racine de données (docs/02 §4).
 *
 * Le fichier est nommé PAR LANGUE. Un fichier unique faisait écraser la mesure française
 * par `calibrate --lang en` : deux tribunaux distincts (docs/12 §2), deux corpus filtrés
 * par langue à la lecture — et une seule case pour archiver les deux. Le rapport qualité
 * d'une édition française aurait joint l'écart mesuré sur des juges anglais, sans qu'une
 * ligne ne mente nulle part.
 */
export function defaultCalibrationFile(locale: "fr" | "en" = "fr"): string {
  const { paths } = getRuntime({ reload: false });
  return paths.under(...calibrationFileSegments(locale));
}

/**
 * La passerelle de la commande : celle qu'on injecte, sinon la vraie (`--real`), sinon le MOCK.
 * Rend `null` si le SDK réel est inutilisable (la raison est déjà écrite).
 */
async function construirePasserelle(
  options: CalibrateOptions,
  write: (line: string) => void,
): Promise<LlmGateway | null> {
  let gateway = options.gateway;
  if (gateway === undefined) {
    if (options.real) {
      // Le chemin réel réutilise la passerelle Claude Max (ADR-2), branchée EXACTEMENT comme
      // `smoke --real` : SDK importé dynamiquement, jamais requis pour le reste de la CLI.
      const { createClaudeMaxGateway } = await import("@bookforge/llm");
      const sdk = (await import("@anthropic-ai/claude-agent-sdk")) as unknown as {
        query: unknown;
      };
      if (typeof sdk.query !== "function") {
        write("  Le Claude Agent SDK n'expose pas `query` : version incompatible.");
        return null;
      }
      gateway = createClaudeMaxGateway({
        query: sdk.query as Parameters<typeof createClaudeMaxGateway>[0]["query"],
      });
      write("  Mode RÉEL : chaque note consomme du quota Claude Max.");
    } else {
      gateway = createMockGateway();
      write("  Mode MOCK (ADR-8) : aucun quota consommé. Utilisez --real pour un étalonnage réel.");
    }
  }
  return gateway;
}

/**
 * La commande. Rend un code de sortie : 0 si l'étalonnage a tourné, 1 si rien n'a pu être
 * mesuré — un étalonnage vide n'est pas un étalonnage réussi.
 */
export async function runCalibrate(options: CalibrateOptions): Promise<number> {
  const write = options.write ?? ((line: string) => process.stdout.write(`${line}\n`));
  const locale = options.locale ?? "fr";

  if (options.pieges === true) return runPieges(options, write);

  const corpus = options.corpus ?? loadCorpus(calibrationRoot(), locale);
  if (corpus.length === 0) {
    write(
      `  Aucun texte ${locale === "fr" ? "français" : "anglais"} dans le corpus d'étalonnage ` +
        `(packages/cli/calibration/).`,
    );
    write(
      `  Ajoutez des textes notés par un humain : { id, title, language: "${locale}", text, humanScores }.`,
    );
    return 1;
  }

  // Les juges viennent des SEEDS — la même source que la base : étalonner d'autres grilles
  // que celles qui jugeront les livres mesurerait l'écart d'un autre tribunal.
  // Les cinq juges de clarté (5.2) ont leur propre épreuve (`--pieges`) : l'étalonnage classique
  // garde les anciens juges seulement, donc la même mesure qu'avant.
  const juges: JudgeInfo[] = JUDGE_SEEDS.filter(
    (seed) =>
      seed.language === locale && !(JUGES_CLARTE_CLES as readonly string[]).includes(seed.key),
  ).map((seed) => ({
    key: seed.key,
    language: seed.language,
    name: seed.name,
    rubric: judgeRubricSchema.parse(seed.rubric),
    blocking: seed.blocking,
  }));

  const gateway = await construirePasserelle(options, write);
  if (gateway === null) return 1;

  try {
    // Une ligne PAR COUPLE mesuré. Un étalonnage réel dure plus d'une heure ; sans cela,
    // rien ne distingue une mesure qui avance d'un processus mort — et trois exécutions
    // ont été interrompues sans qu'on sache jamais où elles en étaient.
    const report = await calibrateJudges(gateway, juges, corpus, {
      onProgress: (p) => {
        const compteur = `[${String(p.done).padStart(String(p.total).length)}/${p.total}]`;
        if (p.kind === "measured") {
          const signe = (p.gap ?? 0) > 0 ? "+" : "";
          write(
            `  ${compteur} ${p.judgeKey} sur ${p.sampleId} : ${p.judgeScore} (écart ${signe}${p.gap})`,
          );
        } else if (p.kind === "failed") {
          write(`  ${compteur} ${p.judgeKey} sur ${p.sampleId} : ÉCHEC`);
        } else {
          write(`  ${compteur} ${p.judgeKey} sur ${p.sampleId} : non mesurable, écarté`);
        }
      },
    });

    if (report.entries.length === 0) {
      // ZÉRO entrée est un échec, qu'il y ait des pannes ou non : un corpus dont aucun
      // texte ne porte de note humaine (`humanScores: {}` — l'état d'un corpus fraîchement
      // créé) produisait zéro entrée ET zéro échec, la commande sortait en 0, et pire :
      // la mesure VIDE était archivée PAR-DESSUS la dernière mesure réelle que le worker
      // joint au rapport qualité. Un étalonnage vide ne « réussit » pas, et il n'efface
      // JAMAIS le précédent.
      if (report.failures.length > 0) {
        write(`  Aucune note obtenue — ${report.failures.length} échec(s) :`);
        for (const failure of report.failures.slice(0, 5)) {
          write(`    ${failure.judgeKey} sur ${failure.sampleId} : ${failure.reason}`);
        }
      } else {
        write("  Aucun couple (juge, note humaine) dans le corpus : rien à mesurer.");
        write("  Notez les textes (humanScores) avant d'étalonner — la référence, c'est vous.");
      }
      return 1;
    }

    write("");
    write("  ÉCART JUGE / HUMAIN (positif = juge plus généreux — la complaisance mesurée)");
    write("");
    for (const ligne of report.byJudge.sort((a, b) => b.meanGap - a.meanGap)) {
      const signe = ligne.meanGap > 0 ? "+" : "";
      write(
        `  ${ligne.judgeKey.padEnd(22)} ${signe}${ligne.meanGap.toFixed(2)}  (${ligne.samples} texte(s))`,
      );
    }
    if (report.failures.length > 0) {
      write("");
      write(`  ${report.failures.length} appel(s) en échec — ces juges ne sont PAS étalonnés :`);
      for (const failure of report.failures) {
        write(`    ${failure.judgeKey} sur ${failure.sampleId} : ${failure.reason}`);
      }
    }
    // NON MESURABLE ≠ échec. Ces couples n'auraient jamais dû être notés : la grille du juge
    // n'accepte pas ce que le texte est. Les taire laisserait croire le corpus complet.
    if (report.notApplicable.length > 0) {
      const juges = [...new Set(report.notApplicable.map((na) => na.judgeKey))];
      write("");
      write(`  Non mesurable sur ce corpus — ${juges.length} juge(s), aucun appel dépensé :`);
      for (const cle of juges) {
        const exemple = report.notApplicable.find((na) => na.judgeKey === cle);
        const combien = report.notApplicable.filter((na) => na.judgeKey === cle).length;
        write(`    ${cle} (${combien} texte(s)) : ${exemple?.reason ?? ""}`);
      }
      write("  Pour les étalonner, le corpus doit porter un texte de la cible qu'ils jugent.");
    }
    // La mesure est PERSISTÉE : c'est elle que le rapport qualité de chaque édition
    // joindra (docs/08 §4, « comparaisons d'étalonnage »). Un fichier daté plutôt qu'une
    // table — l'étalonnage vaut pour TOUS les livres tant que les grilles ne changent pas.
    const destination = options.persistTo ?? defaultCalibrationFile(locale);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(
      destination,
      `${JSON.stringify({ measuredAt: new Date().toISOString(), entries: report.entries, byJudge: report.byJudge }, null, 2)}\n`,
      "utf8",
    );
    write("");
    write(`  Mesure archivée : ${destination} — jointe au rapport qualité de chaque édition.`);
    write("  Les seuils se règlent sur ces données, jamais automatiquement (docs/08 §2.3).");
    return 0;
  } catch (error) {
    write(`  Étalonnage interrompu : ${errorMessage(error)}`);
    return 1;
  }
}

/** Les juges français des SEEDS — la même source que la base (voir `runCalibrate`). */
function jugesFrancais(): JudgeInfo[] {
  return JUDGE_SEEDS.filter((seed) => seed.language === "fr").map((seed) => ({
    key: seed.key,
    language: seed.language,
    name: seed.name,
    rubric: judgeRubricSchema.parse(seed.rubric),
    blocking: seed.blocking,
  }));
}

/** L'épreuve du livre piégé. 0 seulement si aucun piège n'échoue et aucun témoin n'est refusé. */
async function runPieges(
  options: CalibrateOptions,
  write: (line: string) => void,
): Promise<number> {
  // `--real --pieges` exige `--plafond` : refus AVANT de charger quoi que ce soit ou de créer
  // la moindre passerelle. Un plafond invalide est refusé de la même façon.
  let budget: Budget;
  try {
    if (options.real && options.plafond === undefined) {
      write("  Refus : un vrai appel exige un plafond en dollars (--real --pieges --plafond 100).");
      write("  Rien n'a été lancé, rien n'a été dépensé.");
      return 1;
    }
    if (options.plafond !== undefined) validerPlafond(options.plafond);
    budget = new Budget(options.plafond);
  } catch (error) {
    write(`  Refus : ${errorMessage(error)}`);
    write("  Rien n'a été lancé, rien n'a été dépensé.");
    return 1;
  }
  try {
    const lot = chargerPieges(options.racinePieges ?? calibrationRoot());
    if (lot.pieges.length === 0 || lot.temoins.length === 0) {
      write("  Livre piégé incomplet : il faut au moins un piège et un témoin sain.");
      return 1;
    }
    const gateway = await construirePasserelle(options, write);
    if (gateway === null) return 1;
    // Le plafond enveloppe la passerelle, injectée ou non : le pire cas de chaque appel est
    // réservé AVANT l'appel, puis remplacé par la mesure.
    const bornee =
      options.plafond === undefined ? undefined : new PasserelleBornee(gateway, budget);
    write("");
    write("  LIVRE PIÉGÉ — chaque défaut doit être trouvé AVEC la bonne citation");
    const rapport = await jugerPieges(bornee ?? gateway, jugesFrancais(), lot, {
      onLigne: write,
      plafondAtteint: () => bornee?.arret !== undefined,
    });
    const echecs = rapport.pieges.filter((r) => r.statut === "echec");
    const nonExecutes = rapport.pieges.filter((r) => r.statut === "non-execute");
    const refuses = rapport.temoins.filter((t) => t.refus.length > 0 && t.nonExecute !== true);
    write("");
    write(
      `  ${rapport.pieges.filter((r) => r.statut === "reussi").length} piège(s) réussi(s), ` +
        `${echecs.length} en échec, ${nonExecutes.length} non exécuté(s) (en attente du juge), ` +
        `${refuses.length} témoin(s) refusé(s).`,
    );
    for (const e of echecs) {
      write(
        `    ÉCHEC ${e.id} : ${e.reussites}/${e.essais}, exigé ${e.exigees}. ${e.raison ?? ""}`,
      );
    }
    if (rapport.arrete && bornee !== undefined) {
      write(
        `  ARRÊT : plafond de ${budget.plafond?.toFixed(2)} $ atteint (dépense ${budget.estimee ? "estimée" : "mesurée"} ${budget.depense.toFixed(4)} $). ` +
          `Il faut au moins ${(bornee.arret?.pireCas ?? 0).toFixed(2).replace(".", ",")} $ de plafond pour lancer l'appel suivant. ` +
          "Ce qui n'a pas été jugé est « non exécuté » : ce n'est PAS un succès, et le code de sortie est 1.",
      );
    } else if (bornee !== undefined) {
      write(
        `  Dépense ${budget.estimee ? "estimée" : "mesurée"} : ${budget.depense.toFixed(4)} $ sur un plafond de ${budget.plafond?.toFixed(2)} $.`,
      );
    }
    if (nonExecutes.length > 0) {
      write(
        "  Les défauts non exécutés ne sont PAS prouvés : ils ne comptent jamais comme réussis.",
      );
    }
    write("  Textes écrits par une IA : ils ne remplacent pas de vrais lecteurs.");
    return rapport.ok ? 0 : 1;
  } catch (error) {
    write(`  Livre piégé interrompu : ${errorMessage(error)}`);
    return 1;
  }
}
