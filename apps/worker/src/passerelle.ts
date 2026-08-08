/**
 * LE CHOIX DE LA PASSERELLE LLM, d'après `config.llm.mode` (docs/05 §1, ADR-8, ADR-10).
 *
 * Ce module comble le trou le plus coûteux du dépôt : le réglage `llm.mode` existait depuis
 * le lot 1 — trois valeurs, un schéma, une ligne dans `.env.example`, une page de
 * documentation — et RIEN ne le lisait. `main.ts` écrivait `options?.gateway ??
 * createMockGateway()`, et le démarrage réel appelle `startWorker()` sans options : le
 * worker tournait donc toujours sur la simulation. Un utilisateur qui configurait
 * `claude-max`, lançait un livre et attendait deux heures obtenait un manuscrit de
 * fixtures, sans un message nulle part.
 *
 * TROIS RÈGLES GOUVERNENT CE FICHIER.
 *
 * - **La configuration décide.** Pas une valeur par défaut du code, que la configuration ne
 *   pouvait pas contredire.
 * - **Le défaut reste `mock`** (`configSchema`), donc une installation neuve ne consomme
 *   jamais de quota par surprise : le garde-fou d'ADR-8 est déplacé, pas retiré.
 * - **Aucun repli silencieux.** Un mode réel dont le SDK ou la clé manquent LÈVE, en
 *   nommant le geste. Retomber discrètement sur la simulation reconduirait exactement le
 *   défaut qu'on corrige, en le rendant plus difficile à voir.
 *
 * ÉTAT RÉEL, à dire sans détour : les deux SDK ne sont PAS installés dans ce dépôt, et le
 * mode réel n'a jamais été exécuté (BLOCKED B-002). Ce module rend le chemin ATTEIGNABLE et
 * l'échec EXPLICITE ; il ne peut pas prouver qu'un appel facturé aboutit. C'est un des
 * points du retour à l'humain de docs/17 §6.
 */

import { BookForgeError, type BookForgeConfig, type LlmMode } from "@bookforge/shared";
import {
  createApiKeyGateway,
  createClaudeMaxGateway,
  createMockGateway,
  type LlmGateway,
  type LlmJournal,
} from "@bookforge/llm";
import { loadSecrets } from "@bookforge/shared";

/**
 * Les deux SDK sont chargés par un spécificateur VARIABLE, et c'est délibéré : ils ne
 * figurent pas dans les dépendances du dépôt, et un `import` littéral échouerait à la
 * compilation sur une machine qui ne les a pas — c'est-à-dire sur toutes, aujourd'hui.
 * L'absence doit se voir à l'exécution, avec un message qui dit quoi installer, et non
 * empêcher le typage de tout le monorepo.
 */
const SDK_CLAUDE_MAX = "@anthropic-ai/claude-agent-sdk";
const SDK_API_KEY = "@anthropic-ai/sdk";

export interface PasserelleOptions {
  /** `~/BookForge/secrets/` — d'où vient la clé du mode `api-key` (docs/18 §1). */
  secretsDir: string;
  /**
   * LE JOURNAL DES APPELS (ADR-7). Requis, et pas optionnel : « chaque appel LLM est
   * journalisé en base » n'est pas un réglage, c'est l'une des dix décisions fondatrices.
   *
   * `createPrismaJournal` existait depuis le lot 2, testé, et n'était appelé PAR PERSONNE en
   * production — la passerelle retombait sur `noopJournal`. Le premier appel réel du projet
   * a donc consommé du quota et n'a laissé AUCUNE trace : ni prompt envoyé, ni réponse, ni
   * modèle, ni durée. Or ADR-7 dit à quoi cela sert, et c'est vérifiable : « c'est ce qui
   * rend les livres améliorables et les bugs diagnosticables ».
   *
   * Le paramètre est requis pour que l'oubli devienne une erreur de compilation.
   */
  journal: LlmJournal;
  /** Chargeur de module injectable : aucun test ne dépend d'un SDK installé. */
  charger?: (specifier: string) => Promise<Record<string, unknown>>;
}

