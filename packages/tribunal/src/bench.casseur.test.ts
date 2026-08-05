/**
 * RELECTURE ADVERSARIALE — LE BANC D'ESSAI (docs/17 §5, rôle « casseur »).
 *
 * La règle d'or de l'annexe 99 L.3 : « un prompt qui n'a pas été exécuté n'existe pas »,
 * testé sur « 2-3 cas d'entrée DIFFÉRENTS », et « les sorties d'exemple sont de VRAIES
 * sorties ». Ce fichier attaque les deux mots que le code ne vérifie pas : « différents »
 * (deux cas identiques passent la barre des deux cas) et « vraies » (une sortie vide est
 * archivée comme une exécution réelle).
 *
 * Chaque test dit POURQUOI l'attaque est pertinente ; les défauts trouvés sont marqués
 * `DÉFAUT TROUVÉ` — ils échouent volontairement, c'est leur rôle.
 */

import { describe, expect, it } from "vitest";
import { buildBenchJudgeText, runBench, type BenchCase, type TestRunner } from "./bench";

const artefact = {
  title: "Vérificateur de sauvegarde",
  body: "Vérifie que {{fichier}} a une copie récente.",
};

function runner(
  model: string,
  repondre: (input: string) => string = (input) => `Sortie réelle pour ${input}`,
): TestRunner & { executions: string[] } {
  const fake = {
    targetModel: model,
    available: true,
    executions: [] as string[],
    run({ testInput }: { testInput: string }) {
      fake.executions.push(testInput);
      return Promise.resolve({ output: repondre(testInput), resolvedModel: `${model}-v1` });
    },
  };
  return fake;
}

describe("« 2-3 cas d'entrée DIFFÉRENTS » — le mot que le compteur ne lit pas (L.3)", () => {
  it("refuse deux cas dont l'ENTRÉE est identique", async () => {
    // DÉFAUT TROUVÉ (important) : `runBench` compte les cas (`cases.length < 2`) mais ne
    // compare jamais leurs entrées. Deux cas à l'entrée identique — un copier-coller dans
    // les seeds d'un moule, un gabarit P2 qui rend deux fois le même exemple — valident
    // l'artefact sur UN SEUL cas réel : précisément « l'artefact validé sur son cas
    // d'exemple, le contraire d'un test » que l'en-tête du module dénonce. Le chemin
    // worker se protège en base (`distinct: ["input"]` dans `runArtifactBench`), mais
    // `runBench` est l'API publique du banc : tout autre appelant hérite du trou.
    // Par ricochet, `buildBenchJudgeText` associe l'ATTENTE par `cases.find(input)` :
    // avec deux entrées identiques, la seconde attente n'est jamais montrée à J16.
    // CORRECTION PROPOSÉE : lever dans `runBench` si `new Set(inputs).size < 2`.
    const doublon: BenchCase[] = [
      { input: "photos.zip", expectation: "Un plan de vérification en trois étapes." },
      { input: "photos.zip", expectation: "Un plan qui mentionne la restauration." },
    ];
    await expect(runBench(artefact, doublon, [runner("claude")], {})).rejects.toThrow(/différent/i);
  });

  it("associe chaque exécution à SON attente quand les entrées sont réellement différentes", async () => {
    const cas: BenchCase[] = [
      { input: "photos.zip", expectation: "ATTENTE-PHOTOS" },
      { input: "comptes.ods", expectation: "ATTENTE-COMPTES" },
    ];
    const result = await runBench(artefact, cas, [runner("claude")], {}, () => new Date(0));
    const texte = buildBenchJudgeText(artefact, cas, result);
    expect(texte).toContain("ATTENTE-PHOTOS");
    expect(texte).toContain("ATTENTE-COMPTES");
  });
});

describe("« de VRAIES sorties » — le runner qui rend une sortie vide (L.3)", () => {
  it("refuse d'archiver une exécution dont la sortie est vide", async () => {
    // DÉFAUT TROUVÉ (mineur) : le runner Claude valide `output: min(1)` via son schéma,
    // mais l'interface `TestRunner` est LE contrat (les runners OpenAI/Gemini arrivent au
    // lot 10) et `runBench` accepte ce qu'elle rend — y compris "". Une sortie vide
    // deviendrait une ligne `ArtifactTest` archivée puis, si J16 se laisse convaincre par
    // les autres exécutions, une « vraie sortie » montrée dans le livre : une exécution
    // qui n'a rien produit présentée comme une preuve. Le garde-fou doit être MÉCANIQUE
    // (comme les deux cas minimum), pas délégué au jugement de J16.
    // CORRECTION PROPOSÉE : dans `runBench`, lever si `output.trim().length === 0` en
    // nommant le runner et le cas.
    const muet = runner("chatgpt", () => "");
    const cas: BenchCase[] = [
      { input: "photos.zip", expectation: "Un plan en trois étapes." },
      { input: "comptes.ods", expectation: "Un plan qui mentionne la restauration." },
    ];
    await expect(runBench(artefact, cas, [muet], {})).rejects.toThrow(/vide/i);
  });
});

describe("buildBenchJudgeText — exécution orpheline de tout cas", () => {
  it("affiche « (non déclarée) » plutôt que d'inventer une attente", async () => {
    // Le résultat d'un banc peut être relu plus tard contre une liste de cas qui a changé
    // (tests régénérés entre deux boucles). L'attente absente doit être DITE au juge, pas
    // remplacée par une attente plausible : J16 jugerait contre une promesse fantôme.
    const cas: BenchCase[] = [
      { input: "photos.zip", expectation: "Un plan en trois étapes." },
      { input: "comptes.ods", expectation: "Un plan qui mentionne la restauration." },
    ];
    const result = await runBench(artefact, cas, [runner("claude")], {}, () => new Date(0));
    const autresCas: BenchCase[] = [
      { input: "video.mp4", expectation: "Sans rapport." },
      { input: "musique.flac", expectation: "Sans rapport non plus." },
    ];
    const texte = buildBenchJudgeText(artefact, autresCas, result);
    expect(texte).toContain("(non déclarée)");
    // Les sorties réelles restent montrées : c'est l'attente qui manque, pas l'exécution.
    expect(texte).toContain("Sortie réelle pour photos.zip");
  });
});
