/**
 * VÉRIF-PROMPTS SUR LES EXÉCUTEURS SPÉCIALISÉS (docs/07 §4).
 *
 * Le chemin générique d'`executeStep` lint chaque prompt compilé avant de payer l'appel, et
 * échoue immédiatement — « échec = blocage immédiat avec message précis ». Trois exécuteurs
 * compilaient et appelaient la passerelle SANS ce contrôle : les passes et juges du tribunal,
 * la boucle de traduction, les visuels.
 *
 * Mesuré sur le run réel du 2026-08-12 : trois prompts `W1-chirurgien-du-fond` de 186 235,
 * 179 476 et 129 020 caractères sont partis contre une borne de 100 000. Les trois se sont
 * figés jusqu'à leur délai maximal — 15 + 30 + 30 minutes — pour rendre une réponse VIDE.
 * Le garde-fou existait, il était calibré, et le chemin emprunté ne le consultait pas.
 */

import { describe, expect, it } from "vitest";
import { BookForgeError } from "@bookforge/shared";
import { loadTemplates, type CompiledPrompt } from "@bookforge/prompts";
import { exigerPromptConforme } from "./execute";

const GABARITS = new Map(loadTemplates().map((template) => [template.key, template]));

function gabarit(cle: string) {
  const trouve = GABARITS.get(cle);
  if (trouve === undefined) throw new Error(`gabarit ${cle} absent du catalogue`);
  return trouve;
}

/** Les sections qu'un prompt compilé doit porter — sans elles, le linter a d'autres griefs. */
const SQUELETTE = "RÔLE\n.\nCONTEXTE\n.\nRÈGLES\n.\nFORMAT DE SORTIE\n.\nAUTO-VÉRIFICATIONS\n.\n";

/** Un prompt compilé BIEN FORMÉ, de la taille exacte demandée. Seule la taille est en jeu. */
function compile(taille: number): CompiledPrompt {
  return {
    key: "W1-chirurgien-du-fond",
    content: SQUELETTE + "x".repeat(Math.max(0, taille - SQUELETTE.length)),
    unresolved: [],
    unused: [],
    editedByUser: false,
  };
}

describe("le garde-fou de longueur, sur le chemin des exécuteurs spécialisés", () => {
  it("REFUSE le prompt de 186 235 caractères qui a coûté quinze minutes de délai", () => {
    const w1 = gabarit("W1-chirurgien-du-fond");
    // La VALEUR de la borne appartient au gabarit et à `bornes.test.ts`, qui la confronte aux
    // mesures d'un vrai livre. Ce qui se joue ici est autre chose : que ce chemin la LISE.
    expect(w1.maxChars).toBeDefined();
    const echec = (): void => exigerPromptConforme(w1, compile(186_235), "W1:chapitre:1:boucle:1");
    expect(echec).toThrow(BookForgeError);
    expect(echec).toThrow(/TROP_LONG/);
    // Le message NOMME l'étape : sans elle, l'exploitant lit « TROP_LONG » sans savoir où.
    expect(echec).toThrow(/W1:chapitre:1:boucle:1/);
  });

  it("laisse passer un prompt de taille normale sans rien exiger de plus", () => {
    // 70 944 caractères : le plus gros appel W1 ABOUTI du même run.
    expect(() =>
      exigerPromptConforme(gabarit("W1-chirurgien-du-fond"), compile(70_944), "W1:chapitre:2"),
    ).not.toThrow();
  });

  it("laisse passer les CINQ appels W3 que la borne d'avant refusait", () => {
    // La borne de W3 valait 66 000, issue d'une FORMULE. Les cinq appels W3 du premier vrai
    // livre l'ont tous dépassée — et tous ont abouti. Armer le garde-fou sans recalibrer
    // aurait cassé cinq appels sains par livre : c'est l'ordre des deux gestes qui compte.
    const w3 = gabarit("W3-simplificateur-radical");
    for (const taille of [66_628, 68_823, 69_730, 70_769, 71_016]) {
      expect(
        () => exigerPromptConforme(w3, compile(taille), `W3:${taille}`),
        String(taille),
      ).not.toThrow();
    }
  });

  it("refuse aussi un prompt VIDE de sa matière — le symétrique du même contrôle", () => {
    // `minChars` attrape le cas inverse : un contexte qui ne s'est pas résolu produit un
    // prompt court, et l'appel serait payé pour une consigne sans matière.
    const echec = (): void =>
      exigerPromptConforme(gabarit("W1-chirurgien-du-fond"), compile(300), "W1:vide");
    expect(echec).toThrow(/TROP_COURT/);
  });
});
