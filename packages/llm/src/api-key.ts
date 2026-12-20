/**
 * `ApiKeyGateway` — repli ADR-10, MÊME INTERFACE que `ClaudeMaxGateway`.
 *
 * « Si Anthropic fait évoluer les règles d'usage de l'Agent SDK sous abonnement, basculer
 * `ApiKeyGateway` est un changement de CONFIG, pas de code » (ADR-10, docs/19 R2). C'est
 * seulement ici qu'on parle à l'API facturée, et seulement sur décision explicite.
 *
 * Contrat de l'API Messages tel qu'il est aujourd'hui — et il a changé, d'où ces rappels :
 * `temperature`, `top_p`, `top_k` sont REFUSÉS (400) sur les modèles courants, et
 * `thinking.budget_tokens` aussi ; la profondeur de réflexion se règle par
 * `output_config.effort` avec `thinking: {type:"adaptive"}`.
 */

import { readFile } from "node:fs/promises";
import { BookForgeError } from "@bookforge/shared";
import { createGateway, type GatewayOptions, type LlmTransport } from "./gateway";
import { imageMediaType, SYSTEM_PROMPT } from "./claude-max";
import { BasculeCles, type CleAnthropic } from "./cles-anthropic";
import type { LlmJournal } from "./journal";
import { plafondSortie } from "./models";
import { ErreurGarde, erreurMotif, type GardeDepense, type SoldeAppel } from "./garde";
import { marquerFluxCommence, statutHttp, suivreJetonsPayes } from "./retry";
import { RECHERCHES_MAX, coutMaximal, coutReel } from "./tarifs";
import type { LlmQueue } from "./queue";
import type { LlmGateway, LlmMeta, LlmRequest, LlmTokens } from "./types";

/** Message final du SDK (forme minimale : le repli ne doit pas imposer ses types). */
export interface ApiMessage {
  content: { type: string; text?: string }[];
  usage?: {
    /** Recherches web faites par le service : 0,01 $ chacune. */
    server_tool_use?: { web_search_requests?: number } | null;
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number | null;
    cache_read_input_tokens?: number | null;
  };
  stop_reason?: string | null;
  model?: string;
  /** Conteneur d'exécution des outils serveur : à renvoyer tel quel après `pause_turn`. */
  container?: { id?: string } | null;
}

/** Flux du SDK : on l'itère (le premier évènement marque « le flux a commencé »), puis `finalMessage`. */
export interface MessagesStream extends AsyncIterable<unknown> {
  finalMessage(): Promise<ApiMessage>;
}

/**
 * Forme minimale du SDK API. Déclarée ici pour que `packages/llm` reste testable avec un FAUX
 * client : aucun test n'appelle l'API facturée.
 */
export interface MessagesClient {
  messages: {
    stream(body: Record<string, unknown>, options?: { signal?: AbortSignal }): MessagesStream;
  };
}

export interface ApiKeyOptions {
  /** Client unique (compte A, sans bascule). Compatibilité ; préférer `cles` + `creerClient`. */
  client?: MessagesClient;
  /** Clés A, B, C dans l'ordre (voir `lireClesAnthropic`). */
  cles?: readonly CleAnthropic[];
  /** Fabrique le client d'UNE clé (le SDK, avec `maxRetries: 0`). */
  creerClient?: (cle: CleAnthropic) => MessagesClient;
  /** État de bascule partagé entre passerelles du même processus ; sinon un état neuf. */
  bascule?: BasculeCles;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  /** Journal technique de la bascule : ne reçoit que « A », « B » ou « C », jamais une clé. */
  log?: (message: string) => void;
  journal?: LlmJournal;
  queue?: LlmQueue;
  availableModels?: readonly string[];
  timeoutMs?: number;
  maxTokens?: number;
  /**
   * Garde d'argent : réserve avant CHAQUE appel payant, solde après. Obligatoire en mode réel
   * (`passerelleDuMode`) ; facultative ici pour que les tests de transport n'aient pas de base.
   */
  garde?: GardeDepense;
  /** Résolution intention → modèle (défaut : anciens modèles ; `resolveModelNouveauLivre` pour un livre neuf). */
  modelResolver?: GatewayOptions["modelResolver"];
  /** Génération de modèles par run (2.4-b) : voir `GatewayOptions.modelesDuRun`. */
  modelesDuRun?: GatewayOptions["modelesDuRun"];
}

