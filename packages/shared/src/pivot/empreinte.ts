/**
 * L'empreinte du texte jugé : sha256 hexadécimal du texte NORMALISÉ.
 *
 * UNE seule fonction (D-196) : le Tribunal l'écrit sur chaque verdict (`Verdict.textHash`), le
 * Studio la recalcule sur le texte actuel pour ne jamais afficher comme actuel le verdict d'un
 * autre texte (PR 64, point 8), le script d'arbitrage et 5.7 la réutilisent.
 *
 * Normalisation (PR 64, 3e passage, point 5) : un même texte doit avoir la même empreinte quelle
 * que soit la voie qui l'a enregistré. Le Studio enregistre le texte au `trim` près, le worker
 * le repasse par la typographie (`upsertPiece`) ; un éditeur Windows pose des fins de ligne
 * `\r\n` et des espaces finaux. Sans cela, une retouche puis une restauration changeaient
 * l'empreinte et périmaient des verdicts encore valables. La normalisation vit ICI, au même
 * endroit pour tous les appelants :
 * - fins de ligne ramenées à `\n`, espaces finaux de chaque ligne et du texte retirés ;
 * - typographie française (apostrophe, points de suspension, insécables) — idempotente.
 */
import { createHash } from "node:crypto";
import { normaliserTypographie } from "./typographie";

export function texteNormalisePourEmpreinte(texte: string): string {
  const lignes = texte
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((ligne) => ligne.replace(/[ \t]+$/, ""));
  return normaliserTypographie(lignes.join("\n").trim(), "fr");
}

export function empreinteTexte(texte: string): string {
  return createHash("sha256").update(texteNormalisePourEmpreinte(texte), "utf8").digest("hex");
}
