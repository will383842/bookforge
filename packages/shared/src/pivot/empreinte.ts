/**
 * L'empreinte du texte jugé : sha256 hexadécimal du texte tel quel, sans normalisation.
 *
 * UNE seule fonction (D-196) : le Tribunal l'écrit sur chaque verdict (`Verdict.textHash`), le
 * Studio la recalcule sur le texte actuel pour ne jamais afficher comme actuel le verdict d'un
 * autre texte (PR 64, point 8), et 5.7 la réutilisera.
 */
import { createHash } from "node:crypto";

export function empreinteTexte(texte: string): string {
  return createHash("sha256").update(texte, "utf8").digest("hex");
}