/** Ce que l'appelant fournit à la conversation : la meta, la clé de prompt et l'effort. */
interface ContexteAppel {
  meta: LlmMeta;
  promptKey: string;
  effort: "low" | "medium" | "high";
}

/** Continuations `pause_turn` autorisées après l'appel initial. */
export const MAX_PAUSE_TURN = 5;

interface ResultatConversation {
  text: string;
  approxTokens?: number;
  tokens: LlmTokens;
  stopReason: string;
}

const ZERO: LlmTokens = {
  inputTokens: 0,
  outputTokens: 0,
  cacheCreationTokens: 0,
  cacheReadTokens: 0,
};

function jetonsDe(message: ApiMessage, compte: string, modele: string): LlmTokens {
  return {
    inputTokens: message.usage?.input_tokens ?? 0,
    outputTokens: message.usage?.output_tokens ?? 0,
    cacheCreationTokens: message.usage?.cache_creation_input_tokens ?? 0,
    cacheReadTokens: message.usage?.cache_read_input_tokens ?? 0,
    model: message.model ?? modele,
    compte,
  };
}

function somme(a: LlmTokens, b: LlmTokens): LlmTokens {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheCreationTokens: a.cacheCreationTokens + b.cacheCreationTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    model: b.model ?? a.model,
    compte: b.compte ?? a.compte,
  };
}

/** Jetons PAYÉS d'une conversation : appels finis, plus le flux en cours (jamais les deux). */
interface Suivi {
  /** Somme des appels déjà terminés. */
  jetons: LlmTokens;
  termines: number;
  /** Usage cumulé du flux en cours (`message_start`, `message_delta`) ; vidé à la fin de l'appel. */
  encours?: Partial<Record<keyof LlmTokens, number>>;
  /**
   * Caractères reçus dans le flux en cours, tant que le service n'a pas donné le compte de
   * sortie. `message_delta` n'arrive qu'à la FIN d'un flux : coupé avant, il ne reste que le
   * `output_tokens: 1` du départ, et des milliers de jetons payés disparaîtraient.
   */
  caracteres?: number;
  /** Vrai quand `message_delta` a donné le compte de sortie du flux en cours. */
  sortieConnue?: boolean;
}

/**
 * Caractères par jeton pour ESTIMER une sortie interrompue. Volontairement bas : mieux vaut
 * compter un peu trop qu'oublier de l'argent.
 */
const CARACTERES_PAR_JETON = 3;

function totalPaye(suivi: Suivi): LlmTokens | undefined {
  const caracteres = suivi.caracteres ?? 0;
  if (suivi.termines === 0 && suivi.encours === undefined && caracteres === 0) return undefined;
  const e = suivi.encours ?? {};
  // Limite connue : une réflexion que le service ne transmet pas dans le flux reste invisible,
  // donc sous-comptée. Tout flux coupé avant son compte de sortie est marqué « estimé », même
  // sans aucun caractère reçu, pour ne pas passer pour un chiffre exact.
  const fluxOuvert = suivi.encours !== undefined || caracteres > 0;
  const sortie = Math.max(e.outputTokens ?? 0, Math.ceil(caracteres / CARACTERES_PAR_JETON));
  return {
    ...suivi.jetons,
    inputTokens: suivi.jetons.inputTokens + (e.inputTokens ?? 0),
    outputTokens: suivi.jetons.outputTokens + sortie,
    cacheCreationTokens: suivi.jetons.cacheCreationTokens + (e.cacheCreationTokens ?? 0),
    cacheReadTokens: suivi.jetons.cacheReadTokens + (e.cacheReadTokens ?? 0),
    ...(fluxOuvert && !suivi.sortieConnue ? { sortieEstimee: true as const } : {}),
  };
}

