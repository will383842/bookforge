/**
 * RELECTURE ADVERSARIALE — L'ÉTALONNAGE DES JUGES (docs/17 §5, rôle « casseur »).
 *
 * `bookforge calibrate` promet : « un étalonnage vide n'est pas un étalonnage réussi »
 * (code 1 si rien n'a pu être mesuré) et « un juge qui n'a pas pu noter n'est pas un juge
 * à écart nul ». Ce fichier attaque les deux phrases avec les corpus que personne n'écrit
 * en exemple : un texte sans AUCUNE note humaine, et un juge qui échoue sur UN texte sur
 * deux. Tout tourne sur la passerelle MOCK avec des fixtures en mémoire — zéro quota.
 *
 * Chaque test dit POURQUOI l'attaque est pertinente ; les défauts trouvés sont marqués
 * `DÉFAUT TROUVÉ` — ils échouent volontairement, c'est leur rôle.
 */

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createMockGateway, fixtureKey } from "@bookforge/llm";
import { JUDGE_SEEDS } from "@bookforge/db/seed";
import type { CalibrationSample } from "@bookforge/tribunal";
import { runCalibrate } from "./calibrate";

/** Archive redirigée hors de la racine de données : un test ne touche JAMAIS la vraie
 *  mesure (`<données>/calibration/dernier-etalonnage.json`) que le worker relit pour le
 *  rapport qualité — l'écraser depuis un test serait détruire une donnée utilisateur. */
function archiveTemporaire(): string {
  return join(mkdtempSync(join(tmpdir(), "bookforge-casseur-")), "etalonnage.json");
}

/* ------------------------------------------------------------------ fixtures */

const TEXTE_BON =
  "Je garde mes photos sur deux disques. Chaque semaine je fais une copie. " +
  "Cela prend cinq minutes. Personne ne pleure ses fichiers perdus.";

const TEXTE_MAUVAIS =
  "La sauvegarde se fait chaque semaine sur un disque externe rangé dans un tiroir. " +
  "Une copie qui dort ailleurs est une copie qui survit au pire.";

/** Verdict conforme à la grille SEEDÉE de J1-enfant, chaque critère noté `score`. */
function verdictJ1(score: number, quotes: readonly string[]): unknown {
  const seed = JUDGE_SEEDS.find((s) => s.key === "J1-enfant" && s.language === "fr");
  if (seed === undefined) throw new Error("seed J1-enfant fr absent");
  return {
    criterionScores: seed.rubric.criteria.map((criterion) => ({
      criterion: criterion.key,
      score,
      reason: `Ancré sur la grille (${criterion.key}).`,
    })),
    charges: Array.from({ length: seed.rubric.minCharges }, (_, index) => ({
      criterion: seed.rubric.criteria[0]?.key ?? "comprehension",
      severity: "mineur" as const,
      quote: quotes[index % quotes.length] ?? "",
      location: "paragraphe 1",
      explanation: "Reproche mineur du casseur.",
    })),
    strengths: [],
    summary: "Verdict de fixture d'étalonnage.",
  };
}

function capture(): { lignes: string[]; write: (ligne: string) => void } {
  const lignes: string[] = [];
  return { lignes, write: (ligne) => lignes.push(ligne) };
}

/* ================================== un corpus qui ne mesure RIEN doit le dire */

describe("corpus sans aucune note humaine — l'étalonnage vide qui « réussit »", () => {
  it("rend un code d'échec quand AUCUN couple (juge, note humaine) n'existe", async () => {
    // DÉFAUT TROUVÉ (important) : la commande promet « 1 si rien n'a pu être mesuré — un
    // étalonnage vide n'est pas un étalonnage réussi ». Or le contrôle d'échec exige
    // `entries.length === 0 && failures.length > 0` : un corpus dont aucun texte ne porte
    // de note humaine produit zéro entrée ET zéro échec — la commande affiche un tableau
    // vide et sort en 0. Le cas est réaliste : `humanScores: {}` est un fichier de corpus
    // valide pour `sampleFileSchema` (`z.record` accepte l'objet vide), c'est l'état exact
    // d'un corpus fraîchement créé dont personne n'a encore noté les textes. Un script qui
    // enchaîne « calibrate puis règle les seuils » croit avoir étalonné ses 22 juges.
    // CIRCONSTANCE AGGRAVANTE : la mesure VIDE est aussi ARCHIVÉE (`persistTo`), écrasant
    // la dernière mesure réelle que le worker joint au rapport qualité de chaque édition —
    // l'étalonnage vide ne se contente pas de « réussir », il efface le précédent.
    // CORRECTION PROPOSÉE : sortir en 1 (avec un message) dès que `entries.length === 0`,
    // qu'il y ait des échecs ou non — et n'archiver JAMAIS une mesure vide.
    const { lignes, write } = capture();
    const corpus: CalibrationSample[] = [
      { id: "muet", title: "Texte jamais noté", text: TEXTE_BON, humanScores: {} },
    ];
    const gateway = createMockGateway({ loadFromDisk: false });

    const code = await runCalibrate({
      real: false,
      gateway,
      corpus,
      write,
      persistTo: archiveTemporaire(),
    });

    expect(gateway.transport.callCount("J1-enfant")).toBe(0);
    expect(code, `sortie : ${lignes.join(" | ")}`).toBe(1);
  });
});

