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
import { createGateway, type LlmTransport } from "./gateway";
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

export interface ClaudeMaxOptions {
  /** `query` du Claude Agent SDK. Injectable pour les tests. */
  query: AgentSdkQuery;
  journal?: LlmJournal;
  queue?: LlmQueue;
  availableModels?: readonly string[];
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

  constructor(options: { query: AgentSdkQuery; cwd?: string }) {
    this.#query = options.query;
    this.#cwd = options.cwd;
  }

  async send(input: { request: LlmRequest; model: string; correction?: string }): Promise<{
    text: string;
    approxTokens?: number;
  }> {
    const { request } = input;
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
        // Sans outil, une seule passe suffit ; la recherche web en demande quelques-unes.
        maxTurns: allowedTools.length > 0 ? 6 : 1,
        // Il n'y a pas d'humain devant cette session : une demande de confirmation la
        // ferait attendre indéfiniment. La sûreté vient de `disallowedTools`, pas d'une
        // invite. Le drapeau ci-dessous est EXIGÉ par le SDK avec ce mode (« Required when
        // using permissionMode: 'bypassPermissions' ») — sans lui, aucun appel réel ne
        // démarre, et rien en CI ne pouvait le révéler puisque `--real` n'y tourne jamais.
        permissionMode: "bypassPermissions",
        allowDangerouslySkipPermissions: true,
        // Pas de persistance de session : « un appel = une session éphémère ».
        persistSession: false,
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
  const base = new ClaudeMaxTransport({ query: options.query, cwd: options.cwd });
  // Mode RECORD (docs/05 §5) : il n'a de sens qu'ici, sur des réponses RÉELLES.
  const transport =
    (options.record ?? recordingRequested()) ? new RecordingTransport({ transport: base }) : base;
  return createGateway({
    transport,
    journal: options.journal,
    queue: options.queue,
    availableModels: options.availableModels,
    timeoutMs: options.timeoutMs,
  });
}