/** Taille du texte porté par un `content_block_delta` (texte, réflexion, JSON d'outil). */
function tailleDelta(delta: unknown): number {
  if (typeof delta !== "object" || delta === null) return 0;
  const d = delta as Record<string, unknown>;
  return [d.text, d.thinking, d.partial_json].reduce<number>(
    (total, valeur) => total + (typeof valeur === "string" ? valeur.length : 0),
    0,
  );
}

/** Met à jour l'usage du flux en cours depuis un évènement du flux. */
function suivreEvenement(suivi: Suivi, evenement: unknown): void {
  if (typeof evenement !== "object" || evenement === null) return;
  const e = evenement as {
    type?: unknown;
    message?: { usage?: unknown };
    usage?: unknown;
    delta?: unknown;
  };
  if (e.type === "content_block_delta") {
    suivi.caracteres = (suivi.caracteres ?? 0) + tailleDelta(e.delta);
    return;
  }
  let usage: unknown;
  if (e.type === "message_start") usage = e.message?.usage;
  else if (e.type === "message_delta") usage = e.usage;
  else return;
  if (typeof usage !== "object" || usage === null) return;
  const u = usage as Record<string, unknown>;
  const lu = (nom: string): number | undefined =>
    typeof u[nom] === "number" ? (u[nom] as number) : undefined;
  // Les valeurs d'un `message_delta` sont CUMULÉES : elles remplacent, elles ne s'ajoutent pas.
  const courant = suivi.encours ?? {};
  // Le service a donné le vrai compte de sortie : l'estimation n'a plus lieu d'être.
  if (e.type === "message_delta" && lu("output_tokens") !== undefined) {
    suivi.caracteres = 0;
    suivi.sortieConnue = true;
  }
  suivi.encours = {
    inputTokens: lu("input_tokens") ?? courant.inputTokens,
    outputTokens: lu("output_tokens") ?? courant.outputTokens,
    cacheCreationTokens: lu("cache_creation_input_tokens") ?? courant.cacheCreationTokens,
    cacheReadTokens: lu("cache_read_input_tokens") ?? courant.cacheReadTokens,
  };
}

/** Refus du modèle : erreur dédiée, payée, jamais réessayée ni rebasculée. */
function erreurRefus(promptKey: string, jetons: LlmTokens): Error {
  return Object.assign(
    erreurPayee(
      `Le modèle a refusé de répondre à « ${promptKey} » (refusal).`,
      { promptKey, stopReason: "refusal" },
      jetons,
    ),
    { refus: true as const },
  );
}

/** Erreur « payée » : elle porte les jetons consommés pour que la passerelle les remonte. */
function erreurPayee(message: string, details: Record<string, unknown>, jetons: LlmTokens): Error {
  return Object.assign(new BookForgeError("LLM_OUTPUT_INVALID", message, details), {
    usage: jetons,
  });
}

/** Codes réseau qui prouvent que la requête n'est JAMAIS partie (donc rien à payer). */
const CODES_RIEN_PARTI: ReadonlySet<string> = new Set(["ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN"]);

/** Cherche le code réseau le long de la chaîne `cause` (le SDK enveloppe l'erreur système). */
function rienNePeutPartir(erreur: unknown): boolean {
  let courant: unknown = erreur;
  for (let i = 0; i < 5 && typeof courant === "object" && courant !== null; i += 1) {
    const code = (courant as { code?: unknown }).code;
    if (typeof code === "string" && CODES_RIEN_PARTI.has(code)) return true;
    courant = (courant as { cause?: unknown }).cause;
  }
  return false;
}

/** Entrée et sortie chiffrées ; les champs de cache absents valent 0 sans ambiguïté. */
function usageComplet(usage: ApiMessage["usage"]): boolean {
  return (
    usage !== undefined &&
    usage !== null &&
    typeof usage.input_tokens === "number" &&
    typeof usage.output_tokens === "number"
  );
}

