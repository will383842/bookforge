/**
 * `inputHash` — l'idempotence des étapes (docs/04, docs/06 §1).
 *
 * « Toute étape est idempotente par `inputHash` » : si les entrées d'une étape n'ont pas
 * changé, la rejouer ne doit produire ni second artefact ni second appel LLM. C'est la
 * garantie qui rend la reprise sûre après une pause quota ou un redémarrage, et qui tient
 * la promesse de docs/19 R1 — « rien n'est payé deux fois ».
 *
 * Le hachage doit donc être STABLE : deux objets équivalents dont les clés sont écrites
 * dans un ordre différent produisent la même empreinte. Sans cela, un simple changement
 * d'ordre de sérialisation ferait tout recalculer — et repayer.
 */

import { createHash } from "node:crypto";

/**
 * Sérialisation canonique : clés d'objets triées, récursivement. Les tableaux gardent leur
 * ordre (il porte du sens), les objets non.
 */
export function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      const item = source[key];
      // `undefined` disparaît à la sérialisation JSON : l'écarter explicitement évite que
      // `{a:1, b:undefined}` et `{a:1}` produisent deux empreintes différentes.
      if (item === undefined) continue;
      result[key] = canonicalize(item);
    }
    return result;
  }
  // `NaN` et `±Infinity` deviennent `null` en JSON : deux valeurs différentes auraient la
  // même empreinte. On les rend explicites plutôt que de les laisser se confondre.
  if (typeof value === "number" && !Number.isFinite(value)) return `#nonfini:${String(value)}`;
  return value;
}

/**
 * Empreinte stable des entrées d'une étape. Le `stepKey` en fait partie : deux étapes
 * différentes qui reçoivent les mêmes entrées ne doivent pas partager une empreinte, sinon
 * l'une passerait pour déjà faite parce que l'autre l'est.
 */
export function computeInputHash(stepKey: string, inputs: unknown): string {
  const payload = JSON.stringify({ stepKey, inputs: canonicalize(inputs) });
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

/**
 * Une étape doit-elle être rejouée ? Non si elle est `done` ET que son empreinte
 * d'entrée n'a pas bougé. Le reste — jamais faite, entrées modifiées — se rejoue.
 */
export function needsRerun(
  previous: { status: string; inputHash?: string | null } | undefined,
  currentHash: string,
): boolean {
  if (!previous) return true;
  if (previous.status !== "done") return true;
  return previous.inputHash !== currentHash;
}
