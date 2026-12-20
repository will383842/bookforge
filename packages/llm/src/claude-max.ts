/**
 * `ClaudeMaxGateway` — la passerelle de PRODUCTION (ADR-2, docs/05 §2).
 *
 * Elle s'appuie sur le **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`), qui réutilise
 * l'authentification du Claude Code déjà connecté au compte Max : aucun secret
 * supplémentaire, aucun crédit API facturé. C'est la contrainte n°1 du projet — se tromper
 * de SDK ici (prendre `@anthropic-ai/sdk`, celui de l'API facturée) violerait l'ADR-2 au
 * cœur du module le plus critique.
 *
 * « Un appel = une session éphémère : system prompt minimal fixe + le prompt compilé. Pas de
 * conversation continue entre étapes » (docs/05 §2). Le pipeline gère la mémoire par la
 * bible et les résumés, pas par un fil de discussion : d'où la reproductibilité.
 */

import { readFile } from "node:fs/promises";
import { BookForgeError } from "@bookforge/shared";
import { createGateway, type GatewayOptions, type LlmTransport } from "./gateway";
import type { LlmJournal } from "./journal";
import type { LlmQueue } from "./queue";
import { RecordingTransport, recordingRequested } from "./record";
import type { LlmGateway, LlmRequest } from "./types";

/**
 * System prompt MINIMAL et fixe. Tout le contexte utile est dans le prompt compilé : c'est
 * ce qui rend l'appel reproductible et la journalisation exacte (docs/05 §2).
 */
export const SYSTEM_PROMPT =
  "Tu produis exclusivement du JSON valide conforme au schéma demandé, sans texte autour, " +
  "sans bloc de code, sans commentaire. Aucune explication : uniquement l'objet JSON.";

/**
 * Forme minimale du SDK dont nous dépendons. La déclarer ici plutôt que d'importer le type
 * du paquet garde `packages/llm` compilable et testable SANS le SDK installé — et rend le
 * transport injectable dans les tests, ce qu'exige ADR-8.
 */
export interface AgentSdkQuery {
  (input: {
    prompt: string | AsyncIterable<AgentSdkUserMessage>;
    options?: Record<string, unknown>;
  }): AsyncIterable<AgentSdkMessage>;
}

/** Bloc de contenu d'un message utilisateur : texte ou image en base64. */
export type AgentSdkContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } };

/** Message d'entrée en mode FLUX — le seul mode qui accepte des images. */
export interface AgentSdkUserMessage {
  type: "user";
  message: { role: "user"; content: string | AgentSdkContentBlock[] };
  parent_tool_use_id: null;
}

export interface AgentSdkMessage {
  type: string;
  subtype?: string;
  /** Le message final porte `result` ; certaines versions exposent aussi `text`. */
  result?: string;
  text?: string;
  [key: string]: unknown;
}

/**
 * Outils REFUSÉS à toute session de rédaction. C'est une liste de refus, donc une liste à
 * tenir : toute primitive ajoutée par une version ultérieure du SDK serait autorisée par
 * défaut sous `bypassPermissions`. À revérifier à chaque montée de version — docs/19 R2
 * prévoit déjà cette réévaluation, elle vaut aussi pour la surface d'outils.
 */
export const DISALLOWED_TOOLS = [
  "Bash",
  "BashOutput",
  "KillShell",
  "Read",
  "Write",
  "Edit",
  "MultiEdit",
  "NotebookEdit",
  "Glob",
  "Grep",
  "Task",
  "WebFetch",
  "SlashCommand",
  "ExitPlanMode",
] as const;

/** Type MIME d'après l'extension — le SDK l'exige explicitement. */
export function imageMediaType(path: string): string {
  const extension = path.toLowerCase().split(".").pop() ?? "";
  switch (extension) {
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    default:
      throw new BookForgeError(
        "CONFIG_INVALID",
        `Format d'image non supporté pour la pièce jointe « ${path} » (attendu : png, jpg, webp, gif).`,
        { path },
      );
  }
}

/**
 * Mode forfait : REFUSE de démarrer si `ANTHROPIC_API_KEY` est présente dans l'environnement
 * du processus. Le SDK de l'agent préfère une clé d'API à la session de l'abonnement quand
 * elle existe : l'appel serait alors FACTURÉ, alors que ce mode est choisi pour ne rien
 * facturer (ADR-2). Le message ne cite jamais la valeur de la clé. Vide ou blanche = absente.
 */