export class ApiKeyTransport implements LlmTransport {
  readonly name = "api-key";
  /** Un délai dépassé se réessaie (borné par `retry.ts`) : c'est l'API facturée qui rame. */
  readonly retryOnTimeout = true;
  readonly #fournisseurs: ReadonlyMap<string, MessagesClient>;
  readonly #bascule: BasculeCles;
  readonly #maxTokens: number;
  readonly #garde?: GardeDepense;
  readonly #log: (message: string) => void;

  constructor(options: {
    cles: readonly CleAnthropic[];
    creerClient: (cle: CleAnthropic) => MessagesClient;
    bascule?: BasculeCles;
    now?: () => Date;
    log?: (message: string) => void;
    maxTokens?: number;
    garde?: GardeDepense;
  }) {
    this.#garde = options.garde;
    this.#log = options.log ?? (() => undefined);
    const clients = new Map<string, MessagesClient>();
    for (const cle of options.cles) clients.set(cle.compte, options.creerClient(cle));
    this.#fournisseurs = clients;
    this.#bascule =
      options.bascule ??
      new BasculeCles({ cles: options.cles, now: options.now, log: options.log });
    this.#maxTokens = options.maxTokens ?? 16_000;
  }

  async send(input: {
    request: LlmRequest;
    model: string;
    correction?: string;
    signal?: AbortSignal;
  }): Promise<{
    text: string;
    approxTokens?: number;
    tokens?: LlmTokens;
    stopReason?: string;
  }> {
    const { request } = input;
    const prompt = input.correction
      ? `${request.compiled}\n\n---\nCORRECTION EXIGÉE : ${input.correction}`
      : request.compiled;

    // Les images (J11, docs/05 §1) passent en blocs de contenu — une chaîne simple ne peut
    // pas les porter. Le texte vient EN PREMIER : c'est l'ordre recommandé pour que le
    // modèle sache ce qu'il doit faire des images qui suivent.
    const content: unknown[] = [{ type: "text", text: prompt }];
    for (const attachment of request.attachments ?? []) {
      content.push({
        type: "image",
        source: {
          type: "base64",
          media_type: imageMediaType(attachment.path),
          data: await readFile(attachment.path, { encoding: "base64" }),
        },
      });
    }

    const amorce: Record<string, unknown>[] = [
      { role: "user", content: content.length === 1 ? prompt : content },
    ];
    const outils = request.tools?.includes("web_search")
      ? [{ type: "web_search_20260209", name: "web_search", max_uses: RECHERCHES_MAX }]
      : undefined;

    // Toute la conversation (relance `max_tokens`, continuations `pause_turn`) reste sur UNE
    // clé : la bascule ne rejoue que si la clé échoue pour une raison de compte.
    return this.#bascule.executer((cle) =>
      this.#conversation(cle, input.model, amorce, outils, input.signal, {
        meta: request.meta,
        promptKey: request.promptKey,
        effort: request.effort ?? "high",
      }),
    );
  }

  /**
   * Garde-fou d'argent : si des appels de la conversation ont déjà ABOUTI (donc été payés), une
   * erreur ultérieure porte leurs jetons et est marquée `enFlux` — ni bascule, ni renvoi
   * automatique qui repaierait le travail déjà fait.
   */
  async #conversation(
    cle: CleAnthropic,
    model: string,
    amorce: Record<string, unknown>[],
    outils: unknown[] | undefined,
    signal: AbortSignal | undefined,
    contexte: ContexteAppel,
  ): Promise<ResultatConversation> {
    const suivi: Suivi = {
      jetons: { ...ZERO, model, compte: cle.compte } as LlmTokens,
      termines: 0,
    };
    // Si le délai tombe, l'erreur d'abandon (créée par `withTimeout`) va chercher ce total.
    suivreJetonsPayes(signal, () => totalPaye(suivi));
    try {
      return await this.#conversationBrute(cle, model, amorce, outils, signal, contexte, suivi);
    } catch (erreur) {
      const paye = totalPaye(suivi);
      if (paye && typeof erreur === "object" && erreur !== null) {
        // Appel fini ou flux entamé : c'est payé, donc ni bascule ni renvoi automatique.
        const e = erreur as { usage?: LlmTokens; enFlux?: boolean };
        e.usage ??= paye;
        e.enFlux = true;
      }
      throw erreur;
    }
  }

  async #conversationBrute(
    cle: CleAnthropic,
    model: string,
    amorce: Record<string, unknown>[],
    outils: unknown[] | undefined,
    signal: AbortSignal | undefined,
    contexte: ContexteAppel,
    suivi: Suivi,
  ): Promise<ResultatConversation> {
    const { promptKey } = contexte;
    const client = this.#fournisseurs.get(cle.compte);
    if (!client) throw new Error(`Compte ${cle.compte} : aucun client configuré.`);

    const messages = [...amorce];
    let maxTokens = this.#maxTokens;
    let relanceMaxTokens = false;
    let continuations = 0;
    let container: string | undefined;
    let jetons: LlmTokens = suivi.jetons;

    for (;;) {
      const body: Record<string, unknown> = {
        model,
        max_tokens: maxTokens,
        system: SYSTEM_PROMPT,
        messages,
        thinking: { type: "adaptive" },
        output_config: { effort: contexte.effort },
      };
      if (outils) body.tools = outils;
      if (container) body.container = container;

      const message = await this.#appelerGarde(cle.compte, client, body, signal, suivi, contexte);
      jetons = somme(jetons, jetonsDe(message, cle.compte, model));
      // L'appel est fini : son usage final remplace celui du flux (jamais compté deux fois).
      suivi.jetons = jetons;
      suivi.encours = undefined;
      suivi.caracteres = 0;
      suivi.sortieConnue = false;
      suivi.termines += 1;
      const arret = message.stop_reason ?? "";

      if (arret === "refusal") {
        throw erreurRefus(promptKey, jetons);
      }

      if (arret === "pause_turn") {
        if (continuations >= MAX_PAUSE_TURN) {
          throw erreurPayee(
            `Le modèle est resté en pause (pause_turn) après ${MAX_PAUSE_TURN} continuations pour « ${promptKey} ».`,
            { promptKey, stopReason: arret },
            jetons,
          );
        }
        continuations += 1;
        // Le tour reprend là où il s'est arrêté : on renvoie le contenu reçu tel quel.
        messages.push({ role: "assistant", content: message.content });
        // Les outils serveur tournent dans un conteneur : on le renvoie pour reprendre dedans.
        if (message.container?.id) container = message.container.id;
        continue;
      }

      if (arret === "max_tokens") {
        // Réponse COUPÉE : jamais acceptée, même si le JSON semble complet. Une seule relance,
        // avec une limite plus haute, et seulement si le modèle le permet.
        const plafond = plafondSortie(model);
        if (!relanceMaxTokens && plafond !== undefined && maxTokens < plafond) {
          relanceMaxTokens = true;
          // Directement au plafond du modèle : un chapitre coupé à 16 000 jetons n'a aucune raison
          // d'être coupé de nouveau à 32 000.
          maxTokens = plafond;
          container = undefined;
          // On repart de la même demande : la réponse coupée n'est pas réutilisable.
          messages.length = amorce.length;
          continuations = 0;
          continue;
        }
        throw erreurPayee(
          `Réponse coupée (max_tokens) pour « ${promptKey} » : limite de ${maxTokens} jetons ` +
            (relanceMaxTokens
              ? "atteinte même après relance avec une limite plus haute."
              : "atteinte, et le modèle n'autorise pas de limite plus haute."),
          { promptKey, stopReason: arret, maxTokens },
          jetons,
        );
      }

      if (arret !== "end_turn" && arret !== "stop_sequence") {
        throw erreurPayee(
          `Arrêt inattendu (« ${arret || "absent"} ») pour « ${promptKey} » : réponse non acceptée.`,
          { promptKey, stopReason: arret },
          jetons,
        );
      }

      const text = message.content
        .filter((bloc) => bloc.type === "text" && typeof bloc.text === "string")
        .map((bloc) => bloc.text)
        .join("");
      if (!text.trim()) {
        throw erreurPayee(
          `Réponse vide pour « ${promptKey} ».`,
          { promptKey, stopReason: arret },
          jetons,
        );
      }
      return {
        text,
        approxTokens: jetons.inputTokens + jetons.outputTokens || undefined,
        tokens: jetons,
        stopReason: arret,
      };
    }
  }

  /**
   * LE SEUL ENDROIT où part un appel payant : la garde l'entoure. Un seul `send` peut en faire
   * plusieurs (relance `max_tokens`, `pause_turn`) : chacun réserve et solde pour son compte.
   *
   * Solde :
   * - réponse reçue, quelle que soit sa fin (refus, vide, coupée) : coût réel ;
   * - HTTP 4xx ou 529 reçu avant tout évènement : 0 ;
   * - tout autre cas (réseau, 5xx, délai, flux entamé) : PAS soldé, la réserve reste comptée.
   */
  async #appelerGarde(
    compte: string,
    client: MessagesClient,
    body: Record<string, unknown>,
    signal: AbortSignal | undefined,
    suivi: Suivi,
    contexte: ContexteAppel,
  ): Promise<ApiMessage> {
    const garde = this.#garde;
    if (garde === undefined) return this.#appeler(client, body, signal, suivi);

    const model = String(body["model"]);
    const montantMax = coutMaximal(body, model);
    let id: string;
    try {
      id = await garde.reserver({
        ...(contexte.meta.runId === undefined ? {} : { runId: contexte.meta.runId }),
        ...(contexte.meta.stepKey === undefined ? {} : { stepKey: contexte.meta.stepKey }),
        promptKey: contexte.promptKey,
        compte,
        model,
        montantMax,
      });
    } catch (erreur) {
      // Toute panne de la garde = pas d'appel. Un refus typé passe tel quel ; le reste devient
      // « réserve impossible » (sans détail interne).
      throw erreur instanceof ErreurGarde ? erreur : erreurMotif("reserve_impossible");
    }

    const debut = Date.now();
    const rien = (): SoldeAppel => ({
      cout: 0n,
      jetons: { ...ZERO, model, compte } as LlmTokens,
      recherchesWeb: 0,
      dureeMs: Date.now() - debut,
    });
    // Annulé avant l'envoi : rien ne part, la réserve est rendue.
    if (signal?.aborted === true) {
      await this.#solder(garde, id, rien());
      throw signal.reason instanceof Error
        ? signal.reason
        : Object.assign(new Error("Appel annulé avant l'envoi."), { name: "AbortError" });
    }
    let message: ApiMessage;
    try {
      message = await this.#appeler(client, body, signal, suivi);
    } catch (erreur) {
      const statut = statutHttp(erreur);
      const enFlux = (erreur as { enFlux?: unknown } | null)?.enFlux === true;
      const rienPartiAvecStatut =
        statut !== undefined && ((statut >= 400 && statut < 500) || statut === 529);
      // Adresse introuvable, connexion refusée : la requête n'a jamais quitté la machine.
      if (!enFlux && (rienPartiAvecStatut || rienNePeutPartir(erreur))) {
        await this.#solder(garde, id, rien());
      }
      throw erreur;
    }
    // Sans `usage` complet (entrée ET sortie chiffrées), le vrai coût est INCONNU : solder à 0
    // effacerait de l'argent peut-être dépensé. La réserve reste comptée.
    if (!usageComplet(message.usage)) {
      this.#log(
        "Garde d'argent : la réponse n'a pas d'usage complet ; la réserve de l'appel reste comptée.",
      );
      return message;
    }
    const jetons = jetonsDe(message, compte, model);
    const recherchesWeb = message.usage?.server_tool_use?.web_search_requests ?? 0;
    await this.#solder(garde, id, {
      cout: coutReel({ ...jetons, recherchesWeb }, model),
      jetons,
      recherchesWeb,
      dureeMs: Date.now() - debut,
    });
    return message;
  }

  /** Un solde qui échoue ne perd pas la réponse : la réserve reste comptée, on avertit. */
  async #solder(
    garde: GardeDepense,
    id: string,
    solde: Parameters<GardeDepense["solder"]>[1],
  ): Promise<void> {
    try {
      await garde.solder(id, solde);
    } catch {
      this.#log(
        "Garde d'argent : le solde d'un appel n'a pas pu être enregistré ; la réserve reste comptée.",
      );
    }
  }

  /** Un appel en flux. Toute erreur APRÈS le premier évènement est marquée `enFlux`. */
  async #appeler(
    client: MessagesClient,
    body: Record<string, unknown>,
    signal: AbortSignal | undefined,
    suivi: Suivi,
  ): Promise<ApiMessage> {
    let flux = false;
    try {
      const stream = client.messages.stream(body, signal ? { signal } : undefined);
      for await (const evenement of stream) {
        suivreEvenement(suivi, evenement);
        flux = true;
        marquerFluxCommence(signal);
      }
      return await stream.finalMessage();
    } catch (erreur) {
      if (flux && typeof erreur === "object" && erreur !== null) {
        // Pas de nouvel envoi automatique : une partie de la réponse est déjà facturée.
        (erreur as { enFlux?: boolean }).enFlux = true;
      }
      throw erreur;
    }
  }
}

