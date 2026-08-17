/**
 * La police des schémas, EMBARQUÉE dans le SVG — et pourquoi il n'y avait pas le choix.
 *
 * La charte I1 nomme « IBM Plex Sans » et le SVG la réclamait bien, par son nom. Une police
 * réclamée par son nom n'est qu'un VŒU : si la machine ne l'a pas, le moteur de rendu prend
 * son défaut, et le défaut de Chromium est un sérif. Aucune IBM Plex n'est installée ici, et
 * le dépôt n'embarquait que Literata — un sérif, pour le corps du livre.
 *
 * Résultat : vingt schémas composés en Times, avec les chasses et les empattements d'un
 * document Word de 1995, alors que la charte demandait exactement l'inverse. Rien ne le
 * signalait — le SVG était valide, le PNG existait et pesait son poids, le contraste passait.
 * Un test ne voit pas une substitution de police ; un lecteur ne voit que ça.
 *
 * La police est donc EMBARQUÉE en base64 dans chaque SVG. C'est plus lourd (~70 ko par
 * fichier) et c'est le prix d'un rendu qui ne dépend plus de ce qui est installé sur la
 * machine qui fabrique — un livre ne peut pas changer d'allure selon le poste qui le compose.
 *
 * Licence : SIL Open Font License 1.1 (IBM), usage commercial et incorporation autorisés —
 * c'est la licence que la charte déclare elle-même. Elle n'est donc pas choisie ici, elle est
 * honorée.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DOSSIER_POLICES = join(dirname(fileURLToPath(import.meta.url)), "..", "fonts");

/** Les trois graisses utiles : corps, libellés, titres de nœuds. */
const GRAISSES = [400, 600, 700] as const;

let cache: string | null = null;

/** Le bloc `@font-face` complet, polices incluses. Lu une fois, gardé en mémoire. */
export function fontFaceSchema(): string {
  if (cache !== null) return cache;
  const faces: string[] = [];
  for (const poids of GRAISSES) {
    let base64: string;
    try {
      base64 = readFileSync(join(DOSSIER_POLICES, `ibm-plex-sans-latin-${poids}.woff2`)).toString(
        "base64",
      );
    } catch {
      // Police absente du paquet : on n'invente pas de substitut silencieux, on n'émet
      // simplement pas la déclaration. La pile de repli du CSS prend le relais.
      continue;
    }
    faces.push(
      `@font-face{font-family:"IBM Plex Sans";font-style:normal;font-weight:${poids};` +
        `src:url(data:font/woff2;base64,${base64}) format("woff2");font-display:block;}`,
    );
  }
  cache = faces.join("");
  return cache;
}

/**
 * La pile de repli, à n'utiliser QUE si l'embarquement a échoué. Elle ne contient que des
 * sans-serif présents d'office sur les trois systèmes : le pire cas reste une grotesque,
 * jamais un sérif.
 */
export const PILE_SANS = `"IBM Plex Sans","Segoe UI",Roboto,Helvetica,Arial,sans-serif`;
