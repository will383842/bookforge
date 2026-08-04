/**
 * `MockGateway` — ADR-8 : « toute la chaîne doit tourner SANS Claude ». Exigence de
 * testabilité NON NÉGOCIABLE (docs/16).
 *
 * docs/05 §5 : réponses déterministes par `promptKey` à partir de fixtures versionnées,
 * et simulation des trois modes d'échec — erreur de schéma (une fois puis succès), pause
 * quota, timeout — pour éprouver la machine à états sans toucher au vrai quota.
 *
 * Le jeu COMPLET de fixtures du Livre d'Or arrive au lot 3 avec les 57 schémas de sortie
 * (docs/17 §4) ; ce module fournit la mécanique et de quoi la démontrer.
 */

import { BookForgeError } from "@bookforge/shared";
import { loadFixtures } from "./fixtures";
import { createGateway, type LlmTransport } from "./gateway";
import type { LlmJournal } from "./journal";
import type { LlmQueue } from "./queue";
import type { LlmGateway, LlmRequest } from "./types";

/** Réponse simulée : un objet (sérialisé en JSON) ou du texte brut déjà formé. */
export type MockFixture = unknown | ((request: LlmRequest) => unknown);

/**
 * Clé d'une fixture visant UNE étape précise : `<promptKey>@<stepKey assaini>`.
 *
 * Les `:` du `stepKey` (`E3:chapitre:2`) deviennent des `-`, parce que les fixtures sont des
 * FICHIERS et que `:` est interdit dans un nom de fichier Windows — un dépôt doit se cloner
 * partout. La règle vit ici, dans le code qui cherche, et non dans une note à côté du dossier
 * qui range : elle avait justement été écrite pour les fixtures sans l'être pour le mock, si
 * bien que les trois chapitres du Livre d'Or recevaient la même réponse. Le test l'a dit —
 * mais un test moins exigeant aurait validé trois chapitres identiques.
 */
export function fixtureKey(promptKey: string, stepKey: string): string {
  return `${promptKey}@${stepKey.replaceAll(":", "-")}`;
}

/** Modes d'échec simulables, un par ligne du contrat docs/05 §5. */
export interface MockScenario {
  /** Rend une sortie non conforme au premier appel, puis la fixture. */
  schemaErrorOnce?: boolean;
  /** Lève une erreur de quota au premier appel, puis répond normalement. */
  quotaOnce?: boolean;
  /** Lève un timeout au premier appel, puis répond normalement. */
  timeoutOnce?: boolean;
  /** Lève une erreur réseau transitoire N fois avant de répondre. */
  transientFailures?: number;
}

export interface MockGatewayOptions {
  /** Fixtures par `promptKey`, fusionnées PAR-DESSUS celles du disque. */
  fixtures?: Record<string, MockFixture>;
  /**
   * Charge aussi `packages/llm/fixtures/` (défaut : oui). docs/05 §5 veut des fixtures
   * VERSIONNÉES : c'est le dossier qui fait foi, l'objet en mémoire n'est qu'une
   * commodité de test.
   */
  loadFromDisk?: boolean;
  /** Scénarios d'échec par `promptKey`. */
  scenarios?: Record<string, MockScenario>;
  journal?: LlmJournal;
  queue?: LlmQueue;
  now?: () => Date;
  /** Sommeil injecté : les tests ne doivent pas dormir pour de vrai. */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Transport simulé. Il est DÉTERMINISTE par `promptKey` : deux exécutions du Livre d'Or
 * produisent exactement le même livre, ce qui rend les golden files de docs/16 possibles.
 */
export class MockTransport implements LlmTransport {
  readonly name = "mock";
  readonly #fixtures: Record<string, MockFixture>;
  readonly #scenarios: Record<string, MockScenario>;
  /** Compte les appels par clé : c'est ce qui permet « une fois puis succès ». */
  readonly #calls = new Map<string, number>();

  constructor(options: {
    fixtures?: Record<string, MockFixture>;
    scenarios?: Record<string, MockScenario>;
  }) {
    this.#fixtures = options.fixtures ?? {};
    this.#scenarios = options.scenarios ?? {};
  }

  /** Nombre d'appels reçus pour une clé — utile aux tests de reprise. */
  callCount(promptKey: string): number {
    return this.#calls.get(promptKey) ?? 0;
  }