/**
 * Charge `@anthropic-ai/sdk`, dépendance de CE paquet (version figée dans package.json).
 * Le chargement est dynamique : un mode qui n'utilise pas la clé d'API ne paie pas son import.
 */
export function chargerSdkAnthropic(): Promise<Record<string, unknown>> {
  return import("@anthropic-ai/sdk") as unknown as Promise<Record<string, unknown>>;
}

/**
 * Client d'UNE clé. `maxRetries: 0` : le SDK ne réessaie JAMAIS de lui-même — il y a une seule
 * couche de nouvelles tentatives, celle de `retry.ts`, qui sait ce qu'est un quota, un
 * `retry-after` et un flux commencé. Deux couches multiplieraient les essais (et la facture).
 */
export function creerClientAnthropic(
  sdk: Record<string, unknown>,
  cle: CleAnthropic,
): MessagesClient {
  const Anthropic = sdk["default"] ?? sdk["Anthropic"];
  if (typeof Anthropic !== "function") {
    throw new BookForgeError(
      "CONFIG_INVALID",
      "Le paquet « @anthropic-ai/sdk » ne fournit pas de client Anthropic utilisable.",
    );
  }
  // `authToken: null` : le SDK lit sinon ANTHROPIC_AUTH_TOKEN dans l'environnement, et un jeton
  // d'abonnement traînant là ferait partir l'appel sous un autre compte que la clé choisie.
  return new (
    Anthropic as new (o: { apiKey: string; authToken: null; maxRetries: number }) => MessagesClient
  )({
    apiKey: cle.valeur,
    authToken: null,
    maxRetries: 0,
  });
}

