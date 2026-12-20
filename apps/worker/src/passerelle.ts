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
 * ÉTAT RÉEL, à dire sans détour : le SDK de l'API est installé (dépendance de `packages/llm`),
 * celui de l'agent (mode forfait) ne l'est pas, et le mode réel n'a jamais été exécuté contre
 * le vrai service (BLOCKED B-002). Ce module rend le chemin ATTEIGNABLE et l'échec EXPLICITE ;
 * il ne peut pas prouver qu'un appel facturé aboutit. C'est un des points du retour à
 * l'humain de docs/17 §6.
 */

import { BookForgeError, type BookForgeConfig, type LlmMode } from "@bookforge/shared";
import {
  chargerSdkAnthropic,
  createApiKeyGateway,
  createClaudeMaxGateway,
  createMockGateway,
  creerClientAnthropic,
  lireClesAnthropic,
  verifierEnvironnementForfait,
  resolveModelNouveauLivre,
  type CleAnthropic,
  type DemandeReserve,
  type GardeDepense,
  type LlmGateway,
  type LlmJournal,
} from "@bookforge/llm";
import { loadSecrets } from "@bookforge/shared";

/**
 * `@anthropic-ai/sdk` est une dépendance de `@bookforge/llm` (version figée) : seul ce paquet
 * sait le résoudre, par `chargerSdkAnthropic`. Le SDK de l'agent (mode forfait) reste, lui,
 * chargé par un spécificateur VARIABLE : il n'est pas dans les dépendances du dépôt, et son
 * absence doit se voir à l'exécution, avec un message qui dit quoi installer.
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
  /** Environnement lu pour les clés et pour le garde-fou du mode forfait (défaut : `process.env`). */
  env?: Readonly<Record<string, string | undefined>>;
  /**
   * La GARDE D'ARGENT (tâche 2.4-a). OBLIGATOIRE en mode `api-key`, le seul où chaque appel est
   * facturé : sans elle, un livre pourrait dépenser sans plafond. Absente = `CONFIG_INVALID`.
   * En forfait (`claude-max`) rien ne se paie à l'appel : aucune réserve, 0 $.
   */
  garde?: GardeDepense;
  /**
   * Garde du FORFAIT (PR 48, point 10) : appelée avant chaque appel du mode `claude-max`
   * (échéance, demande en attente). Elle ne règle aucune dépense ; un refus empêche l'envoi.
   */
  avantForfait?: (demande: DemandeReserve) => Promise<void>;
  /**
   * Modèles : `anciens` (défaut, un livre déjà lancé garde les siens) ou `nouveaux` (Opus 5.5 et
   * Sonnet 5.5, pour un livre neuf). Sans ce choix, un livre neuf partirait sur les anciens.
   */
  modeles?: "anciens" | "nouveaux";
  /**
   * Génération de modèles PAR RUN (2.4-b) : lue avant chaque appel dans le marqueur du run
   * (`run.ts`). Un livre neuf part sur les nouveaux modèles, un livre commencé garde les siens,
   * une étape reprise garde ceux du début de son livre. Prioritaire sur `modeles` pour « nouveaux ».
   */
  modelesDuRun?: (runId: string | undefined) => Promise<"anciens" | "nouveaux">;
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
  const env = options.env ?? process.env;
  // SDK de l'API : résolu par `@bookforge/llm`. SDK de l'agent : spécificateur variable.
  const charger =
    options.charger ??
    ((specifier: string) =>
      specifier === SDK_API_KEY
        ? chargerSdkAnthropic()
        : (import(specifier) as Promise<Record<string, unknown>>));

  if (mode === "mock") {
    // Le mock journalise AUSSI : c'est la seule façon que le journal soit exercé par le
    // Livre d'Or et par les tests d'intégration. Un journal branché uniquement en mode réel
    // serait un journal jamais testé — donc un journal dont on ignore s'il écrit.
    return { mode, gateway: createMockGateway({ journal: options.journal }) };
  }

  if (mode === "claude-max") {
    // AVANT toute chose : une clé d'API dans l'environnement ferait FACTURER l'appel.
    verifierEnvironnementForfait(env);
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
      gateway: createClaudeMaxGateway({
        query: query as never,
        journal: options.journal,
        env,
        ...(options.avantForfait === undefined
          ? {}
          : {
              avant: async ({ request, model }) => {
                await options.avantForfait?.({
                  ...(request.meta.runId === undefined ? {} : { runId: request.meta.runId }),
                  ...(request.meta.stepKey === undefined ? {} : { stepKey: request.meta.stepKey }),
                  promptKey: request.promptKey,
                  compte: "forfait",
                  model,
                  montantMax: 0n,
                });
              },
            }),
        // Même choix de modèles que `api-key` : deux modèles dans un même livre changeraient
        // sa voix en cours de route (2.4-b).
        ...(options.modeles === "nouveaux" ? { modelResolver: resolveModelNouveauLivre } : {}),
        ...(options.modelesDuRun === undefined ? {} : { modelesDuRun: options.modelesDuRun }),
      }),
    };
  }

  // `api-key` (ADR-8 : le repli facturé à l'appel, choisi explicitement).
  // AVANT toute lecture de clé : sans garde d'argent, rien ne part.
  if (options.garde === undefined) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      "Mode « api-key » : la garde d'argent est obligatoire (plafond et réserve avant chaque " +
        "appel facturé). Aucun appel n'est possible sans elle.",
      { mode },
    );
  }
  const cles = clesAnthropic(env, options.secretsDir);
  let sdk: Record<string, unknown>;
  try {
    sdk = await charger(SDK_API_KEY);
  } catch (cause) {
    throw sdkAbsent(mode, SDK_API_KEY, cause);
  }
  // Valide tout de suite que le SDK expose bien un client (échec explicite, pas à l'appel).
  creerClientAnthropic(sdk, cles[0]!);
  return {
    mode,
    gateway: createApiKeyGateway({
      cles,
      creerClient: (cle) => creerClientAnthropic(sdk, cle),
      journal: options.journal,
      garde: options.garde,
      ...(options.modeles === "nouveaux" ? { modelResolver: resolveModelNouveauLivre } : {}),
      ...(options.modelesDuRun === undefined ? {} : { modelesDuRun: options.modelesDuRun }),
      // La bascule se voit : le journal ne cite que A, B ou C, jamais une clé.
      log: (message) => console.warn(`[bookforge] clés Anthropic — ${message}`),
    }),
  };
}

