/**
 * Parseur du Markdown pivot (ADR-6, docs/09 §2).
 *
 * « Tout le texte vit en Markdown + balises maison ; la fabrication compile ce pivot vers
 * EPUB/PDF. Aucune étape ne manipule du HTML à la main. »
 *
 * La liste des balises est **FERMÉE** et le parseur est **STRICT** : une balise inconnue
 * est une erreur de validation, jamais un passage silencieux. La raison est concrète — une
 * balise mal orthographiée qui traverserait le parseur finirait imprimée telle quelle dans
 * le livre livré au lecteur, et personne ne s'en apercevrait avant l'impression.
 */

import { BookForgeError } from "../errors";

/**
 * Types d'encadré autorisés (docs/09 §2). Liste fermée.
 *
 * `exercice` ajouté le 2026-08-11 (D-057) : les moules `guide` et `workbook` promettent des
 * encadrés d'exercice (`fabrication.exerciseBoxes`), la spécialisation S2 du moule les
 * IMPOSE au rédacteur — et la liste de docs/09 §2, antérieure à ces moules, les refusait.
 * Le premier chapitre réel d'un guide est mort exactement là. L'écart à docs/09 est
 * consigné ; la feuille de style dédiée n'est chargée que si le moule le demande.
 */
export const ENCADRE_TYPES = ["exemple", "attention", "action", "citation", "exercice"] as const;
export type EncadreType = (typeof ENCADRE_TYPES)[number];

/** Balises à contenu, qui doivent être refermées. */
export const BLOCK_TAGS = ["encadre", "aretenir", "action"] as const;
/** Balises autonomes, qui ne se referment pas. */
export const INLINE_TAGS = ["fig", "lexique"] as const;

export type PivotNode =
  | { type: "text"; value: string }
  | { type: "fig"; figKey: string }
  | { type: "lexique"; term: string }
  | { type: "encadre"; variant: EncadreType; children: PivotNode[] }
  | { type: "aretenir"; children: PivotNode[] }
  | { type: "action"; children: PivotNode[] };

/** Toutes les balises `{{…}}`, ouvrantes comme fermantes. */
const TAG = /\{\{\s*(\/?)\s*([a-zA-Z]+)\s*(?::\s*([^}]*?)\s*)?\}\}/g;

function fail(message: string, details: Record<string, unknown> = {}): never {
  throw new BookForgeError("PIVOT_SYNTAX", message, details);
}

/**
 * Analyse un texte pivot. Lève `PIVOT_SYNTAX` au premier défaut, avec la position — un
 * message qui ne dit pas OÙ est la balise fautive est inutilisable sur un chapitre de
 * 3 000 mots.
 */
export function parsePivot(source: string): PivotNode[] {
  const root: PivotNode[] = [];
  /** Pile des blocs ouverts : le dernier ouvert est le premier à refermer. */
  const stack: { node: Extract<PivotNode, { children: PivotNode[] }>; tag: string; at: number }[] =
    [];

  const current = (): PivotNode[] => stack[stack.length - 1]?.node.children ?? root;

  const pushText = (value: string): void => {
    if (value.length === 0) return;
    current().push({ type: "text", value });
  };

  TAG.lastIndex = 0;
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = TAG.exec(source)) !== null) {
    const [raw, closing, name = "", argument] = match;
    pushText(source.slice(cursor, match.index));
    cursor = match.index + raw.length;
    const tag = name.toLowerCase();

    if (closing) {
      const open = stack.pop();
      if (!open) {
        fail(
          `Balise fermante « ${raw} » sans ouverture correspondante (position ${match.index}).`,
          {
            tag,
            position: match.index,
          },
        );
      }
      if (open.tag !== tag) {
        // Un enchevêtrement produirait un rendu imprévisible en EPUB comme en PDF.
        fail(
          `Balises mal imbriquées : « {{${open.tag}}} » ouverte position ${open.at} est fermée par « ${raw} » position ${match.index}.`,
          { expected: open.tag, found: tag, position: match.index },
        );
      }
      continue;
    }

    if ((INLINE_TAGS as readonly string[]).includes(tag)) {
      const value = (argument ?? "").trim();
      if (!value) {
        fail(`La balise « ${raw} » exige une valeur (position ${match.index}).`, {
          tag,
          position: match.index,
        });
      }
      current().push(
        tag === "fig" ? { type: "fig", figKey: value } : { type: "lexique", term: value },
      );
      continue;
    }

    if ((BLOCK_TAGS as readonly string[]).includes(tag)) {
      if (tag === "encadre") {
        const variant = (argument ?? "").trim();
        if (!(ENCADRE_TYPES as readonly string[]).includes(variant)) {
          fail(
            `Type d'encadré inconnu « ${variant || "(vide)"} » position ${match.index} — attendu : ${ENCADRE_TYPES.join(", ")}.`,
            { variant, position: match.index },
          );
        }
        const node: PivotNode = {
          type: "encadre",
          variant: variant as EncadreType,
          children: [],
        };
        current().push(node);
        stack.push({ node, tag, at: match.index });
        continue;
      }
      // `aretenir` et `action` ne prennent pas d'argument : en accepter un masquerait une
      // faute de frappe (`{{action:suite}}`) au lieu de la signaler.
      if ((argument ?? "").trim().length > 0) {
        fail(`La balise « {{${tag}}} » n'attend aucun argument (position ${match.index}).`, {
          tag,
          position: match.index,
        });
      }
      const node: PivotNode =
        tag === "aretenir" ? { type: "aretenir", children: [] } : { type: "action", children: [] };
      current().push(node);
      stack.push({ node, tag, at: match.index });
      continue;
    }

    fail(
      `Balise inconnue « ${raw} » position ${match.index}. Liste fermée (docs/09 §2) : ${[...BLOCK_TAGS, ...INLINE_TAGS].join(", ")}.`,
      { tag, position: match.index },
    );
  }

  pushText(source.slice(cursor));

  const unclosed = stack[stack.length - 1];
  if (unclosed) {
    fail(`Balise « {{${unclosed.tag}}} » ouverte position ${unclosed.at} et jamais refermée.`, {
      tag: unclosed.tag,
      position: unclosed.at,
    });
  }
  return root;
}

/** Parcourt l'arbre en profondeur — utilitaire des contrôles de structure. */
export function walkPivot(nodes: readonly PivotNode[], visit: (node: PivotNode) => void): void {
  for (const node of nodes) {
    visit(node);
    if ("children" in node) walkPivot(node.children, visit);
  }
}

/** Texte brut, balises retirées — sert au comptage de mots et aux indices de lisibilité. */
export function pivotToPlainText(nodes: readonly PivotNode[]): string {
  let out = "";
  walkPivot(nodes, (node) => {
    if (node.type === "text") out += node.value;
    // Le TERME d'un lexique est un mot du texte : `{{lexique:quota}}` s'imprime « quota »
    // dans le livre, la balise ne fait que le marquer. L'omettre laissait un trou —
    // « Le  est limité » — qui traversait tout : le paquet web, les points « à retenir »
    // injectés aux prompts, les indices de lisibilité, et surtout `countWords`, donc le
    // nombre de pages, donc la largeur du dos de la couverture. Une figure, elle, n'est pas
    // du texte : elle reste invisible ici, et c'est voulu.
    else if (node.type === "lexique") out += node.term;
  });
  return out;
}

/** Compte les mots réels du chapitre (docs/06 §3 : le suivi est par chapitre). */
export function countWords(nodes: readonly PivotNode[]): number {
  return pivotToPlainText(nodes)
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}