/* ============================= un juge qui échoue sur UN texte sur deux */

describe("juge en échec sur un texte sur deux — l'écart ne se moyenne que sur le mesuré", () => {
  it("étalonne sur le texte réussi, nomme l'échec, et ne compte pas l'échec comme écart nul", async () => {
    // Le danger que le module nomme lui-même : « un juge qui n'a pas pu noter n'est pas un
    // juge à écart nul ». Si l'échec entrait dans la moyenne comme 0, un juge à moitié en
    // panne paraîtrait PARFAITEMENT étalonné (gap moyen dilué) — et les seuils, réglés sur
    // ces données, seraient réglés sur du vide.
    const { lignes, write } = capture();
    const corpus: CalibrationSample[] = [
      { id: "bon", title: "Texte bien cité", text: TEXTE_BON, humanScores: { "J1-enfant": 8 } },
      {
        id: "mauvais",
        title: "Texte aux citations inventées",
        text: TEXTE_MAUVAIS,
        humanScores: { "J1-enfant": 8 },
      },
    ];
    // Les fixtures sont RÉSOLUES PAR ÉTAPE (`fixtureKey`) : même promptKey (J1-enfant),
    // deux comportements — verdict correctement cité sur « bon », citations inventées sur
    // « mauvais » (rejet après la relance unique, docs/08 §2).
    const gateway = createMockGateway({
      loadFromDisk: false,
      fixtures: {
        [fixtureKey("J1-enfant", "CALIBRATE:J1-enfant:bon")]: verdictJ1(9, [
          "je fais une copie",
          "cinq minutes",
          "mes photos",
        ]),
        [fixtureKey("J1-enfant", "CALIBRATE:J1-enfant:mauvais")]: verdictJ1(9, [
          "citation inventée de toutes pièces",
        ]),
      },
    });

    const archive = archiveTemporaire();
    const code = await runCalibrate({ real: false, gateway, corpus, write, persistTo: archive });
    const sortie = lignes.join("\n");

    // L'étalonnage a mesuré quelque chose : code 0, et l'écart de J1 est calculé sur LE
    // SEUL texte réussi — humain 8, juge 9 ⇒ +1.00 sur 1 texte, pas +0.50 sur 2.
    expect(code, sortie).toBe(0);
    expect(sortie).toContain("J1-enfant");
    expect(sortie).toContain("+1.00");
    expect(sortie).toContain("(1 texte(s))");

    // L'échec est NOMMÉ, avec sa cause — pas absorbé en silence.
    expect(sortie).toContain("1 appel(s) en échec");
    expect(sortie).toContain("mauvais");
    expect(sortie).toMatch(/introuvable/i);

    // Et seuls les couples réellement notés ont coûté des appels : J1 sur deux textes
    // (dont une relance sur le mauvais = 3 appels transport), aucun autre juge convoqué.
    expect(gateway.transport.callCount("J1-enfant")).toBe(3);
    expect(gateway.transport.callCount("J9-langue")).toBe(0);

    // La mesure PERSISTÉE (relue par le worker pour `qualityReport.calibration`) ne
    // contient que le couple réellement mesuré — jamais l'échec déguisé en écart.
    const archiveContenu = JSON.parse(readFileSync(archive, "utf8")) as {
      entries: { judgeKey: string; gap: number }[];
    };
    expect(archiveContenu.entries).toHaveLength(1);
    expect(archiveContenu.entries[0]?.gap).toBe(1);
  });
});
