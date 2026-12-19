/**
 * Caractérisation de `normaliserTypographie` pour le français et l'anglais (tâche L1).
 *
 * Ces valeurs ont été relevées sur le code AVANT que `typographie.ts` lise le registre des
 * langues. Elles doivent rester vraies à l'octet près : le registre ne change ni le
 * français ni l'anglais. Les espaces insécables sont écrites en séquences \u pour rester
 * visibles.
 */

import { describe, expect, it } from "vitest";
import { normaliserTypographie } from "./typographie";

const FR: ReadonlyArray<readonly [string, string]> = [
  [
    "l'assistant n'a pas d'avis... « oui » : vraiment ? Oui!;",
    "l’assistant n’a pas d’avis… «\u00a0oui\u00a0»\u00a0: vraiment\u202f? Oui\u202f!;",
  ],
  [
    "Il dit«oui»  puis « non »; à 12:30 sur https://x.com/a:b",
    "Il dit«\u00a0oui\u00a0»  puis «\u00a0non\u00a0»\u202f; à 12:30 sur https://x.com/a:b",
  ],
  ["Les {{lexique:l'idée}} :  1?2 a ! b ;c", "Les {{lexique:l'idée}} :  1?2 a\u202f! b\u202f;c"],
  ["Really ? Yes ! ok : fine ; it's...", "Really\u202f? Yes\u202f! ok\u00a0: fine\u202f; it’s…"],
  ["Titre\u00a0: \u202f? ... '", "Titre\u00a0:\u202f? … ’"],
  [
    "{{encadre:exemple}}C'est net...{{/encadre}} « a »\u00a0;",
    "{{encadre:exemple}}C’est net…{{/encadre}} «\u00a0a\u00a0»\u202f;",
  ],
  ["", ""],
];
const EN: ReadonlyArray<readonly [string, string]> = [
  [
    "l'assistant n'a pas d'avis... « oui » : vraiment ? Oui!;",
    "l’assistant n’a pas d’avis… « oui »: vraiment? Oui!;",
  ],
  [
    "Il dit«oui»  puis « non »; à 12:30 sur https://x.com/a:b",
    "Il dit«oui»  puis « non »; à 12:30 sur https://x.com/a:b",
  ],
  ["Les {{lexique:l'idée}} :  1?2 a ! b ;c", "Les {{lexique:l'idée}}:  1?2 a! b;c"],
  ["Really ? Yes ! ok : fine ; it's...", "Really? Yes! ok: fine; it’s…"],
  ["Titre\u00a0: \u202f? ... '", "Titre:? … ’"],
  [
    "{{encadre:exemple}}C'est net...{{/encadre}} « a »\u00a0;",
    "{{encadre:exemple}}C’est net…{{/encadre}} « a »;",
  ],
  ["", ""],
];

describe("caractérisation — sortie française et anglaise figée", () => {
  it.each(FR)("fr : %j", (entree, attendu) => {
    expect(normaliserTypographie(entree, "fr")).toBe(attendu);
  });
  it.each(EN)("en : %j", (entree, attendu) => {
    expect(normaliserTypographie(entree, "en")).toBe(attendu);
  });
});
