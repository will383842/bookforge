/**
 * Gabarit de prompt (docs/07 §1 et §2).
 *
 * Un gabarit est un fichier `packages/prompts/templates/<phase>/<key>.md` : un en-tête YAML
 * minimal suivi du corps. Le format d'en-tête est volontairement pauvre — clés simples,
 * listes à tirets — pour ne pas embarquer un analyseur YAML complet là où cinq champs
 * suffisent, et pour que la moindre faute de frappe soit rejetée plutôt qu'interprétée.
 */

import { BookForgeError, PROMPT_PHASES, MODEL_INTENTS } from "@bookforge/shared";
import type { ModelIntent, PromptPhase } from "@bookforge/shared";

/** Les cinq sections que TOUT gabarit doit porter (docs/07 §2). */
export const CONTRACT_SECTIONS = [
  "RÔLE",
  "CONTEXTE",
  "RÈGLES",
  "FORMAT DE SORTIE",
  "AUTO-VÉRIFICATIONS",
] as const;
export type ContractSection = (typeof CONTRACT_SECTIONS)[number];

export interface PromptTemplate {
  key: string;
  phase: PromptPhase;
  model: ModelIntent;
  /** Variables attendues, sans les accolades : `identityCard`, `targetWords`… */
  variables: string[];
  /** Nom du schéma zod de sortie (docs/07 §2 : « un par prompt, testés »). */
  outputSchema: string;
  /** Auto-vérifications que le modèle doit cocher avant de répondre. */
  selfChecks: string[];
  /** Bornes de longueur du prompt COMPILÉ, en caractères. */
  minChars?: number;
  maxChars?: number;
  body: string;
}

function fail(message: string, details: Record<string, unknown> = {}): never {
  throw new BookForgeError("CONFIG_INVALID", message, details);
}

/** Découpe l'en-tête `---` … `---` du corps. */
export function splitFrontMatter(source: string): { header: string; body: string } {
  const normalized = source.replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(normalized);
  if (!match) fail("Gabarit sans en-tête YAML délimité par `---`.");
  return { header: match[1] ?? "", body: normalized.slice(match[0].length).trim() };
}

/**
 * Analyse l'en-tête. Seules deux formes sont acceptées : `clé: valeur` et une liste à
 * tirets sous une clé. Tout le reste est refusé — un en-tête à demi compris produirait un
 * gabarit à demi valide, ce qui est pire qu'un refus franc.
 */
export function parseHeader(header: string): Record<string, string | string[]> {
  const result: Record<string, string | string[]> = {};
  let currentList: string | undefined;

  for (const rawLine of header.split("\n")) {
    const line = rawLine.replace(/\s+$/, "");
    if (!line.trim() || line.trim().startsWith("#")) continue;

    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item) {
      if (!currentList) fail(`Élément de liste « ${line.trim()} » sans clé parente.`);
      (result[currentList] as string[]).push(unquote(item[1] ?? ""));
      continue;
    }

    const pair = /^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/.exec(line);
    if (!pair) fail(`Ligne d'en-tête illisible : « ${line.trim()} ».`);
    const key = pair[1] ?? "";
    const value = (pair[2] ?? "").trim();
    if (value === "") {
      result[key] = [];
      currentList = key;
    } else {
      result[key] = unquote(value);
      currentList = undefined;
    }
  }
  return result;
}

function unquote(value: string): string {
  const trimmed = value.trim();
  const quoted = /^"(.*)"$|^'(.*)'$/.exec(trimmed);
  return quoted ? (quoted[1] ?? quoted[2] ?? "") : trimmed;
}

function requireString(
  header: Record<string, string | string[]>,
  key: string,
  where: string,
): string {
  const value = header[key];
  if (typeof value !== "string" || value.length === 0) {
    fail(`Gabarit ${where} : champ « ${key} » manquant ou vide.`, { key });
  }
  return value;
}

function optionalList(header: Record<string, string | string[]>, key: string): string[] {
  const value = header[key];
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/** Lit un gabarit complet et VALIDE son en-tête. */
export function parseTemplate(source: string, where = "(source)"): PromptTemplate {
  const { header: rawHeader, body } = splitFrontMatter(source);
  const header = parseHeader(rawHeader);

  const key = requireString(header, "key", where);
  const phase = requireString(header, "phase", where);
  const model = requireString(header, "model", where);

  if (!(PROMPT_PHASES as readonly string[]).includes(phase)) {
    fail(`Gabarit ${key} : phase inconnue « ${phase} » (attendu : ${PROMPT_PHASES.join(", ")}).`, {
      phase,
    });
  }
  if (!(MODEL_INTENTS as readonly string[]).includes(model)) {
    // On refuse un identifiant de modèle en dur : le gabarit déclare une INTENTION, la
    // passerelle résout (docs/05 §3). Laisser passer `claude-opus-5` ici ferait fuiter la
    // résolution de modèle hors de son unique point de vérité.
    fail(
      `Gabarit ${key} : « ${model} » n'est pas une intention de modèle (attendu : ${MODEL_INTENTS.join(", ")}).`,
      { model },
    );
  }
  if (body.length === 0) fail(`Gabarit ${key} : corps vide.`);

  const min = header.minChars;
  const max = header.maxChars;

  return {
    key,
    phase: phase as PromptPhase,
    model: model as ModelIntent,
    variables: optionalList(header, "variables"),
    outputSchema: requireString(header, "outputSchema", where),
    selfChecks: optionalList(header, "selfChecks"),
    minChars: typeof min === "string" ? Number(min) : undefined,
    maxChars: typeof max === "string" ? Number(max) : undefined,
    body,
  };
}
