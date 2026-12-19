/**
 * Politique commune des passerelles (docs/05 §2 à §4).
 *
 * `ClaudeMaxGateway`, `ApiKeyGateway` et `MockGateway` ne diffèrent QUE par la façon
 * d'obtenir du texte. Tout le reste — file sérialisée, délai, retries, détection de quota,
 * sortie structurée avec relance unique, journalisation — est ici, écrit une seule fois.
 * Une politique dupliquée trois fois divergerait, et c'est précisément la partie qui
 * touche au quota : elle doit être identique partout.
 */

import { BookForgeError } from "@bookforge/shared";
import type { MotifGarde } from "./garde";
import type { LlmJournal } from "./journal";
import { noopJournal, tolerantJournal } from "./journal";
import { getSharedQueue, type LlmQueue } from "./queue";
import { isQuotaExhausted, parseResetHint, quotaRetryAt } from "./quota";
import { resolveModel, resolveModelNouveauLivre, type ResolvedModel } from "./models";
import { DEFAULT_TIMEOUT_MS, estPassagere, isTransient, withRetry, withTimeout } from "./retry";
import type { LlmFailure, LlmGateway, LlmRequest, LlmResult, LlmTokens, LlmUsage } from "./types";

/** Ce qu'une passerelle concrète doit savoir faire : rendre du texte, ou lever. */
export interface LlmTransport {
  readonly name: string;
  send(input: {
    request: LlmRequest;
    /** Modèle réellement demandé, déjà résolu. */
    model: string;
    /** Consigne de correction, présente uniquement à la relance de schéma. */
    correction?: string;
    /** Annulé au dépassement du délai : un transport qui le respecte coupe vraiment l'appel. */
    signal?: AbortSignal;
  }): Promise<{
    text: string;
    approxTokens?: number;
    /** Jetons séparés, quand le transport les connaît (API facturée). */
    tokens?: LlmTokens;
    /**
     * Raison d'arrêt rendue par le service. Quand elle est connue, la troncature n'est PLUS
     * devinée sur un JSON non refermé : le transport a déjà tranché.
     */
    stopReason?: string;
  }>;
  /** Vrai si un délai dépassé se réessaie (borné par `retry.ts`). Absent : pas de relance. */
  readonly retryOnTimeout?: boolean;
}

/** Les jetons que porte une erreur levée par un transport (refus, vide, coupé). */
function tokensDeLErreur(error: unknown): LlmTokens | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const brut = (error as { usage?: unknown }).usage;
  if (typeof brut !== "object" || brut === null) return undefined;
  const t = brut as Partial<LlmTokens>;
  if (typeof t.inputTokens !== "number" || typeof t.outputTokens !== "number") return undefined;
  return {
    inputTokens: t.inputTokens,
    outputTokens: t.outputTokens,
    cacheCreationTokens: t.cacheCreationTokens ?? 0,
    cacheReadTokens: t.cacheReadTokens ?? 0,
    model: t.model,
    compte: t.compte,
    ...(t.sortieEstimee ? { sortieEstimee: true as const } : {}),
  };
}

function additionner(a: LlmTokens | undefined, b: LlmTokens | undefined): LlmTokens | undefined {
  if (!a) return b;
  if (!b) return a;
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheCreationTokens: a.cacheCreationTokens + b.cacheCreationTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    model: b.model ?? a.model,
    compte: b.compte ?? a.compte,
    ...(a.sortieEstimee || b.sortieEstimee ? { sortieEstimee: true as const } : {}),
  };
}

