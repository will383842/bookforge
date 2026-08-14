/**
 * Le catalogue des 57 (docs/07 §1 : « le chiffre 57 est LE référentiel unique du projet »).
 *
 * Ces tests tiennent les DEUX bouts : la liste déclarée côté code doit coïncider avec les
 * seeds (sinon le référentiel ment sur lui-même), et chaque gabarit RÉDIGÉ doit satisfaire
 * le contrat de docs/07 §2. Le compte de gabarits écrits est suivi explicitement : tant que
 * les 57 ne sont pas là, le test le DIT plutôt que de faire semblant.
 */

import { describe, expect, it } from "vitest";
import {
  CORE_PROMPT_COUNT,
  PROMPT_KEYS,
  loadCoreTemplates,
  loadMoldTemplates,
  missingTemplates,
} from "./catalogue";
import { knownOutputSchemaNames } from "@bookforge/shared";
import { CONTRACT_SECTIONS } from "./template";
import { compilePrompt } from "./compiler";
import { lintPrompt } from "./linter";

/**
 * Les 57 du catalogue CŒUR. Les gabarits de moule vivent dans le même arbre mais ne
 * comptent PAS dans le référentiel (docs/10 §4) : les mêler ici ferait dire au test « 69 »
 * là où le projet engage 57, et le chiffre 57 est LE référentiel unique (docs/07 §1).
 */
const TEMPLATES = loadCoreTemplates();
const GABARITS_DE_MOULE = loadMoldTemplates();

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
      // T passe de 4 à 5 avec `T5-buzz-en` (D-106) : le Bureau du Buzz de la langue
      // traduite, sans lequel le kit anglais n'avait pas de description et l'EPUB anglais
      // portait le titre français.
    }).toEqual({ S: 6, R: 6, A: 5, E: 11, W: 6, I: 6, U: 5, T: 5, Z: 8 });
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

describe("les 57 sont RÉDIGÉS (docs/17 §4, gate du lot 3)", () => {
  it("n'a plus aucun gabarit manquant", () => {
    const manquants = missingTemplates();
    expect(manquants, `gabarits non rédigés : ${manquants.join(", ")}`).toEqual([]);
  });

  it("compte exactement 57 gabarits sur disque", () => {
    expect(TEMPLATES).toHaveLength(CORE_PROMPT_COUNT);
  });

  it("résout CHAQUE `outputSchema` déclaré contre le registre réel", () => {
    // C'est ici que le contrôle « schéma de sortie référencé existant » de VÉRIF-PROMPTS
    // (docs/07 §4, niveau 1) devient vrai : sans ce croisement, un gabarit pouvait citer un
    // nom de schéma qui n'existe nulle part et le linter le validait quand même, faute de
    // savoir à quoi comparer.
    const connus = knownOutputSchemaNames();
    for (const template of TEMPLATES) {
      expect(connus, `${template.key} cite « ${template.outputSchema} », introuvable`).toContain(
        template.outputSchema,
      );
    }
  });

  it("passe VÉRIF-PROMPTS avec la VRAIE liste de schémas", () => {
    const knownSchemas = knownOutputSchemaNames();
    for (const template of TEMPLATES) {
      const compiled = compilePrompt(template, {
        values: Object.fromEntries(template.variables.map((name) => [name, `<${name}>`])),
      });
      const issues = lintPrompt(template, compiled, { language: "fr", knownSchemas });
      expect(issues, `${template.key} : ${issues.map((i) => i.message).join(" | ")}`).toEqual([]);
    }
  });

  it("compte les gabarits de moule À PART, jamais dans les 57 (docs/10 §4)", () => {
    // La règle de comptage de docs/10 §4 : « 57 + somme des gabarits déclarés par les moules
    // seedés ». Elle n'a de sens que si les deux ensembles sont DISJOINTS et si la phase
    // `moule` est le seul discriminant — sinon un gabarit de moule finirait par se compter
    // deux fois, ou pas du tout.
    expect(GABARITS_DE_MOULE.length).toBeGreaterThan(0);
    for (const template of GABARITS_DE_MOULE) {
      expect(template.phase, template.key).toBe("moule");
      expect(PROMPT_KEYS as readonly string[], template.key).not.toContain(template.key);
    }
    for (const template of GABARITS_DE_MOULE) {
      expect(
        TEMPLATES.map((core) => core.key),
        template.key,
      ).not.toContain(template.key);
    }
  });

  it("couvre les neuf phases, sans gabarit égaré", () => {
    const parPhase = new Map<string, number>();
    for (const template of TEMPLATES) {
      parPhase.set(template.phase, (parPhase.get(template.phase) ?? 0) + 1);
    }
    expect(Object.fromEntries([...parPhase].sort())).toEqual({
      architecture: 5,
      audio: 5,
      buzz: 8,
      ecriture: 11,
      images: 7, // J18-juge-maquette depuis D-090
      recherche: 6,
      reecriture: 6,
      strategie: 6,
      traduction: 5, // T5-buzz-en depuis D-106
    });
  });
});
