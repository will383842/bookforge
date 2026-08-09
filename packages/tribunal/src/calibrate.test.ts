/**
 * L'ÉTALONNAGE NE MESURE QUE CE QU'IL A LE DROIT DE MESURER (docs/08 §1-2.2).
 *
 * Défaut trouvé en lisant le résultat du premier étalonnage réel : J17-fluidité rendait un
 * écart de −3,25 sur dix textes, et ce chiffre passait pour la preuve d'un juge trop
 * sévère. Il ne mesurait rien. J17 déclare `targets: ["book"]` — il juge la LECTURE
 * CONTINUE, les coutures entre chapitres. L'étalonnage lui soumettait des extraits isolés
 * en `chapter_version` : on lui demandait de noter des transitions absentes du texte.
 *
 * Un chiffre faux est pire qu'une case vide : celui-ci aurait servi à baisser un seuil, et
 * un juge bloquant assoupli sur une mesure qui n'existe pas laisse passer ce qu'il devait
 * arrêter.
 */

import { describe, expect, it } from "vitest";
import { judgeRubricSchema } from "@bookforge/shared";
import type { LlmGateway, LlmResult } from "@bookforge/llm";
import { calibrateJudges, type CalibrationSample } from "./calibrate";
import type { JudgeInfo } from "./verdict";

const TEXTE =
  "Je garde mes photos dans deux endroits. Le premier est mon ordinateur. " +
  "Le second est un petit disque que je range dans un tiroir. Chaque semaine, je fais une copie. " +
  "Cela prend cinq minutes. Si mon ordinateur tombe en panne, je ne perds rien.";

function juge(cle: string, targets: readonly string[]): JudgeInfo {
  return {
    key: cle,
    language: "fr",
    name: `Juge ${cle}`,
    blocking: true,
    rubric: judgeRubricSchema.parse({
      mission: "Juger la clarté du texte pour un lecteur pressé.",
      criteria: [
        {
          key: "clarte",
          label: "Clarté",
          weight: 1,
          anchors: [
            { score: 4, meaning: "On relit deux fois." },
            { score: 8, meaning: "On comprend du premier coup." },
          ],
        },
      ],
      targets,
    }),
  };
}

/** Passerelle qui compte ses appels et rend toujours un verdict valide et cité. */
function passerelle(): LlmGateway & { appels: number } {
  const objet = {
    appels: 0,
    run(): Promise<LlmResult<unknown>> {
      objet.appels += 1;
      return Promise.resolve({
        ok: true,
        data: {
          criterionScores: [{ criterion: "clarte", score: 6, reason: "Correct." }],
          charges: [
            {
              criterion: "clarte",
              severity: "mineur",
              quote: "je fais une copie",
              location: "paragraphe 1",
              explanation: "Fréquence à rappeler.",
            },
            {
              criterion: "clarte",
              severity: "mineur",
              quote: "cinq minutes",
              location: "paragraphe 1",
              explanation: "Durée à situer.",
            },
            {
              criterion: "clarte",
              severity: "mineur",
              quote: "un petit disque",
              location: "paragraphe 1",
              explanation: "Modèle non précisé.",
            },
          ],
          strengths: [],
          summary: "Correct.",
        },
        usage: {
          durationMs: 1,
          resolvedModel: "mock",
          fellBack: false,
          schemaRetries: 0,
          networkRetries: 0,
        },
      });
    },
  };
  return objet as unknown as LlmGateway & { appels: number };
}

const extrait: CalibrationSample = {
  id: "extrait-isole",
  title: "Un extrait isolé",
  text: TEXTE,
  humanScores: { "J17-fluidite": 9, "J1-enfant": 9 },
};

describe("calibrateJudges — la grille décide de ce qu'elle peut juger", () => {
  it("ÉCARTE un juge « book » soumis à un extrait, sans dépenser un appel", async () => {
    const gateway = passerelle();
    const rapport = await calibrateJudges(gateway, [juge("J17-fluidite", ["book"])], [extrait]);

    // Ni écart, ni échec : le couple n'avait pas lieu d'être mesuré.
    expect(rapport.entries).toHaveLength(0);
    expect(rapport.failures).toHaveLength(0);
    expect(rapport.notApplicable).toHaveLength(1);
    expect(rapport.notApplicable[0]?.judgeKey).toBe("J17-fluidite");
    expect(rapport.notApplicable[0]?.reason).toContain("book");
    // Le point qui coûte de l'argent : l'appel n'est PAS payé pour produire un chiffre
    // dépourvu de sens.
    expect(gateway.appels).toBe(0);
  });

  it("mesure normalement un juge dont la grille accepte la cible", async () => {
    const gateway = passerelle();
    const rapport = await calibrateJudges(
      gateway,
      [juge("J1-enfant", ["chapter_version", "book"])],
      [extrait],
    );

    expect(rapport.notApplicable).toHaveLength(0);
    expect(rapport.entries).toHaveLength(1);
    expect(gateway.appels).toBe(1);
    // Note du juge 6, référence humaine 9 : l'écart est bien −3.
    expect(rapport.entries[0]?.gap).toBe(-3);
  });

  it("mesure le juge « book » dès que le texte du corpus EST un book", async () => {
    const gateway = passerelle();
    const couture: CalibrationSample = {
      ...extrait,
      id: "couture",
      targetType: "book",
      humanScores: { "J17-fluidite": 8 },
    };
    const rapport = await calibrateJudges(gateway, [juge("J17-fluidite", ["book"])], [couture]);

    expect(rapport.notApplicable).toHaveLength(0);
    expect(rapport.entries).toHaveLength(1);
    expect(gateway.appels).toBe(1);
  });

  it("annonce sa progression couple par couple, total connu d'avance", async () => {
    // Un étalonnage réel dure plus d'une heure et n'affichait rien avant la dernière
    // seconde : rien ne distinguait une mesure qui avance d'un processus mort.
    const vus: string[] = [];
    const rapport = await calibrateJudges(
      passerelle(),
      [juge("J1-enfant", ["chapter_version"]), juge("J17-fluidite", ["book"])],
      [extrait],
      {
        onProgress: (p) => vus.push(`${p.done}/${p.total} ${p.judgeKey} ${p.kind}`),
      },
    );

    // Deux couples : l'un mesuré, l'autre écarté — les DEUX comptent dans la progression,
    // sinon le compteur n'atteindrait jamais son total et paraîtrait bloqué.
    expect(vus).toEqual(["1/2 J1-enfant measured", "2/2 J17-fluidite not-applicable"]);
    expect(rapport.entries).toHaveLength(1);
  });

  it("transmet le contrat de lecture et le contexte propre au juge", async () => {
    // Sans eux, un juge qui note « la promesse est-elle tenue ? » note contre une promesse
    // qu'il n'a jamais lue — deuxième forme du même défaut.
    const prompts: string[] = [];
    const gateway = passerelle();
    const espion = {
      run(requete: { compiled: string }): Promise<LlmResult<unknown>> {
        prompts.push(requete.compiled);
        return gateway.run(requete as never);
      },
    } as unknown as LlmGateway;

    await calibrateJudges(
      espion,
      [juge("J1-enfant", ["chapter_version"])],
      [
        {
          ...extrait,
          readingContract: "Promesse : sauvegarder ses photos sans rien y connaître.",
          extraContext: "Couture avec le chapitre précédent.",
        },
      ],
    );

    expect(prompts[0]).toContain("Promesse : sauvegarder ses photos");
    expect(prompts[0]).toContain("Couture avec le chapitre précédent.");
  });
});