export interface GatewayOptions {
  transport: LlmTransport;
  queue?: LlmQueue;
  journal?: LlmJournal;
  /** Modèles réellement accessibles ; absent = on laisse le service trancher. */
  availableModels?: readonly string[];
  /**
   * Résolution INTENTION → modèle réel. Défaut : le mapping Claude de `models.ts`
   * (docs/05 §3), qui reste la règle pour toutes les passerelles Claude.
   *
   * Le point d'extension existe pour les connecteurs TIERS du banc d'essai (docs/10 §5) :
   * sans lui, la politique commune demandait `claude-sonnet-5` à OpenAI — un appel facturé
   * perdu à coup sûr, et un `resolvedModel` MENTEUR imprimé dans le livre à la ligne
   * « testé sur … ». Le mapping reste central par fournisseur ; c'est la POLITIQUE (file,
   * délais, retries, sortie structurée, journal) qui est mutualisée, jamais les noms.
   */
  modelResolver?: (intent: LlmRequest["model"], available?: readonly string[]) => ResolvedModel;
  /**
   * Génération de modèles d'un RUN (2.4-b) : « nouveaux » (Opus 5.5, Sonnet 5.5) pour un livre
   * créé après le changement, « anciens » pour un livre déjà commencé. Lue avant chaque appel,
   * donc une étape reprise garde le modèle du début de son livre. Absent, sans run, ou en
   * panne : anciens modèles (le comportement d'avant). Prioritaire sur `modelResolver`
   * seulement quand il rend « nouveaux ».
   */
  modelesDuRun?: (runId: string | undefined) => Promise<"anciens" | "nouveaux">;
  timeoutMs?: number;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Extrait l'objet JSON d'une réponse. Un modèle encadre volontiers sa sortie de
 * ```` ```json ```` ou d'une phrase d'introduction : refuser ces réponses ferait échouer
 * des sorties parfaitement exploitables et consommerait une relance pour rien.
 */
/**
 * Première sous-chaîne équilibrée `open…close`, en ignorant les délimiteurs situés à
 * l'intérieur d'une chaîne JSON (et les guillemets échappés).
 */
function firstBalanced(text: string, open: string, close: string): string | undefined {
  const start = text.indexOf(open);
  if (start === -1) return undefined;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (char === open) depth += 1;
    else if (char === close) {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return undefined;
}

export interface ExtractJsonOptions {
  /**
   * Nomme « COUPÉE » une réponse dont le JSON ne se referme pas (défaut : oui). À désactiver
   * quand le transport connaît le `stop_reason` : la coupure est alors décidée par lui, et un
   * JSON invalide en fin de tour normale n'est pas une réponse coupée.
   */
  devinerCoupure?: boolean;
}

export function extractJson(text: string, options: ExtractJsonOptions = {}): unknown {
  // `String(text ?? "")` : la garantie annoncée est « ne lève qu'une BookForgeError ».
  // Un appelant qui passerait `undefined` obtenait un `TypeError` sur `.trim()`.
  const trimmed = String(text ?? "").trim();
  const candidates: string[] = [trimmed];

  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced?.[1]) candidates.push(fenced[1].trim());

  /**
   * Premier objet/tableau ÉQUILIBRÉ, en respectant les chaînes. La stratégie naïve
   * « première `{` … dernière `}` » échouait dès qu'une accolade traînait après l'objet —
   * cas fréquent quand le modèle commente sa sortie (« Remarque : { voir plus haut } ») —
   * et faisait payer une relance pour un JSON pourtant parfaitement exploitable.
   *
   * LA FORME DU DOCUMENT DÉCIDE DES CANDIDATS, et c'est une correction, pas un détail
   * (D-114). Les deux formes étaient essayées à la suite, quoi qu'annonce le texte. Sur une
   * réponse TRONQUÉE commençant par `{`, l'objet racine ne s'équilibrait jamais — mais le
   * premier TABLEAU interne, lui, s'équilibrait très bien. `extractJson` rendait donc
   * silencieusement le contenu d'un champ à la place du document.
   *
   * Mesuré le 2026-08-15 sur `S6-mecaniques-bestseller` : le modèle s'arrête après
   * `centralMantra`, deux clés sur six. La passerelle rend le tableau `signatureConcepts`,
   * zod répond « (racine) : Expected object, received array », et la relance ORDONNE au
   * modèle de corriger une faute qu'il n'a pas commise — il n'a jamais rendu de tableau, il
   * a été coupé. Trois tentatives, trois fois le même malentendu, run mort.
   *
   * Un document qui s'ouvre par `{` ne peut donc plus être « rattrapé » en tableau.
   */
  const debutObjet = trimmed.indexOf("{");
  const debutTableau = trimmed.indexOf("[");
  // La forme retenue est celle qui S'OUVRE EN PREMIER, et non celle qui finit par
  // s'équilibrer. Se fier au premier caractère aurait suffi pour le cas mesuré, mais pas
  // pour une réponse précédée d'une phrase — fréquent — où le document commence plus loin.
  const documentEstUnTableau =
    debutTableau !== -1 && (debutObjet === -1 || debutTableau < debutObjet);
  const [open, close] = documentEstUnTableau ? (["[", "]"] as const) : (["{", "}"] as const);
  const balanced = firstBalanced(trimmed, open, close);
  if (balanced) candidates.push(balanced);

  // Repli : de la première ouverture à la dernière fermeture, pour les sorties dont le
  // préambule contient lui-même une accolade non appariée.
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      /* candidat suivant */
    }
  }
  /**
   * NOMMER LA TRONCATURE (D-114). Une réponse qui s'ouvre bien et ne se referme jamais n'a
   * pas « un JSON invalide » : elle a été COUPÉE. La distinction n'est pas cosmétique, car
   * ce message part au modèle dans la consigne de relance : lui dire que son JSON est
   * illisible l'invite à le réécrire pareil, lui dire qu'il a été coupé l'invite à le
   * raccourcir. C'est la différence entre trois tentatives perdues et une qui aboutit.
   */
  if (options.devinerCoupure !== false && balanced === undefined && trimmed.includes(open)) {
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `La réponse a été COUPÉE avant la fin : le « ${open} » ouvrant n'est jamais refermé ` +
        `(${trimmed.length} caractères reçus). Rends le MÊME document, complet et refermé, ` +
        `en abrégeant les textes libres — pas en changeant sa forme.`,
      { preview: trimmed.slice(-200), longueur: trimmed.length, tronquee: true },
    );
  }
  throw new BookForgeError("LLM_OUTPUT_INVALID", "La réponse ne contient aucun JSON exploitable.", {
    preview: trimmed.slice(0, 200),
  });
}

