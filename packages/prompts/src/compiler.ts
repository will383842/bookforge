/**
 * Compilateur de prompts (docs/07 §1, étape S2 du DAG).
 *
 * « Un prompt n'est JAMAIS utilisé en gabarit brut » : il est compilé par livre avec la
 * Carte d'Identité, le moule, le persona, le public, la langue et `targetWords`.
 *
 * Deux garanties non négociables :
 *
 * 1. **Les éditions manuelles survivent à toute recompilation** (docs/07 §1). Un texte que
 *    Will a corrigé à la main ne doit jamais être écrasé par une recompilation automatique —
 *    sinon son travail disparaît sans avertissement.
 * 2. **Aucune variable ne reste non résolue.** Un `{{bible}}` résiduel partirait tel quel
 *    dans le prompt envoyé au modèle, qui l'interpréterait comme du texte. Le linter le
 *    refuse (VÉRIF-PROMPTS niveau 1), et la compilation le signale déjà ici.
 */

import type { PromptTemplate } from "./template";

/** Motif d'une variable : `{{nom}}`. Les balises du pivot (`{{fig:…}}`) ont un `:`. */
const VARIABLE = /\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g;

export interface CompileContext {
  /** Valeurs à injecter, par nom de variable. */
  values: Record<string, string | number | undefined>;
}

export interface CompiledPrompt {
  key: string;
  content: string;
  /** Variables du gabarit restées sans valeur — VÉRIF-PROMPTS les refuse. */
  unresolved: string[];
  /** Variables fournies mais jamais utilisées : signe d'un contrat qui a dérivé. */
  unused: string[];
  /** Vrai si le contenu vient d'une édition manuelle, non recompilée. */
  editedByUser: boolean;
}

/** Variables réellement présentes dans un texte. */
export function extractVariables(source: string): string[] {
  const found = new Set<string>();
  VARIABLE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = VARIABLE.exec(source)) !== null) {
    if (match[1]) found.add(match[1]);
  }
  return [...found];
}

/**
 * Compile un gabarit. `editedContent` — la version corrigée à la main — est rendue TELLE
 * QUELLE : c'est la garantie n°1. On ne « recompile pas par-dessus », on ne fusionne pas :
 * toute tentative de mélange finirait par écraser une correction.
 */
export function compilePrompt(
  template: PromptTemplate,
  context: CompileContext,
  editedContent?: string,
): CompiledPrompt {
  if (editedContent !== undefined) {
    return {
      key: template.key,
      content: editedContent,
      // Une édition manuelle est vérifiée elle aussi : Will peut avoir laissé un `{{…}}`.
      unresolved: extractVariables(editedContent),
      unused: [],
      editedByUser: true,
    };
  }

  const used = new Set<string>();
  const unresolved = new Set<string>();

  const content = template.body.replace(VARIABLE, (whole, name: string) => {
    const value = context.values[name];
    if (value === undefined || value === "") {
      unresolved.add(name);
      return whole;
    }
    used.add(name);
    return String(value);
  });

  const unused = Object.keys(context.values).filter(
    (name) => !used.has(name) && context.values[name] !== undefined,
  );

  return {
    key: template.key,
    content,
    unresolved: [...unresolved],
    unused,
    editedByUser: false,
  };
}