export function createApiKeyGateway(options: ApiKeyOptions): LlmGateway {
  const cles: readonly CleAnthropic[] =
    options.cles ?? (options.client ? [{ compte: "A", valeur: "" }] : []);
  const unique = options.client;
  const creerClient =
    options.creerClient ??
    ((): MessagesClient => {
      if (!unique) {
        throw new BookForgeError(
          "CONFIG_INVALID",
          "Passerelle clé d'API : ni `client` ni `creerClient` fourni.",
        );
      }
      return unique;
    });
  if (cles.length === 0) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      "Passerelle clé d'API : aucune clé Anthropic (ANTHROPIC_API_KEY, _2, _3 ou secret « anthropic »).",
    );
  }
  const log = options.log;
  return createGateway({
    transport: new ApiKeyTransport({
      cles,
      creerClient,
      bascule: options.bascule,
      now: options.now,
      log: log ? (m) => log(m) : undefined,
      maxTokens: options.maxTokens,
      garde: options.garde,
    }),
    journal: options.journal,
    queue: options.queue,
    availableModels: options.availableModels,
    modelResolver: options.modelResolver,
    modelesDuRun: options.modelesDuRun,
    timeoutMs: options.timeoutMs,
    now: options.now,
    sleep: options.sleep,
  });
}