/**
 * Le délai d'un appel dépend du MÉTIER de l'étape, pas d'un chiffre unique.
 *
 * docs/05 §4 fixe quinze minutes par défaut, et c'est large pour ce que fait la plupart des
 * étapes : un appel, une réponse structurée. Une étape de RECHERCHE fait autre chose — elle
 * ouvre des pages, lit, recoupe, et chaque consultation coûte un aller-retour réseau. Le
 * 2026-08-10, `R3` et `R4` sont mortes trois fois chacune sur le plafond de tours ; le relever
 * sans toucher au délai n'aurait fait que déplacer l'échec de quelques minutes plus loin, et
 * l'aurait rendu plus cher — un abandon à la quinzième minute jette tout le travail des
 * quatorze précédentes.
 *
 * Quarante-cinq minutes : ce n'est pas une durée attendue, c'est le moment où l'on décide
 * qu'un appel ne reviendra plus. Une étape outillée qui n'a pas fini au bout de trois quarts
 * d'heure ne cherche plus, elle tourne en rond.
 */
const DELAI_AVEC_OUTILS_MS = 45 * 60_000;

/**
 * Et le même raisonnement vaut pour un appel SANS outil dont le prompt est long.
 *
 * `W1-chirurgien-du-fond` est mort le 2026-08-11 : « abandonné après 900 s ». La règle
 * « sans outil, le délai par défaut suffit » refaisait l'erreur de `maxTurns`, un chiffre
 * posé sur la FORME de l'appel (outillé ou non) et pas sur son TRAVAIL. Un prompt de
 * 80 000 caractères dont la sortie attendue est un chapitre retravaillé n'est pas une
 * réponse structurée courte. La taille du compilé est le seul indice de travail dont la
 * passerelle dispose ; au-delà de 40 000 caractères, trente minutes — un abandon à la
 * quinzième jette quatorze minutes payées.
 */
const DELAI_PROMPT_LONG_MS = 30 * 60_000;
const SEUIL_PROMPT_LONG = 40_000;

export function delaiDeLAppel(defaut: number, request: LlmRequest): number {
  const outille = (request.tools?.length ?? 0) > 0;
  if (outille) return Math.max(defaut, DELAI_AVEC_OUTILS_MS);
  if (request.compiled.length >= SEUIL_PROMPT_LONG) return Math.max(defaut, DELAI_PROMPT_LONG_MS);
  return defaut;
}

