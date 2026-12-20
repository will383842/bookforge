/**
 * `appliquerEditions` pose le texte de remplacement TEL QUEL.
 *
 * `String.prototype.replace(ancre, pose)` interprète `$&`, `` $` ``, `$'` et `$$` dans `pose` :
 * une correction contenant « 5 $& 10 » réécrivait le manuscrit avec l'ancre collée à la place.
 * Un prix, un montant ou une formule ne doivent jamais changer en route.
 */

import { describe, expect, it } from "vitest";
import { appliquerEditions } from "./edits";

function manuscrit(content: string) {
  return [{ position: 1, kind: "chapitre", title: "Prix", content, wordCount: 8, summary: "" }];
}

describe("appliquerEditions : le remplacement est littéral", () => {
  const cas: Array<[string, string]> = [
    ["$&", "coûte 5 $& 10 euros"],
    ["$$", "coûte 5 $$ 10 euros"],
    ["$`", "coûte 5 $` 10 euros"],
    ["$'", "coûte 5 $' 10 euros"],
    ["$1", "coûte 5 $1 10 euros"],
  ];
  for (const [nom, after] of cas) {
    it(`garde « ${nom} » tel quel`, () => {
      const sortie = appliquerEditions(manuscrit("Le forfait coûte cher. Il faut le payer."), [
        { chapterId: "1", before: "Le forfait coûte cher.", after },
      ]);
      expect(sortie.applied).toBe(1);
      expect(sortie.updated[0]?.content).toBe(`${after} Il faut le payer.`);
    });
  }
});