export interface PasserelleChoisie {
  mode: LlmMode;
  gateway: LlmGateway;
}

/** Message unique pour un SDK manquant : le mode voulu, le paquet, et le geste. */
function sdkAbsent(mode: LlmMode, paquet: string, cause: unknown): BookForgeError {
  return new BookForgeError(
    "CONFIG_INVALID",
    `Le mode « ${mode} » demande le paquet « ${paquet} », qui n'est pas installé : ` +
      `« pnpm add -w ${paquet} », puis relancer le worker. Tant qu'il manque, la ` +
      `fabrication s'arrête ici — elle ne repart PAS en simulation, qui produirait un ` +
      `manuscrit de fixtures sans le dire (docs/05 §1).`,
    { mode, paquet },
    { cause: cause instanceof Error ? cause : undefined },
  );
}

export async function passerelleDuMode(
  config: BookForgeConfig,
  options: PasserelleOptions,
): Promise<PasserelleChoisie> {
  const mode = config.llm.mode;
  const charger =
    options.charger ??
    ((specifier: string) => import(specifier) as Promise<Record<string, unknown>>);

  if (mode === "mock") {
    // Le mock journalise AUSSI : c'est la seule façon que le journal soit exercé par le
    // Livre d'Or et par les tests d'intégration. Un journal branché uniquement en mode réel
    // serait un journal jamais testé — donc un journal dont on ignore s'il écrit.
    return { mode, gateway: createMockGateway({ journal: options.journal }) };
  }

  if (mode === "claude-max") {
    let sdk: Record<string, unknown>;
    try {
      sdk = await charger(SDK_CLAUDE_MAX);
    } catch (cause) {
      throw sdkAbsent(mode, SDK_CLAUDE_MAX, cause);
    }
    const query = sdk["query"];
    if (typeof query !== "function") throw sdkAbsent(mode, SDK_CLAUDE_MAX, undefined);
    // ADR-10 : la session Claude Max passe par le SDK de l'agent, pas par une clé d'API.
    // Aucun secret n'est lu ici — c'est la session ouverte de l'utilisateur qui autorise.
    return {
      mode,
      gateway: createClaudeMaxGateway({ query: query as never, journal: options.journal }),
    };
  }

  // `api-key` (ADR-8 : le repli facturé à l'appel, choisi explicitement).
  const clef = cleAnthropic(options.secretsDir);
  let sdk: Record<string, unknown>;
  try {
    sdk = await charger(SDK_API_KEY);
  } catch (cause) {
    throw sdkAbsent(mode, SDK_API_KEY, cause);
  }
  const Anthropic = sdk["default"] ?? sdk["Anthropic"];
  if (typeof Anthropic !== "function") throw sdkAbsent(mode, SDK_API_KEY, undefined);
  const client = new (Anthropic as new (o: { apiKey: string }) => unknown)({ apiKey: clef });
  return {
    mode,
    gateway: createApiKeyGateway({ client: client as never, journal: options.journal }),
  };
}

/**
 * La clé Anthropic, lue au même endroit et avec les mêmes règles que toutes les autres
 * (docs/18 §1) : permissions refusées si elle est lisible au-delà de son propriétaire,
 * valeur détourée, fichier vide = clé ABSENTE.
 *
 * L'absence LÈVE ici, contrairement aux clés tierces du banc d'essai : celles-là rendent un
 * connecteur indisponible, celle-ci est la seule façon d'écrire quoi que ce soit dans le
 * mode demandé.
 */
function cleAnthropic(secretsDir: string): string {
  // `loadSecrets` porte le refus des permissions trop ouvertes et accepte un dossier
  // absent ; `require` porte le message qui dit exactement où déposer le fichier.
  return loadSecrets(secretsDir).require("anthropic");
}