export class Gateway implements LlmGateway {
  readonly #transport: LlmTransport;
  readonly #queue: LlmQueue;
  readonly #journal: LlmJournal;
  readonly #available?: readonly string[];
  readonly #resolveModel: NonNullable<GatewayOptions["modelResolver"]>;
  readonly #modelesDuRun: GatewayOptions["modelesDuRun"];
  readonly #timeoutMs: number;
  readonly #now: () => Date;
  readonly #sleep?: (ms: number) => Promise<void>;

  /**
   * Nombre de quotas consécutifs. Il fait progresser la reprise 15 → 30 → 60 (docs/05 §3)
   * et retombe à zéro dès qu'un appel passe : une limite atteinte hier ne doit pas faire
   * attendre une heure aujourd'hui.
   */
  #quotaStreak = 0;

  constructor(options: GatewayOptions) {
    this.#transport = options.transport;
    // Par défaut LA file du processus, pas une file neuve : voir `getSharedQueue`.
    this.#queue = options.queue ?? getSharedQueue();
    // TOUJOURS enveloppé : une panne d'écriture du journal ne doit jamais transformer un
    // appel DÉJÀ PAYÉ en exception. Le pire cas n'est pas la ligne perdue, c'est le
    // `quota_exhausted` correctement détecté puis effacé par l'échec du journal — la
    // machine à états ne passerait jamais en `paused_quota` et l'appelant relancerait,
    // c'est-à-dire du martèlement (ADR-10) et un double paiement (docs/19 R1).
    this.#journal = tolerantJournal(options.journal ?? noopJournal);
    this.#available = options.availableModels;
    this.#resolveModel = options.modelResolver ?? resolveModel;
    this.#modelesDuRun = options.modelesDuRun;
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.#now = options.now ?? (() => new Date());
    this.#sleep = options.sleep;
  }

  run<T = unknown>(request: LlmRequest): Promise<LlmResult<T>> {
    return this.#queue.run(request.priority ?? "background", () => this.#execute<T>(request));
  }