  send(input: { request: LlmRequest; model: string; correction?: string }): Promise<{
    text: string;
    approxTokens?: number;
  }> {
    const { request } = input;
    const seen = (this.#calls.get(request.promptKey) ?? 0) + 1;
    this.#calls.set(request.promptKey, seen);

    const scenario = this.#scenarios[request.promptKey] ?? {};

    if (scenario.quotaOnce && seen === 1) {
      return Promise.reject(new Error("Claude AI usage limit reached (simulé)"));
    }
    if (scenario.timeoutOnce && seen === 1) {
      return Promise.reject(new Error(`Appel « ${request.promptKey} » abandonné après 900 s.`));
    }
    if (scenario.transientFailures && seen <= scenario.transientFailures) {
      return Promise.reject(new Error("ECONNRESET (simulé)"));
    }
    // Sortie volontairement non conforme, tant qu'aucune correction n'a été demandée :
    // c'est le scénario « erreur de schéma une fois, puis succès » de docs/05 §5.
    // `seen === 1` et non « aucune correction reçue » : le test portait sur la correction,
    // si bien que CHAQUE `run()` de la même clé refaisait une passe non conforme. Le nom
    // du scénario dit « once » et tout scénario de reprise bâti dessus doublait son coût.
    if (scenario.schemaErrorOnce && seen === 1) {
      return Promise.resolve({ text: '{"reponse":"volontairement non conforme"}' });
    }

    // Résolution en deux temps : la fixture de l'ÉTAPE d'abord, celle du gabarit ensuite.
    //
    // docs/05 §5 dit « déterministe par `promptKey` », et ça reste vrai — mais un même
    // gabarit est exécuté plusieurs fois dans un run (E3 une fois par chapitre, A1 trois
    // fois). Une seule fixture par clé rendrait les trois chapitres du Livre d'Or
    // IDENTIQUES : le test passerait en ne prouvant rien, et tout jugement de cohérence
    // deviendrait vide de sens. La clé d'étape (`E3:chapitre:2`) est le discriminant
    // naturel — c'est déjà l'identité d'une exécution en base (`StepState.stepKey`).
    const stepKey = request.meta.stepKey;
    const variante = stepKey === undefined ? undefined : fixtureKey(request.promptKey, stepKey);
    const fixture =
      (variante === undefined ? undefined : this.#fixtures[variante]) ??
      this.#fixtures[request.promptKey];
    if (fixture === undefined) {
      // Un mock qui invente une réponse ferait passer un test qui ne prouve rien. Mieux
      // vaut dire exactement quelle fixture manque : c'est actionnable.
      const attendu =
        variante === undefined
          ? `« ${request.promptKey} »`
          : `« ${variante} » ou « ${request.promptKey} »`;
      return Promise.reject(
        new BookForgeError(
          "CONFIG_INVALID",
          `Aucune fixture mock pour ${attendu} : ajoutez-la à packages/llm/fixtures (docs/05 §5).`,
          { promptKey: request.promptKey, stepKey },
        ),
      );
    }

    const value =
      typeof fixture === "function" ? (fixture as (r: LlmRequest) => unknown)(request) : fixture;
    const text = typeof value === "string" ? value : JSON.stringify(value);
    // Approximation volontairement grossière : le mock ne prétend pas mesurer des tokens,
    // il fournit un ordre de grandeur pour que le modèle de coût du wizard ait une entrée.
    return Promise.resolve({
      text,
      approxTokens: Math.ceil((request.compiled.length + text.length) / 4),
    });
  }
}

export function createMockGateway(options: MockGatewayOptions = {}): LlmGateway & {
  transport: MockTransport;
} {
  const onDisk = options.loadFromDisk === false ? {} : loadFixtures();
  const transport = new MockTransport({
    fixtures: { ...onDisk, ...options.fixtures },
    scenarios: options.scenarios,
  });
  const gateway = createGateway({
    transport,
    queue: options.queue,
    journal: options.journal,
    now: options.now,
    sleep: options.sleep,
  });
  // Délégation explicite, et non `Object.assign` : `Gateway` porte des champs privés `#`,
  // qu'aucune copie d'objet ne transporte — les méthodes de la copie lèveraient au premier
  // appel. On expose le transport à côté, pour que les tests puissent compter les appels.
  return {
    run: (request) => gateway.run(request),
    transport,
  };
}
