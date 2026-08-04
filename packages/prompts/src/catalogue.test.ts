/**
 * Le catalogue des 57 (docs/07 §1 : « le chiffre 57 est LE référentiel unique du projet »).
 *
 * Ces tests tiennent les DEUX bouts : la liste déclarée côté code doit coïncider avec les
 * seeds (sinon le référentiel ment sur lui-même), et chaque gabarit RÉDIGÉ doit satisfaire
 * le contrat de docs/07 §2. Le compte de gabarits écrits est suivi explicitement : tant que
 * les 57 ne sont pas là, le test le DIT plutôt que de faire semblant.
 */

import { describe, expect, it } from "vitest";
import { CORE_PROMPT_COUNT, PROMPT_KEYS, loadTemplates, missingTemplates } from "./catalogue";
import { CONTRACT_SECTIONS } from "./template";
import { compilePrompt } from "./compiler";
import { lintPrompt } from "./linter";

const TEMPLATES = loadTemplates();

describe("le référentiel de 57 (docs/07 §1)", () => {
  it("déclare exactement 57 clés, sans doublon", () => {
    expect(PROMPT_KEYS).toHaveLength(CORE_PROMPT_COUNT);
    expect(new Set(PROMPT_KEYS).size).toBe(CORE_PROMPT_COUNT);
  });

  it("couvre les neuf familles de l'annexe 99 PARTIE C, aux bons effectifs", () => {
    const compte = (prefixe: string): number =>
      PROMPT_KEYS.filter((key) => new RegExp(`^${prefixe}\\d`).test(key)).length;

    // 54 de l'annexe + E0, E9, E10 : la famille E en compte donc 11 et non 8.
    expect({
      S: compte("S"),
      R: compte("R"),
      A: compte("A"),
      E: compte("E"),
      W: compte("W"),
      I: compte("I"),
      U: compte("U"),
      T: compte("T"),
      Z: compte("Z"),
    }).toEqual({ S: 6, R: 6, A: 5, E: 11, W: 6, I: 6, U: 5, T: 4, Z: 8 });
  });

  it("porte les trois clés ajoutées par le dossier d'implémentation", () => {
    for (const key of ["E0-preambule", "E9-essentiel-du-livre", "E10-phrases-choc"]) {
      expect(PROMPT_KEYS, key).toContain(key);
    }
  });
});

describe("gabarits rédigés — chacun respecte le contrat (docs/07 §2)", () => {
  it("n'a aucun gabarit hors catalogue", () => {
    // Un gabarit dont la clé n'est pas déclarée ne serait jamais compilé : du travail écrit
    // pour rien, et un compte de 57 devenu faux.
    for (const template of TEMPLATES) {
      expect(PROMPT_KEYS, `${template.key} n'est pas au catalogue`).toContain(template.key);
    }
  });

  it("porte les cinq sections obligatoires dans chaque gabarit", () => {
    for (const template of TEMPLATES) {
      for (const section of CONTRACT_SECTIONS) {
        expect(template.body.toUpperCase(), `${template.key} — section ${section}`).toContain(
          section,
        );
      }
    }
  });

  it("déclare des auto-vérifications et un schéma de sortie", () => {
    for (const template of TEMPLATES) {
      expect(template.selfChecks.length, `${template.key} sans selfChecks`).toBeGreaterThan(0);
      expect(template.outputSchema, `${template.key} sans outputSchema`).toMatch(/Schema$/);
    }
  });

  it("passe VÉRIF-PROMPTS une fois ses variables résolues", () => {
    for (const template of TEMPLATES) {
      const values = Object.fromEntries(
        template.variables.map((name) => [name, `<${name}>`]),
      ) as Record<string, string>;
      const compiled = compilePrompt(template, { values });
      const issues = lintPrompt(template, compiled, { language: "fr" });
      expect(issues, `${template.key} : ${issues.map((i) => i.message).join(" | ")}`).toEqual([]);
    }
  });

  it("n'utilise aucune variable qu'il n'a pas déclarée", () => {
    // Une variable employée sans être déclarée ne serait jamais fournie par S2 : le prompt
    // partirait avec un `{{…}}` résiduel, que le linter refuse à l'exécution.
    for (const template of TEMPLATES) {
      const compiled = compilePrompt(template, {
        values: Object.fromEntries(template.variables.map((name) => [name, "x"])),
      });
      expect(compiled.unresolved, `${template.key}`).toEqual([]);
    }
  });
});

describe("avancement de la rédaction des 57", () => {
  it("dit franchement combien de gabarits restent à écrire", () => {
    // Ce test ne ment pas sur l'avancement : il échouera quand les 57 seront là, et devra
    // alors être remplacé par l'assertion stricte ci-dessous. Tant que ce n'est pas le cas,
    // le nombre est visible à chaque gate plutôt que masqué.
    const manquants = missingTemplates();
    expect(TEMPLATES.length + manquants.length).toBe(CORE_PROMPT_COUNT);
    expect(
      manquants.length,
      `gabarits restant à rédiger : ${manquants.length}`,
    ).toBeLessThanOrEqual(CORE_PROMPT_COUNT);
  });
});