  async #execute<T>(request: LlmRequest): Promise<LlmResult<T>> {
    const started = this.#now().getTime();
    // Choix par livre (2.4-b). Une panne de lecture ne coûte jamais l'appel : anciens modèles.
    let generation: "anciens" | "nouveaux" = "anciens";
    if (this.#modelesDuRun !== undefined && request.meta.runId !== undefined) {
      try {
        generation = await this.#modelesDuRun(request.meta.runId);
      } catch {
        generation = "anciens";
      }
    }
    const resolved =
      generation === "nouveaux"
        ? resolveModelNouveauLivre(request.model, this.#available)
        : this.#resolveModel(request.model, this.#available);

    let schemaRetries = 0;
    let networkRetries = 0;
    let lastText = "";
    let approxTokens: number | undefined;
    let tokens: LlmTokens | undefined;
    let correction: string | undefined;

    // Deux passages au maximum : l'appel, puis UNE relance citant l'erreur de validation
    // (docs/05 §2). Pas de boucle — docs/05 §4 interdit de « boucler stupidement ».
    for (let pass = 0; pass < 2; pass += 1) {
      let sent: Awaited<ReturnType<LlmTransport["send"]>>;
      try {
        const attempt = await withRetry(
          () =>
            withTimeout(
              (signal) => this.#transport.send({ request, model: resolved.id, correction, signal }),
              delaiDeLAppel(this.#timeoutMs, request),
              request.promptKey,
            ),
          {
            sleep: this.#sleep,
            // Un quota n'est PAS transitoire : le réessayer immédiatement martèlerait le
            // service alors que la fenêtre est fermée (ADR-10). Un délai dépassé ne se
            // réessaie que pour les transports qui le demandent (API facturée).
            isRetryable: (error) =>
              !isQuotaExhausted(error) &&
              (isTransient(error) ||
                (this.#transport.retryOnTimeout === true &&
                  !(error as { enFlux?: unknown }).enFlux &&
                  /abandonné après/.test(String(error)))),
          },
        );
        sent = attempt.value;
        networkRetries += attempt.attempts - 1;
      } catch (error) {
        // Un refus, une réponse vide ou coupée ont été PAYÉS : leurs jetons remontent.
        const payes = tokensDeLErreur(error);
        tokens = additionner(tokens, payes);
        if (payes) approxTokens = (approxTokens ?? 0) + payes.inputTokens + payes.outputTokens;
        return this.#fail<T>(request, resolved, started, error, {
          schemaRetries,
          networkRetries,
          responseText: lastText,
          approxTokens,
          tokens,
        });
      }

      lastText = sent.text;
      tokens = additionner(tokens, sent.tokens);
      // On ADDITIONNE : une relance de schéma est un SECOND appel réellement payé. Écraser
      // le compte ne rapporterait que le dernier, et le modèle de coût-temps du wizard
      // (docs/05 §3, docs/19 R1 « affichage honnête ») sous-évaluerait précisément les
      // appels ratés, qui sont les plus chers.
      if (sent.approxTokens !== undefined) approxTokens = (approxTokens ?? 0) + sent.approxTokens;

      const parsed = this.#validate(request, sent.text, sent.stopReason === undefined);
      if (parsed.ok) {
        this.#quotaStreak = 0;
        const usage = this.#usage(started, resolved, {
          tokens,
          approxTokens,
          schemaRetries,
          networkRetries,
        });
        await this.#journal({
          runId: request.meta.runId,
          stepKey: request.meta.stepKey,
          ...(request.meta.language === undefined ? {} : { language: request.meta.language }),
          promptKey: request.promptKey,
          model: resolved.id,
          request: request.compiled,
          response: sent.text,
          durationMs: usage.durationMs,
          approxTokens,
          outcome: schemaRetries > 0 ? "schema_retry" : "ok",
        });
        return { ok: true, data: parsed.data as T, usage };
      }

      schemaRetries += 1;
      correction = parsed.correction;
    }

    // Deux passages, toujours non conforme : échec TYPÉ remonté à la machine à états.
    return this.#fail<T>(
      request,
      resolved,
      started,
      new BookForgeError("LLM_OUTPUT_INVALID", correction ?? "Sortie non conforme au schéma."),
      { schemaRetries, networkRetries, responseText: lastText, approxTokens, tokens },
    );
  }

  #validate(
    request: LlmRequest,
    text: string,
    devinerCoupure = true,
  ): { ok: true; data: unknown } | { ok: false; correction: string } {
    return validerReponse(request, text, devinerCoupure);
  }

  #usage(
    started: number,
    resolved: { id: string; fellBack: boolean },
    counts: {
      approxTokens?: number;
      schemaRetries: number;
      networkRetries: number;
      tokens?: LlmTokens;
    },
  ): LlmUsage {
    return {
      durationMs: this.#now().getTime() - started,
      approxTokens: counts.approxTokens,
      ...(counts.tokens ? counts.tokens : {}),
      resolvedModel: resolved.id,
      fellBack: resolved.fellBack,
      schemaRetries: counts.schemaRetries,
      networkRetries: counts.networkRetries,
    };
  }

  async #fail<T>(
    request: LlmRequest,
    resolved: { id: string; fellBack: boolean },
    started: number,
    error: unknown,
    counts: {
      schemaRetries: number;
      networkRetries: number;
      responseText: string;
      approxTokens?: number;
      tokens?: LlmTokens;
    },
  ): Promise<LlmResult<T>> {
    const message = error instanceof Error ? error.message : String(error);
    const usage = this.#usage(started, resolved, counts);
    const failure = this.#classify(error, message);

    await this.#journal({
      runId: request.meta.runId,
      stepKey: request.meta.stepKey,
      ...(request.meta.language === undefined ? {} : { language: request.meta.language }),
      promptKey: request.promptKey,
      model: resolved.id,
      request: request.compiled,
      response: counts.responseText,
      durationMs: usage.durationMs,
      // Un échec qui a consommé du quota doit le DIRE : sans cela, le journal enregistre
      // une consommation nulle sur les appels les plus coûteux.
      approxTokens: counts.approxTokens,
      outcome: failure.kind === "quota_exhausted" ? "quota_paused" : "error",
    });

    return { ok: false, failure, usage };
  }

  #classify(error: unknown, message: string): LlmFailure {
    // Refus de la garde d'argent : pause « quota » sans heure de reprise (c'est un plafond à
    // relever, pas une fenêtre qui se rouvre) et sans avancer la progression 15 → 30 → 60.
    const motifGarde = (error as { motifGarde?: unknown } | null)?.motifGarde;
    if (typeof motifGarde === "string" && isQuotaExhausted(error)) {
      return { kind: "quota_exhausted", message, motif: motifGarde as MotifGarde };
    }
    if (isQuotaExhausted(error)) {
      const now = this.#now();
      // L'heure annoncée par le service prime sur la progression aveugle (docs/05 §3).
      const retryAt = parseResetHint(message, now) ?? quotaRetryAt(now, this.#quotaStreak);
      this.#quotaStreak += 1;
      return { kind: "quota_exhausted", message, retryAt };
    }
    // Refus du modèle : définitif, ce n'est pas un défaut de schéma.
    if ((error as { refus?: unknown } | null)?.refus === true) return { kind: "refused", message };
    if (error instanceof BookForgeError && error.code === "LLM_OUTPUT_INVALID") {
      return { kind: "schema_error", message };
    }
    if (/abandonné après/.test(message)) return { kind: "timeout", message };
    // `estPassagere` et non `isTransient` : une coupure en plein flux n'est pas renvoyée, mais
    // c'est une panne de réseau, pas un refus du modèle.
    if (estPassagere(error)) return { kind: "network_error", message };
    return { kind: "refused", message };
  }
}