export function verifierEnvironnementForfait(
  env: Readonly<Record<string, string | undefined>> = process.env,
): void {
  // Les DEUX variables font passer l'appel à la facturation : le SDK préfère une clé d'API, et
  // un jeton d'authentification (`ANTHROPIC_AUTH_TOKEN`, passerelle ou API) à la session.
  for (const variable of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"] as const) {
    if ((env[variable] ?? "").trim() === "") continue;
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Mode forfait (claude-max) refusé : la variable ${variable} est présente dans ` +
        "l'environnement de ce processus, et l'appel serait alors FACTURÉ à l'API au lieu de " +
        `passer par l'abonnement. Retirer ${variable} de l'environnement (ou lancer le ` +
        "worker sans elle), ou choisir explicitement le mode « api-key » si la facturation est voulue.",
      { variable },
    );
  }
}

/** Jetons GitHub que le processus lancé par le SDK ne doit jamais recevoir (PR 48, point 10). */
const JETONS_GITHUB = ["GH_TOKEN", "GITHUB_TOKEN"] as const;

/** Copie de l'environnement SANS les jetons GitHub, et sans valeur absente. */
export function environnementDuSdk(
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const sortie: Record<string, string> = {};
  for (const [cle, valeur] of Object.entries(env)) {
    if (valeur === undefined || (JETONS_GITHUB as readonly string[]).includes(cle)) continue;
    sortie[cle] = valeur;
  }
  return sortie;
}

/** Ce que la garde voit d'un appel : elle peut le refuser en levant une erreur. */
export interface AppelForfait {
  request: LlmRequest;
  model: string;
}

export interface ClaudeMaxOptions {
  /**
   * Garde appelée AVANT chaque appel du forfait (échéance du passage, demande en attente). Elle
   * ne règle aucune dépense : en forfait rien ne se paie à l'appel. Un refus empêche l'envoi.
   */
  avant?: (appel: AppelForfait) => Promise<void>;
  /** Environnement vérifié au démarrage (défaut : `process.env`). Injectable pour les tests. */
  env?: Readonly<Record<string, string | undefined>>;
  /** `query` du Claude Agent SDK. Injectable pour les tests. */
  query: AgentSdkQuery;
  journal?: LlmJournal;
  queue?: LlmQueue;
  availableModels?: readonly string[];
  /** Résolution intention → modèle (défaut : anciens modèles). Voir `GatewayOptions`. */
  modelResolver?: GatewayOptions["modelResolver"];
  /** Génération de modèles par run (2.4-b) : voir `GatewayOptions.modelesDuRun`. */
  modelesDuRun?: GatewayOptions["modelesDuRun"];
  timeoutMs?: number;
  /** Répertoire de travail de la session éphémère. */
  cwd?: string;
  /** Force le mode RECORD ; par défaut, la variable `BOOKFORGE_LLM_RECORD` décide. */
  record?: boolean;
}

export class ClaudeMaxTransport implements LlmTransport {
  readonly name = "claude-max";
  readonly #query: AgentSdkQuery;
  readonly #cwd?: string;
  readonly #env: Readonly<Record<string, string | undefined>>;
  readonly #avant?: (appel: AppelForfait) => Promise<void>;

  constructor(options: {
    query: AgentSdkQuery;
    cwd?: string;
    env?: Readonly<Record<string, string | undefined>>;
    avant?: (appel: AppelForfait) => Promise<void>;
  }) {
    this.#query = options.query;
    this.#cwd = options.cwd;
    this.#env = options.env ?? process.env;
    this.#avant = options.avant;
  }

  async send(input: { request: LlmRequest; model: string; correction?: string }): Promise<{
    text: string;
    approxTokens?: number;
  }> {
    const { request } = input;
    // La garde passe AVANT tout : un refus (échéance, demande en attente) n'envoie rien.
    await this.#avant?.({ request, model: input.model });
    const prompt = input.correction
      ? `${request.compiled}\n\n---\nCORRECTION EXIGÉE : ${input.correction}`
      : request.compiled;

    // Outillage : RECHERCHE UNIQUEMENT (docs/05 §1). On n'accorde surtout pas le préréglage
    // `claude_code`, qui donnerait au modèle la lecture et l'écriture de fichiers ainsi que
    // bash — une session de rédaction n'a aucune raison de toucher au disque, et le lui
    // permettre serait une porte ouverte sur les données de l'utilisateur.
    const allowedTools = request.tools?.includes("web_search") ? ["WebSearch"] : [];

    // Les pièces jointes IMAGES (juges multimodaux, J11 — docs/05 §1) imposent le mode
    // FLUX : la documentation du SDK est explicite, le mode « message unique » ne supporte
    // PAS les images. On n'y passe donc que lorsqu'il y en a, pour garder le cas nominal
    // aussi simple que possible.
    const attachments = request.attachments ?? [];
    // Les images sont lues MAINTENANT, pas dans le générateur. Une lecture paresseuse
    // n'échouerait qu'une fois le flux consommé par le SDK, et sa documentation prévient
    // qu'une exception levée dans le générateur ressort en « Claude Code process aborted
    // by user » — un message qui n'a plus rien à voir avec un fichier introuvable.
    const blocks = await this.#imageBlocks(attachments);
    const promptInput = blocks.length > 0 ? streamOf(prompt, blocks) : prompt;

    const stream = this.#query({
      prompt: promptInput,
      options: {
        model: input.model,
        systemPrompt: SYSTEM_PROMPT,
        allowedTools,
        // Refus EXPLICITE, et c'est la seule chose qui protège réellement : la
        // documentation du SDK est formelle — « `allowedTools` … does NOT restrict Claude
        // to only these tools ; unlisted tools fall through to `permissionMode`. Use
        // `disallowedTools` to block tools. » Une allowlist vide n'interdisait donc RIEN,
        // et sous `bypassPermissions` les outils non listés étaient auto-approuvés :
        // `Read`, `Write` et `Bash` compris. Une session de rédaction n'a aucune raison de
        // toucher au disque de l'utilisateur.
        disallowedTools: DISALLOWED_TOOLS,
        // Aucun réglage hérité du poste : la session ne doit dépendre que de ce qui est ici.
        settingSources: [],
        /**
         * Le plafond de tours — 20 sans outil, 60 avec. Deux garde-fous, aucun budget.
         *
         * Il valait 1 sans outil, sur l'hypothèse « sans outil, une seule passe suffit ».
         * La production l'a démentie le 2026-08-10 : `S4-positionnement-buzz`, qui n'a
         * aucun outil, a échoué TROIS fois d'affilée sur « Reached maximum number of turns
         * (1) ». Un modèle qui réfléchit avant de répondre, ou dont la sortie structurée
         * est longue, prend légitimement plus d'un tour.
         *
         * Relever ce plafond ne coûte rien. Ce n'est pas un objectif, c'est un plafond : le
         * modèle rend la main quand il a fini, et sans outil il n'a aucune raison de
         * boucler. Un plafond à 1 n'économisait donc aucun quota — il ne faisait que
         * transformer une réponse un peu longue en échec d'étape, après trois tentatives
         * toutes payées.
         *
         * ET SIX TOURS N'ONT PAS SUFFI NON PLUS, pour la même raison mal comprise. Le
         * 2026-08-10, `R3-recoupement` et `R4-chasseur-histoires` ont échoué trois fois
         * chacun sur « Reached maximum number of turns (6) ». C'était prévisible : une étape
         * de recherche consulte des pages, et CHAQUE consultation est un tour. Recouper un
         * fait sur deux sources indépendantes (annexe 99 C.2) en coûte au minimum quatre, et
         * une FactBase en compte des dizaines. Six tours ne finançaient pas le premier fait.
         *
         * J'avais posé 6 en corrigeant le cas SANS outil, sans mesurer ce que coûte le cas
         * AVEC. Poser un chiffre plausible sur un travail qu'on n'a pas chiffré, c'est
         * exactement le défaut que ce fichier documente deux paragraphes plus haut.
         *
         * 60 : non pas un budget, un garde-fou anti-boucle. Ce qui borne réellement la
         * dépense est le nombre de pages que le gabarit demande d'ouvrir, et le quota lui-même
         * — pas ce plafond, qui ne doit se déclencher que si le modèle tourne en rond.
         *
         * ET LE CAS SANS OUTIL A REÇU LE MÊME TRAITEMENT, une fois de trop. J'avais écrit 4 :
         * un chiffre plausible, posé sur un travail que je n'avais toujours pas chiffré — le
         * défaut nommé trois paragraphes plus haut, commis dans la phrase qui le nomme. Le
         * 2026-08-10 à 19 h, `S4-positionnement-buzz` l'a atteint à son tour, « Reached
         * maximum number of turns (4) », trois tentatives payées, et le run est mort à la
         * huitième étape sur 132.
         *
         * Sans outil, ce plafond n'arbitre RIEN. Le modèle n'a aucun moyen de boucler : il
         * rend la main quand il a fini. Il ne peut donc pas coûter du quota qu'on lui aurait
         * épargné en serrant le chiffre — la seule chose qu'un chiffre serré produit, c'est
         * l'échec d'une étape qui allait aboutir. 20 est un garde-fou franchement au-dessus
         * de tout besoin légitime — raisonnement long, sortie structurée volumineuse — et
         * c'est tout ce qu'on lui demande d'être.
         */
        maxTurns: allowedTools.length > 0 ? 60 : 20,
        // Il n'y a pas d'humain devant cette session : une demande de confirmation la
        // ferait attendre indéfiniment. La sûreté vient de `disallowedTools`, pas d'une
        // invite. Le drapeau ci-dessous est EXIGÉ par le SDK avec ce mode (« Required when
        // using permissionMode: 'bypassPermissions' ») — sans lui, aucun appel réel ne
        // démarre, et rien en CI ne pouvait le révéler puisque `--real` n'y tourne jamais.
        permissionMode: "bypassPermissions",
        allowDangerouslySkipPermissions: true,
        // Pas de persistance de session : « un appel = une session éphémère ».
        persistSession: false,
        // Le processus lancé par le SDK ne reçoit jamais un jeton GitHub.
        env: environnementDuSdk(this.#env),
        ...(request.effort ? { effort: request.effort } : {}),
        ...(this.#cwd ? { cwd: this.#cwd } : {}),
      },
    });

    let result = "";
    let assistant = "";
    for await (const message of stream) {
      if (message.type === "result") {
        // Le message final porte `result` ; on tolère `text`, exposé par certaines
        // versions. Ne lire que l'un des deux rendrait la passerelle muette sur l'autre.
        const payload = typeof message.result === "string" ? message.result : message.text;
        if (typeof payload === "string") result = payload;
      } else if (message.type === "assistant" && typeof message.text === "string") {
        assistant += message.text;
      }
    }

    const text = result || assistant;
    if (!text.trim()) {
      throw new BookForgeError(
        "LLM_OUTPUT_INVALID",
        `Le SDK n'a rendu aucun texte pour « ${request.promptKey} ».`,
        { promptKey: request.promptKey },
      );
    }
    // Approximation : le SDK ne rend pas de compte de tokens exploitable ici. Elle alimente
    // le modèle de coût-temps du wizard (docs/05 §3), pas une facturation.
    return { text, approxTokens: Math.ceil((prompt.length + text.length) / 4) };
  }

  /** Lit et encode les images. Toute erreur remonte comme une erreur de CET appel. */
  async #imageBlocks(
    attachments: readonly { type: "image"; path: string }[],
  ): Promise<AgentSdkContentBlock[]> {
    const blocks: AgentSdkContentBlock[] = [];
    for (const attachment of attachments) {
      const mediaType = imageMediaType(attachment.path);
      const data = await readFile(attachment.path, { encoding: "base64" });
      blocks.push({ type: "image", source: { type: "base64", media_type: mediaType, data } });
    }
    return blocks;
  }
}

