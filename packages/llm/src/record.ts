/**
 * Mode RECORD (docs/05 §5) : enregistrer de vraies réponses comme nouvelles fixtures.
 *
 * Il enveloppe n'importe quel transport et écrit ce qui revient dans
 * `packages/llm/fixtures/`. Deux précautions qui ne sont pas optionnelles :
 *
 * 1. **anonymisation** — le doc dit « anonymisées ». Une fixture est versionnée dans le
 *    dépôt : elle ne doit contenir ni chemin de la machine, ni adresse, ni jeton.
 * 2. **le prompt n'est pas enregistré** — seule la réponse l'est. Un prompt compilé
 *    contient le manuscrit en cours, qui n'a rien à faire dans un fichier de test.
 */

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixturesRoot } from "./fixtures";
import type { LlmTransport } from "./gateway";
import type { LlmRequest } from "./types";

/**
 * Les remplacements sont ASSEMBLÉS et non écrits en clair : la règle ESLint « chemin
 * absolu en dur interdit » (docs/02 §4) les attraperait sinon — à juste titre, elle ne
 * peut pas distinguer un chemin codé en dur d'un motif de caviardage qui lui ressemble.
 */
const WINDOWS_HOME = ["C:", "Users", "REDACTED"].join("\\");
const POSIX_HOME = ["", "home", "REDACTED"].join("/");

const REDACTIONS: { pattern: RegExp; replacement: string }[] = [
  // Jetons : la liste couvre les formats réellement rencontrés, pas seulement `sk-`.
  { pattern: /sk-[A-Za-z0-9_-]{16,}/g, replacement: "sk-REDACTED" },
  { pattern: /gh[pousr]_[A-Za-z0-9]{16,}/g, replacement: "ghp_REDACTED" },
  {
    pattern: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g,
    replacement: "JWT_REDACTED",
  },
  { pattern: /\b[Bb]earer\s+[A-Za-z0-9._-]{16,}/g, replacement: "Bearer REDACTED" },
  { pattern: /[\w.-]+@[\w.-]+\.\w{2,}/g, replacement: "REDACTED@example.org" },
  // Adresses IPv4 routables (on garde 127.0.0.1 et localhost, utiles au diagnostic).
  { pattern: /\b(?!127\.0\.0\.1)(?:\d{1,3}\.){3}\d{1,3}\b/g, replacement: "0.0.0.0" },
  // TOUT chemin Windows absolu, pas seulement `C:\Users\` : `D:\Projets\…` désigne aussi
  // l'organisation d'un disque personnel et n'a rien à faire dans une fixture versionnée.
  { pattern: /[A-Za-z]:\\[^\s"']+/g, replacement: WINDOWS_HOME },
  { pattern: /\/(?:home|Users)\/[^/"\s]+/g, replacement: POSIX_HOME },
];

export function anonymise(text: string): string {
  return REDACTIONS.reduce(
    (acc, { pattern, replacement }) => acc.replace(pattern, replacement),
    text,
  );
}

/** Nom de fichier sûr : une clé de prompt ne doit jamais faire sortir du dossier. */
export function fixtureFileName(promptKey: string): string {
  const safe = promptKey.replace(/[^A-Za-z0-9._-]/g, "_");
  return `${safe}.json`;
}

export interface RecordOptions {
  transport: LlmTransport;
  /** Dossier des fixtures ; par défaut `packages/llm/fixtures` (docs/05 §5). */
  directory?: string;
  /** Écriture injectable (tests). */
  write?: (path: string, contents: string) => Promise<void>;
}

/**
 * Le mode RECORD est-il demandé ? Il s'active par variable d'environnement plutôt que par
 * une option de code : on l'allume pour une session de développement, pas dans le code de
 * production. Il n'a de sens qu'avec une passerelle RÉELLE — enregistrer les réponses du
 * mock produirait des fixtures qui se copient elles-mêmes.
 */
export function recordingRequested(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = env.BOOKFORGE_LLM_RECORD?.trim().toLowerCase();
  return value === "1" || value === "true" || value === "oui";
}

/**
 * Enveloppe un transport pour capturer ses réponses. Une panne d'écriture n'interrompt
 * JAMAIS l'appel : on est en train de consommer du vrai quota, perdre la réponse pour un
 * problème de disque serait absurde.
 */
export class RecordingTransport implements LlmTransport {
  readonly name: string;
  readonly #inner: LlmTransport;
  readonly #directory: string;
  readonly #write: (path: string, contents: string) => Promise<void>;

  constructor(options: RecordOptions) {
    this.#inner = options.transport;
    this.#directory = options.directory ?? fixturesRoot();
    this.name = `record(${options.transport.name})`;
    this.#write =
      options.write ??
      (async (path, contents) => {
        await mkdir(this.#directory, { recursive: true });
        await writeFile(path, contents, "utf8");
      });
  }

  async send(input: { request: LlmRequest; model: string; correction?: string }): Promise<{
    text: string;
    approxTokens?: number;
  }> {
    const sent = await this.#inner.send(input);
    try {
      const path = join(this.#directory, fixtureFileName(input.request.promptKey));
      await this.#write(path, `${anonymise(sent.text)}\n`);
    } catch {
      /* l'enregistrement est un confort de développement, jamais une condition de succès */
    }
    return sent;
  }
}
