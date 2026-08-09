/**
 * L'avancement d'un run : ce qui est fait, ce qui reste, et ce qu'on n'a pas le droit
 * d'affirmer.
 *
 * Les trois assertions qui comptent : aucune estimation tant que rien n'est mesuré, la
 * médiane qui encaisse une pause quota là où une moyenne exploserait, et le coût qui
 * l'emporte sur le nombre d'étapes.
 */

import { describe, expect, it } from "vitest";
import { formaterDuree, mediane, resumerAvancement, type EtatEtape } from "./avancement";

const T0 = new Date("2026-08-09T10:00:00.000Z");
const a = (minutes: number): Date => new Date(T0.getTime() + minutes * 60_000);

function fait(cle: string, debutMin: number, finMin: number): EtatEtape {
  return { stepKey: cle, status: "done", startedAt: a(debutMin), endedAt: a(finMin) };
}

describe("resumerAvancement — le décompte", () => {
  const plan = [
    { key: "A1", cost: 1 },
    { key: "E3:chapitre:1", cost: 5 },
    { key: "E3:chapitre:2", cost: 5 },
    { key: "K1", cost: 1 },
  ];

  it("compte fait / reste / sauté / échoué, et n'appelle jamais « reste » une étape sautée", () => {
    const etats: EtatEtape[] = [
      fait("A1", 0, 2),
      { stepKey: "E3:chapitre:1", status: "running", startedAt: a(2), endedAt: null },
      { stepKey: "E3:chapitre:2", status: "skipped", startedAt: null, endedAt: null },
    ];
    const r = resumerAvancement(plan, etats, a(10));

    expect(r.total).toBe(4);
    expect(r.faites).toBe(1);
    expect(r.sautees).toBe(1);
    // Une étape sautée n'est PAS du travail restant : la compter ferait promettre une durée
    // pour quelque chose qui ne s'exécutera jamais.
    expect(r.restantes).toBe(2);
    expect(r.enCours?.cle).toBe("E3:chapitre:1");
    expect(r.enCours?.depuisMs).toBe(8 * 60_000);
    // K1 est la suivante ; l'étape EN COURS n'est pas listée comme « à venir ».
    expect(r.prochaines).toEqual(["K1"]);
  });

  it("traite une étape du plan sans ligne en base comme à venir", () => {
    const r = resumerAvancement(plan, [], a(0));
    expect(r.faites).toBe(0);
    expect(r.restantes).toBe(4);
    expect(r.prochaines).toEqual(["A1", "E3:chapitre:1", "E3:chapitre:2", "K1"]);
  });

  it("compte les échecs à part — ni faits, ni simplement « à venir »", () => {
    const etats: EtatEtape[] = [
      fait("A1", 0, 1),
      { stepKey: "E3:chapitre:1", status: "failed", startedAt: a(1), endedAt: a(3) },
    ];
    const r = resumerAvancement(plan, etats, a(5));
    expect(r.echouees).toBe(1);
    expect(r.faites).toBe(1);
    expect(r.restantes).toBe(2);
  });
});

describe("resumerAvancement — l'estimation, et son honnêteté", () => {
  const plan = [
    { key: "A1", cost: 1 },
    { key: "A2", cost: 1 },
    { key: "A3", cost: 1 },
  ];

  it("ne donne AUCUNE estimation tant qu'aucune étape n'a été mesurée", () => {
    const etats: EtatEtape[] = [{ stepKey: "A1", status: "running", startedAt: T0, endedAt: null }];
    const r = resumerAvancement(plan, etats, a(3));
    // Le premier chargement d'un run est exactement le moment où une durée inventée serait
    // crue. `null` oblige l'écran à dire qu'il ne sait pas encore.
    expect(r.resteEstimeMs).toBeNull();
    expect(r.etapesMesurees).toBe(0);
    // L'écoulé, lui, est un FAIT et reste disponible.
    expect(r.ecouleMs).toBe(3 * 60_000);
  });

  it("estime sur la MÉDIANE : une pause quota ne triple pas le reste à faire", () => {
    // Deux étapes d'une minute, une de quarante-cinq (pause quota traversée).
    const plan5 = [
      { key: "A1", cost: 1 },
      { key: "A2", cost: 1 },
      { key: "A3", cost: 1 },
      { key: "A4", cost: 1 },
      { key: "A5", cost: 1 },
    ];
    const etats: EtatEtape[] = [fait("A1", 0, 1), fait("A2", 1, 46), fait("A3", 46, 47)];
    const r = resumerAvancement(plan5, etats, a(47));

    expect(r.etapesMesurees).toBe(3);
    // Médiane = 1 min ⇒ 2 étapes restantes × 1 min. Sur une MOYENNE (15,7 min), on aurait
    // annoncé 31 minutes — et fait attendre l'utilisateur devant un chiffre faux.
    expect(r.resteEstimeMs).toBe(2 * 60_000);
  });

  it("pondère par le COÛT, pas par le nombre d'étapes", () => {
    const planPondere = [
      { key: "leger", cost: 1 },
      { key: "lourd", cost: 10 },
    ];
    const etats: EtatEtape[] = [fait("leger", 0, 1)];
    const r = resumerAvancement(planPondere, etats, a(1));
    // Une minute par unité de coût, et il reste 10 unités : dix minutes, pas une.
    expect(r.resteEstimeMs).toBe(10 * 60_000);
  });

  it("ignore une durée négative plutôt que de fausser la médiane en silence", () => {
    const etats: EtatEtape[] = [
      { stepKey: "A1", status: "done", startedAt: a(5), endedAt: a(2) },
      fait("A2", 5, 7),
    ];
    const r = resumerAvancement(plan, etats, a(7));
    expect(r.etapesMesurees).toBe(1);
    expect(r.resteEstimeMs).toBe(2 * 60_000);
  });
});

describe("mediane", () => {
  it("prend la valeur du milieu, et la moyenne des deux du milieu en nombre pair", () => {
    expect(mediane([3, 1, 2])).toBe(2);
    expect(mediane([1, 2, 3, 4])).toBe(2.5);
    expect(mediane([])).toBe(0);
  });
});

describe("formaterDuree", () => {
  it("arrondit à ce qu'on peut honnêtement affirmer", () => {
    expect(formaterDuree(20_000)).toBe("moins d'une minute");
    expect(formaterDuree(5 * 60_000)).toBe("5 min");
    expect(formaterDuree(65 * 60_000)).toBe("1 h 05");
    expect(formaterDuree(120 * 60_000)).toBe("2 h");
  });
});