/**
 * Rend une COPIE de la charge utile privée des clés que le schéma ne reconnaît pas.
 *
 * Chaque reproche `unrecognized_keys` porte le chemin de l'objet fautif et la liste des clés
 * en trop : on descend au chemin, on retire, et l'original n'est pas touché — il reste
 * journalisé tel que le modèle l'a rendu (ADR-7), sans quoi la trace mentirait sur ce qui a
 * réellement été reçu.
 */
function retirerClesInconnues(payload: unknown, issues: readonly { code: string }[]): unknown {
  const copie = structuredClone(payload) as Record<string, unknown>;
  for (const brut of issues) {
    const issue = brut as { code: string; path?: (string | number)[]; keys?: string[] };
    if (issue.code !== "unrecognized_keys" || !Array.isArray(issue.keys)) continue;
    let cible: unknown = copie;
    for (const segment of issue.path ?? []) {
      cible =
        typeof cible === "object" && cible !== null
          ? (cible as Record<string | number, unknown>)[segment]
          : undefined;
    }
    if (typeof cible !== "object" || cible === null) continue;
    for (const cle of issue.keys) delete (cible as Record<string, unknown>)[cle];
  }
  return copie;
}

/** Fabrique une passerelle à partir d'un transport (mock, Claude Max, clé API). */
export function createGateway(options: GatewayOptions): LlmGateway {
  return new Gateway(options);
}

/**
 * LA validation d'une réponse brute — celle de la passerelle ET celle de la réutilisation d'une
 * réponse déjà payée (2.4-b). Une seule définition : une clé en trop que la passerelle accepte
 * en la retirant doit être acceptée de la même façon quand on relit la réponse du journal, sinon
 * une réponse payée et acceptée serait repayée après une coupure.
 */