/**
 * Un seul message utilisateur : le texte d'abord, les images ensuite — l'ordre qui permet
 * au modèle de savoir ce qu'il doit en faire.
 */
async function* streamOf(
  prompt: string,
  images: readonly AgentSdkContentBlock[],
): AsyncGenerator<AgentSdkUserMessage> {
  yield {
    type: "user",
    message: { role: "user", content: [{ type: "text", text: prompt }, ...images] },
    parent_tool_use_id: null,
  };
}

export function createClaudeMaxGateway(options: ClaudeMaxOptions): LlmGateway {
  verifierEnvironnementForfait(options.env ?? process.env);
  const base = new ClaudeMaxTransport({
    query: options.query,
    cwd: options.cwd,
    env: options.env ?? process.env,
    avant: options.avant,
  });
  // Mode RECORD (docs/05 §5) : il n'a de sens qu'ici, sur des réponses RÉELLES.
  const transport =
    (options.record ?? recordingRequested()) ? new RecordingTransport({ transport: base }) : base;
  return createGateway({
    transport,
    journal: options.journal,
    queue: options.queue,
    availableModels: options.availableModels,
    modelResolver: options.modelResolver,
    modelesDuRun: options.modelesDuRun,
    timeoutMs: options.timeoutMs,
  });
}
