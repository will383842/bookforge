/**
 * La divulgation imprimée dans le livre (docs/10 §5, `BookArtifact.testedModels`).
 *
 * « Sans clés : les artefacts sont testés sur Claude uniquement et le livre l'affiche
 * honnêtement (« testés sur Claude <version>, <date> ») — J16 adapte son verdict au
 * périmètre réellement testé. »
 *
 * C'est le SEUL endroit du dépôt où cette honnêteté devient visible pour le lecteur. Le
 * résultat brut du banc (`BenchResult`) est une matière de travail ; ce module le convertit
 * dans le format exact que la base et le livre attendent — `testedModelsSchema` — et écrit
 * la phrase. Deux exigences le gouvernent :
 *
 * - **Rien n'est tu.** Un modèle non testé est NOMMÉ, avec sa raison (connecteur absent ou
 *   connecteur en échec). Le silence laisserait croire au périmètre complet annoncé par les
 *   `modelTargets` du moule.
 * - **Rien n'est inventé.** `casesRun` compte les exécutions RÉELLEMENT archivées, et
 *   `model` porte le modèle réellement servi (`resolvedModel`), pas celui qui a été demandé.
 */

import { testedModelsSchema, type Locale, type TestedModels } from "@bookforge/shared";
import type { BenchResult } from "./bench";

/** Le contrat commun au livre, à `testedModelsSchema` et à `ArtifactTest.targetModel`. */
const RUNNERS = ["claude", "chatgpt", "gemini"] as const;
type RunnerName = (typeof RUNNERS)[number];

/** Nom d'usage, tel qu'un lecteur le reconnaît sur la couverture d'un produit. */
const LIBELLES: Readonly<Record<RunnerName, string>> = Object.freeze({
  claude: "Claude",
  chatgpt: "ChatGPT",
  gemini: "Gemini",
});

function assertRunner(model: string): RunnerName {
  if ((RUNNERS as readonly string[]).includes(model)) return model as RunnerName;
  // L'énumération EST le contrat du livre et de la base. Un runner maison qui s'y
  // glisserait produirait un JSON que plus personne ne saurait relire — et une ligne
  // d'honnêteté invérifiable, donc pire qu'absente.
  throw new Error(
    `Runner « ${model} » hors du contrat du banc d'essai (${RUNNERS.join(", ")}) : ` +
      `la divulgation imprimée dans le livre ne peut pas le nommer (docs/10 §5).`,
  );
}

/**
 * Date lisible, en UTC. Le fuseau est FORCÉ : `testedAt` est un instant UTC, et le laisser
 * s'afficher dans le fuseau local ferait basculer la date d'un jour selon la machine — un
 * livre ne doit pas dire « le 5 août » ici et « le 6 août » ailleurs, et les golden files du
 * Livre d'Or (docs/16) cesseraient d'être reproductibles.
 */
function dateLisible(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "fr-FR", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(date);
}

export interface DisclosureOptions {
  /** Verdict de J16 sur l'artefact — un seul verdict pour toutes ses exécutions. */
  passed: boolean;
  /** Langue de la phrase imprimée (docs/12). Défaut : `fr`. */
  locale?: Locale;
}

/**
 * Convertit un résultat de banc en `BookArtifact.testedModels`, phrase comprise.
 *
 * `passed` vient de J16 et vaut pour TOUS les modèles : le juge rend UN verdict par
 * artefact, sur l'ensemble des sorties (L.3). Un verdict par modèle exigerait une salve de
 * juge par fournisseur — donc autant d'appels payés — sans que docs/08 ni docs/10 ne le
 * demandent. La limite est ici, écrite, plutôt que déduite du champ.
 */
export function buildTestedModels(result: BenchResult, options: DisclosureOptions): TestedModels {
  const locale: Locale = options.locale ?? "fr";

  const models = result.testedModels.map((tested) => ({
    runner: assertRunner(tested.model),
    // Le modèle RÉELLEMENT servi : c'est lui que le livre imprime, repli compris.
    model: tested.resolvedModel,
    testedAt: tested.testedAt,
    // Preuve, pas intention : le nombre d'exécutions effectivement archivées.
    casesRun: result.executions.filter((e) => e.targetModel === tested.model).length,
    passed: options.passed,
  }));

  return testedModelsSchema.parse({
    models,
    locale,
    disclosure: buildDisclosure(result, models, options.passed, locale),
  });
}

/** La phrase elle-même. Mécanique et complète : ce qui a été testé, et ce qui ne l'a pas été. */
function buildDisclosure(
  result: BenchResult,
  models: readonly { runner: RunnerName; model: string; testedAt: string; casesRun: number }[],
  passed: boolean,
  locale: Locale,
): string {
  const en = locale === "en";
  const phrases: string[] = [];

  if (models.length === 0) {
    // `models: []` est accepté par le schéma, et c'est le cas le plus dangereux : une
    // divulgation vide laisserait le livre muet sur le fait que rien n'a été validé.
    phrases.push(
      en
        ? "These prompts were tested on no model: no connector was available."
        : "Ces prompts n'ont été testés sur aucun modèle : aucun connecteur n'était disponible.",
    );
  } else {
    const testes = models.map((m) => {
      const quand = dateLisible(m.testedAt, locale);
      return en
        ? `${LIBELLES[m.runner]} (${m.model}), on ${quand}, ${m.casesRun} test input${m.casesRun > 1 ? "s" : ""}`
        : `${LIBELLES[m.runner]} (${m.model}), le ${quand}, ${m.casesRun} cas d'entrée`;
    });
    phrases.push(
      en
        ? `Prompts tested on: ${testes.join(" ; ")}.`
        : `Prompts testés sur : ${testes.join(" ; ")}.`,
    );
  }

  // Les deux raisons de n'avoir pas testé sont DISTINCTES : l'une est un choix de
  // configuration, l'autre un incident. Les fondre masquerait une panne récurrente.
  const nonTestes = [
    ...result.unavailableModels.map(
      (model) =>
        `${LIBELLES[assertRunner(model)]} (${en ? "connector not configured" : "connecteur non configuré"})`,
    ),
    ...result.failedModels.map(
      (echec) =>
        `${LIBELLES[assertRunner(echec.model)]} (${
          en ? "connector failed" : "échec du connecteur"
        } : ${echec.reason})`,
    ),
  ];
  if (nonTestes.length > 0) {
    phrases.push(
      en
        ? `Not tested on: ${nonTestes.join(" ; ")}.`
        : `Non testés sur : ${nonTestes.join(" ; ")}.`,
    );
  }

  if (!passed) {
    phrases.push(
      en ? "Bench judge verdict (J16): failed." : "Verdict du juge de banc (J16) : échec.",
    );
  }

  return phrases.join(" ");
}
