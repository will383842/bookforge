import { diffDeLignes, type LigneDeDiff } from "../diff";

/** Avant/après par paragraphe. Absente (null) s'il n'y a pas de deuxième version ou si rien n'a changé. */
export function comparerVersions(
  actuelle: string,
  precedente: string | null | undefined,
): LigneDeDiff[] | null {
  if (precedente === null || precedente === undefined) return null;
  if (precedente === actuelle) return null;
  const par = (t: string): string =>
    t
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0)
      .join("\n");
  return diffDeLignes(par(precedente), par(actuelle));
}