export function validerReponse(
  request: Pick<LlmRequest, "outputSchema" | "tools">,
  text: string,
  devinerCoupure = true,
): { ok: true; data: unknown } | { ok: false; correction: string } {
  let payload: unknown;
  try {
    payload = extractJson(text, { devinerCoupure });
  } catch (error) {
    return {
      ok: false,
      correction: `La réponse précédente n'était pas du JSON exploitable (${
        error instanceof Error ? error.message : String(error)
      }). Réponds UNIQUEMENT avec un objet JSON conforme au schéma demandé.`,
    };
  }

  const result = request.outputSchema.safeParse(payload);
  if (result.success) {
    // docs/05 §2 : « La passerelle EXIGE alors dans le schéma de sortie les URL et
    // citations exactes des sources. » C'est une responsabilité de la PASSERELLE, pas du
    // prompt : une recherche web dont la sortie ne cite rien est invérifiable, et c'est
    // exactement ce que le Juge Exactitude (N.1) doit pouvoir recouper.
    const missing = sourcesManquantes(request, result.data);
    if (missing) return { ok: false, correction: missing };
    return { ok: true, data: result.data };
  }

  /**
   * UNE CLÉ EN TROP N'EST PAS UNE RÉPONSE FAUTIVE.
   *
   * Quand les SEULS reproches du schéma sont des clés non reconnues, tous les champs
   * attendus sont là et valides : la réponse est bonne, elle est seulement bavarde. La
   * jeter coûte un appel entier — mesuré deux fois en production, le 2026-08-10 (S5) et le
   * 2026-08-12 (`T4:en:tour:2`, un jugement de 50 000 caractères perdu pour un
   * `level: "high"` que personne ne lit). Et la relance ne rattrape pas toujours : face à
   * « Unrecognized key », le modèle RENOMME la clé aussi souvent qu'il la supprime.
   *
   * On retire donc les clés inconnues et on revalide. Le contrat ne bouge pas pour autant :
   * un champ manquant, vide ou hors bornes reste une non-conformité relancée, y compris
   * quand il cohabite avec une clé en trop.
   */
  if (result.error.issues.every((issue) => issue.code === "unrecognized_keys")) {
    const nettoye = retirerClesInconnues(payload, result.error.issues);
    const second = request.outputSchema.safeParse(nettoye);
    if (second.success) {
      const missing = sourcesManquantes(request, second.data);
      if (missing) return { ok: false, correction: missing };
      return { ok: true, data: second.data };
    }
  }

  // La relance CITE l'erreur de validation (docs/05 §2) : sans elle, le modèle reproduit
  // la même sortie et la relance est du quota jeté par la fenêtre.
  const issues = result.error.issues
    .map((issue) => `${issue.path.join(".") || "(racine)"} : ${issue.message}`)
    .join(" ; ");
  // « Corrige ces points » ne suffit pas pour une clé INVENTÉE : vu en production
  // (2026-08-10, S5), le modèle répond à « Unrecognized key » en RENOMMANT la clé —
  // trois tentatives payées, zéro livre. Face à une clé inconnue, le geste attendu est
  // unique et il faut le dire : supprimer, sans renommer, sans compenser ailleurs.
  const clesInventees = result.error.issues.some((issue) => issue.code === "unrecognized_keys");
  const gesteCles = clesInventees
    ? " Les clés non reconnues sont à SUPPRIMER purement et simplement — sans les renommer, et sans en ajouter d'autres : le schéma liste déjà toutes les clés permises."
    : "";
  return {
    ok: false,
    correction: `La réponse précédente ne respecte pas le schéma attendu — ${issues}. Corrige EXACTEMENT ces points et réponds uniquement avec le JSON conforme.${gesteCles}`,
  };
}

/**
 * Rend une consigne de correction si un appel avec recherche web ne cite aucune source,
 * `undefined` sinon. Le contrôle est volontairement structurel (présence d'une liste non
 * vide) : la FORME des sources appartient au schéma du prompt, leur EXISTENCE à la
 * passerelle.
 */
function sourcesManquantes(request: Pick<LlmRequest, "tools">, data: unknown): string | undefined {
  if (!request.tools?.includes("web_search")) return undefined;
  if (typeof data !== "object" || data === null) return undefined;

  // On n'exige des sources QUE si le schéma du prompt en prévoit. Exiger un champ que le
  // schéma ne peut pas porter — a fortiori s'il est `.strict()` — condamnait l'appel :
  // passe 1 rejetée, relance, passe 2 rejetée, DEUX appels réellement payés pour zéro
  // résultat, à chaque exécution. Avec 57 schémas au lot 3, un seul oubli aurait doublé
  // le coût de chaque étape de recherche. Que les schémas de R1-R5/S3/N.1 déclarent bien
  // `sources` est un contrôle de RÉDACTION des prompts (docs/07, VÉRIF-PROMPTS), pas une
  // sanction payante à l'exécution.
  if (!("sources" in data)) return undefined;

  const sources = (data as { sources?: unknown }).sources;
  if (Array.isArray(sources) && sources.length > 0) return undefined;
  return (
    "Cet appel utilise la recherche web : la réponse DOIT porter un tableau `sources` non " +
    "vide, chaque entrée citant l'URL exacte et le passage cité. Recommence en citant tes sources."
  );
}