/**
 * Les clés A, B, C : `ANTHROPIC_API_KEY`, `ANTHROPIC_API_KEY_2`, `ANTHROPIC_API_KEY_3`.
 *
 * Le secret « anthropic » (docs/18 §1, lecture historique) tient lieu de clé A SEULEMENT si la
 * variable est absente. Ses règles sont inchangées : permissions trop ouvertes = refus. Son
 * ABSENCE ne bloque que s'il n'existe aucune autre clé ; l'erreur dit alors où déposer le fichier.
 */
function clesAnthropic(
  env: Readonly<Record<string, string | undefined>>,
  secretsDir: string,
): [CleAnthropic, ...CleAnthropic[]] {
  let secretA: string | undefined;
  if ((env["ANTHROPIC_API_KEY"] ?? "").trim() === "") {
    const secrets = loadSecrets(secretsDir);
    secretA = secrets.get("anthropic");
    if (secretA === undefined && lireClesAnthropic(env).length === 0) {
      // Aucune clé nulle part : `require` porte le message qui dit où déposer le fichier.
      secretA = secrets.require("anthropic");
    }
  }
  const cles = lireClesAnthropic(env, secretA);
  const [premiere, ...suite] = cles;
  if (!premiere) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      "Mode « api-key » : aucune clé Anthropic (ANTHROPIC_API_KEY, ANTHROPIC_API_KEY_2, " +
        "ANTHROPIC_API_KEY_3, ou le secret « anthropic »).",
    );
  }
  return [premiere, ...suite];
}
