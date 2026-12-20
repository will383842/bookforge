/**
 * Machine à états, DAG et idempotence (docs/06 §1, §5, §6).
 *
 * docs/16 §2 exige **100 % de couverture** sur la machine à états : c'est elle qui décide
 * ce qui est rejoué, donc repayé en quota, et ce qui reprend après une coupure. Chaque
 * transition légale ET illégale est éprouvée.
 */

import { describe, expect, it } from "vitest";
import { BookForgeError } from "../errors";
import { RUN_STATUSES, STEP_STATUSES } from "../schemas/pipeline";
import {
  DEFINITIVE_RUN_STATUSES,
  SETTLED_STEP_STATUSES,
  TERMINAL_RUN_STATUSES,
  canTransitionRun,
  canTransitionStep,
  reclaimOrphanSteps,
  transitionRun,
  transitionStep,
} from "./transitions";
import {
  blockedSteps,
  isRunSettled,
  readySteps,
  runProgress,
  validatePlan,
  type PlanStep,
  type StepView,
} from "./dag";
import { canonicalize, computeInputHash, needsRerun } from "./input-hash";

/* ------------------------------------------------------------- transitions d'étape */

describe("transitions d'étape (docs/06 §1)", () => {
  it("suit le cycle nominal pending → running → done", () => {
    expect(transitionStep("pending", "running")).toBe("running");
    expect(transitionStep("running", "done")).toBe("done");
  });

  it("autorise running → pending : c'est la REPRISE, pas une anomalie", () => {
    // Pause quota ou redémarrage de la machine — le test de robustesse n°1 de docs/16.
    expect(transitionStep("running", "pending")).toBe("pending");
  });

  it("autorise running → failed, et le retour par « réessayer cette étape »", () => {
    expect(transitionStep("running", "failed")).toBe("failed");
    expect(transitionStep("failed", "pending")).toBe("pending");
  });

  it("autorise done → pending : un run partiel peut relancer une étape déjà faite", () => {
    expect(transitionStep("done", "pending")).toBe("pending");
  });

  it("autorise pending → skipped sans passer par running", () => {
    expect(transitionStep("pending", "skipped")).toBe("skipped");
    expect(transitionStep("skipped", "pending")).toBe("pending");
  });

  it("REFUSE les transitions illégales par une erreur du domaine", () => {
    const illegales: [string, string][] = [
      ["pending", "done"],
      ["pending", "failed"],
      ["done", "running"],
      ["done", "failed"],
      ["failed", "done"],
      ["failed", "running"],
      ["skipped", "done"],
      ["running", "skipped"],
    ];
    for (const [from, to] of illegales) {
      expect(canTransitionStep(from as never, to as never), `${from} → ${to}`).toBe(false);
      const echec = (): unknown => transitionStep(from as never, to as never, "E3");
      expect(echec).toThrow(BookForgeError);
      expect(echec).toThrow(/E3/);
    }
  });

  it("couvre TOUS les statuts déclarés — aucun état orphelin", () => {
    // Un statut ajouté au schéma sans transition déclarée serait un cul-de-sac silencieux.
    for (const status of STEP_STATUSES) {
      const sorties = STEP_STATUSES.filter((cible) => canTransitionStep(status, cible));
      if (status === "pending") expect(sorties.length).toBeGreaterThan(0);
      else expect(sorties.length).toBeGreaterThan(0);
    }
  });

  it("`SETTLED_STEP_STATUSES` recense ce qui ne bloque plus le DAG", () => {
    expect([...SETTLED_STEP_STATUSES].sort()).toEqual(["done", "failed", "skipped"]);
  });
});

/* --------------------------------------------------------------- transitions de run */

describe("transitions de run (docs/06 §1)", () => {
  it("permet les deux pauses et la reprise", () => {
    expect(transitionRun("running", "paused_quota")).toBe("paused_quota");
    expect(transitionRun("paused_quota", "running")).toBe("running");
    expect(transitionRun("running", "paused_user")).toBe("paused_user");
    expect(transitionRun("paused_user", "running")).toBe("running");
  });

  it("permet l'annulation depuis une pause, sans repasser par running", () => {
    expect(transitionRun("paused_quota", "cancelled")).toBe("cancelled");
    expect(transitionRun("paused_user", "cancelled")).toBe("cancelled");
  });

  it("rend `completed` et `cancelled` DÉFINITIFS", () => {
    // Un run abouti ne repart pas : une nouvelle génération est un NOUVEAU run. C'est ce
    // qui garde l'historique lisible.
    for (const definitif of DEFINITIVE_RUN_STATUSES) {
      for (const cible of RUN_STATUSES) {
        expect(canTransitionRun(definitif, cible), `${definitif} → ${cible}`).toBe(false);
      }
    }
  });

  it("ouvre à `failed` UNE seule porte — `running`, la reprise après correction", () => {
    // `failed` ne dit pas une fin, il dit qu'une étape est tombée : souvent pour une cause
    // extérieure au livre (limite d'abonnement, gabarit à corriger). Le rouvrir évite de
    // repayer des dizaines d'étapes acquises. Mais UNE porte, pas deux : un run échoué ne
    // saute pas directement à `completed`, ce qui publierait un livre jamais terminé.
    expect(canTransitionRun("failed", "running")).toBe(true);
    for (const cible of RUN_STATUSES.filter((statut) => statut !== "running")) {
      expect(canTransitionRun("failed", cible), `failed → ${cible}`).toBe(false);
    }
  });

  it("garde `failed` parmi les statuts qui LIBÈRENT le verrou, bien qu'il puisse repartir", () => {
    // « Terminal » (ne tient pas le verrou) et « définitif » (ne repart jamais) ont cessé
    // de coïncider : un livre doit pouvoir recevoir un run neuf après un échec, ET ce run
    // échoué doit pouvoir reprendre. C'est la vérification explicite de `resume-run`, pas
    // la machine à états, qui interdit les deux à la fois.
    expect(TERMINAL_RUN_STATUSES).toContain("failed");
    expect(DEFINITIVE_RUN_STATUSES).not.toContain("failed");
  });

  it("REFUSE une pause depuis une pause, et le passage direct d'une pause à completed", () => {
    expect(canTransitionRun("paused_quota", "paused_user")).toBe(false);
    expect(canTransitionRun("paused_user", "paused_quota")).toBe(false);
    expect(canTransitionRun("paused_quota", "completed")).toBe(false);
    const echec = (): unknown => transitionRun("paused_user", "completed", "run_1");
    expect(echec).toThrow(BookForgeError);
    expect(echec).toThrow(/run_1/);
  });
});

/* ------------------------------------------------------------------------ reprise */

describe("reprise après coupure (docs/06 §5, test de robustesse n°1)", () => {
  it("remet en pending les étapes restées running, et TOUCHE À RIEN D'AUTRE", () => {
    const avant = [
      { key: "S1", status: "done" as const },
      { key: "S2", status: "running" as const },
      { key: "S3", status: "pending" as const },
      { key: "S4", status: "failed" as const },
      { key: "S5", status: "skipped" as const },
    ];
    expect(reclaimOrphanSteps(avant)).toEqual([
      { key: "S1", status: "done" },
      { key: "S2", status: "pending" },
      { key: "S3", status: "pending" },
      { key: "S4", status: "failed" },
      { key: "S5", status: "skipped" },
    ]);
  });

  it("ne modifie pas le tableau d'origine", () => {
    const avant = [{ key: "S2", status: "running" as const }];
    reclaimOrphanSteps(avant);
    expect(avant[0]?.status).toBe("running");
  });
});

/* ---------------------------------------------------------------------------- DAG */

const PLAN: PlanStep[] = [
  { key: "S1", cost: 1 },
  { key: "S2", dependsOn: ["S1"], cost: 3 },
  { key: "S3", dependsOn: ["S2"], cost: 1 },
  { key: "S4", dependsOn: ["S2"], cost: 1 },
  { key: "S5", dependsOn: ["S3", "S4"], cost: 5 },
];

function etats(entries: Record<string, StepView["status"]>): StepView[] {
  return Object.entries(entries).map(([key, status]) => ({ key, status }));
}

describe("plan de run : validation", () => {
  it("accepte un plan correct", () => {
    expect(() => validatePlan(PLAN)).not.toThrow();
  });

  it("refuse une clé en double", () => {
    expect(() => validatePlan([{ key: "S1" }, { key: "S1" }])).toThrow(/double/);
  });

  it("refuse une dépendance inexistante", () => {
    expect(() => validatePlan([{ key: "S1", dependsOn: ["FANTOME"] }])).toThrow(/FANTOME/);
  });

  it("refuse un CYCLE — sinon le run paraîtrait figé sans erreur", () => {
    const cycle: PlanStep[] = [
      { key: "A", dependsOn: ["C"] },
      { key: "B", dependsOn: ["A"] },
      { key: "C", dependsOn: ["B"] },
    ];
    expect(() => validatePlan(cycle)).toThrow(/[Cc]ycle/);
  });

  it("refuse une auto-dépendance", () => {
    expect(() => validatePlan([{ key: "A", dependsOn: ["A"] }])).toThrow(/[Cc]ycle/);
  });
});

describe("étapes lançables (docs/06 §1 : dépendances `done`)", () => {
  it("ne lance que la racine au départ", () => {
    expect(readySteps(PLAN, []).map((s) => s.key)).toEqual(["S1"]);
  });

  it("débloque les branches parallèles quand leur dépendance commune est done", () => {
    const prets = readySteps(PLAN, etats({ S1: "done", S2: "done" }));
    expect(prets.map((s) => s.key)).toEqual(["S3", "S4"]);
  });

  it("attend TOUTES les dépendances, pas une seule", () => {
    const prets = readySteps(PLAN, etats({ S1: "done", S2: "done", S3: "done" }));
    expect(prets.map((s) => s.key)).toEqual(["S4"]);
  });

  it("n'avance pas devant un ANCÊTRE remis en attente (rejeu d'une étape `done`, 3.5-b)", () => {
    // S1 → S2 → S3 : S2 est rejouée (remise `pending`), S3 est restée `pending`. Même si une
    // dépendance directe de S3 était `done`, tant qu'un ancêtre attend, rien ne part.
    const chaine: PlanStep[] = [
      { key: "A" },
      { key: "B", dependsOn: ["A"] },
      { key: "C", dependsOn: ["B"] },
      { key: "D", dependsOn: ["A", "C"] },
    ];
    expect(
      readySteps(chaine, etats({ A: "done", B: "pending", C: "done" })).map((s) => s.key),
    ).toEqual(["B"]);
    expect(readySteps(chaine, etats({ A: "done", B: "running", C: "done" }))).toEqual([]);
    expect(
      readySteps(chaine, etats({ A: "done", B: "done", C: "done" })).map((s) => s.key),
    ).toEqual(["D"]);
  });

  it("une étape remise en attente ne part pas si un ANCÊTRE est `failed` ou `skipped` (PR 47, point 5)", () => {
    // A → B → C : A est tombée, B est restée `done` (rejeu), C a été remise en attente.
    const chaine: PlanStep[] = [
      { key: "A" },
      { key: "B", dependsOn: ["A"] },
      { key: "C", dependsOn: ["B"] },
    ];
    expect(readySteps(chaine, etats({ A: "failed", B: "done", C: "pending" }))).toEqual([]);
    expect(readySteps(chaine, etats({ A: "skipped", B: "done", C: "pending" }))).toEqual([]);
  });

  it("un run ordinaire est inchangé par la règle des ancêtres tombés (PR 47, point 5)", () => {
    const chaine: PlanStep[] = [
      { key: "A" },
      { key: "B", dependsOn: ["A"] },
      { key: "C", dependsOn: ["B"] },
      { key: "X" },
      { key: "Y", dependsOn: ["X"] },
    ];
    // Branche X tombée : Y ne part pas (comme avant) ; la branche A → B → C avance normalement.
    expect(readySteps(chaine, etats({ A: "done", X: "failed" })).map((s) => s.key)).toEqual(["B"]);
    expect(
      readySteps(chaine, etats({ A: "done", B: "done", X: "skipped" })).map((s) => s.key),
    ).toEqual(["C"]);
    expect(readySteps(chaine, etats({})).map((s) => s.key)).toEqual(["A", "X"]);
  });

  it("ne relance pas une étape déjà en cours ou terminée", () => {
    expect(readySteps(PLAN, etats({ S1: "running" }))).toEqual([]);
    expect(readySteps(PLAN, etats({ S1: "done", S2: "running" }))).toEqual([]);
  });

  it("une dépendance FAILED ne débloque pas : la branche s'arrête là", () => {
    // docs/06 §5 : « n'arrête que sa branche ». Partir avec une entrée absente produirait
    // un artefact faux, ce qui est pire que de ne rien produire.
    expect(readySteps(PLAN, etats({ S1: "failed" }))).toEqual([]);
    expect(readySteps(PLAN, etats({ S1: "done", S2: "skipped" }))).toEqual([]);
  });
});

describe("étapes définitivement bloquées", () => {
  it("désigne toute la descendance d'un échec", () => {
    const bloquees = blockedSteps(PLAN, etats({ S1: "done", S2: "failed" }));
    expect(bloquees.map((s) => s.key).sort()).toEqual(["S3", "S4", "S5"]);
  });

  it("ne bloque QUE la branche concernée", () => {
    const plan: PlanStep[] = [
      { key: "A" },
      { key: "B", dependsOn: ["A"] },
      { key: "C" },
      { key: "D", dependsOn: ["C"] },
    ];
    const bloquees = blockedSteps(plan, etats({ A: "failed", C: "done" }));
    expect(bloquees.map((s) => s.key)).toEqual(["B"]);
  });

  it("ne signale rien quand tout va bien", () => {
    expect(blockedSteps(PLAN, etats({ S1: "done" }))).toEqual([]);
  });
});

describe("progression pondérée (docs/06 §6 : pas de 99 % qui dure une heure)", () => {
  it("pondère par le coût, pas par le nombre d'étapes", () => {
    // S1 vaut 1 sur 11 : une moyenne d'étapes annoncerait 20 %, ce qui serait un mensonge.
    expect(runProgress(PLAN, etats({ S1: "done" }))).toBeCloseTo(1 / 11, 5);
    expect(runProgress(PLAN, etats({ S1: "done", S2: "done" }))).toBeCloseTo(4 / 11, 5);
  });

  it("compte `skipped` comme acquis — sinon la barre resterait bloquée à jamais", () => {
    expect(runProgress(PLAN, etats({ S1: "skipped", S2: "done" }))).toBeCloseTo(4 / 11, 5);
  });

  it("ne compte NI running NI failed comme acquis", () => {
    expect(runProgress(PLAN, etats({ S1: "running" }))).toBe(0);
    expect(runProgress(PLAN, etats({ S1: "failed" }))).toBe(0);
  });

  it("rend 1 sur un plan vide, sans diviser par zéro", () => {
    expect(runProgress([], [])).toBe(1);
    expect(runProgress([{ key: "A", cost: 0 }], [])).toBe(1);
  });

  it("prend 1 comme coût par défaut", () => {
    expect(runProgress([{ key: "A" }, { key: "B" }], etats({ A: "done" }))).toBe(0.5);
  });
});

describe("fin de run", () => {
  it("est réglé quand tout est done", () => {
    expect(
      isRunSettled(PLAN, etats({ S1: "done", S2: "done", S3: "done", S4: "done", S5: "done" })),
    ).toBe(true);
  });

  it("est réglé quand le reste est définitivement bloqué", () => {
    // Plus rien ne peut avancer : le run doit conclure au lieu d'attendre indéfiniment.
    expect(isRunSettled(PLAN, etats({ S1: "done", S2: "failed" }))).toBe(true);
  });

  it("n'est PAS réglé tant qu'une étape est lançable ou en cours", () => {
    expect(isRunSettled(PLAN, etats({ S1: "done" }))).toBe(false);
    expect(isRunSettled(PLAN, etats({ S1: "running" }))).toBe(false);
  });

  it("est réglé sur un plan vide", () => {
    expect(isRunSettled([], [])).toBe(true);
  });
});

/* -------------------------------------------------------------------- inputHash */

describe("idempotence par inputHash (docs/06 §1, docs/19 R1)", () => {
  it("rend la MÊME empreinte quel que soit l'ordre des clés", () => {
    // Sans stabilité, un simple changement d'ordre de sérialisation ferait tout recalculer
    // — c'est-à-dire repayer en quota ce qui était déjà acquis.
    const a = computeInputHash("E3", { titre: "T", mots: 1200, options: { ton: 3, densite: 5 } });
    const b = computeInputHash("E3", { options: { densite: 5, ton: 3 }, mots: 1200, titre: "T" });
    expect(a).toBe(b);
  });

  it("distingue deux étapes aux mêmes entrées", () => {
    expect(computeInputHash("E3", { a: 1 })).not.toBe(computeInputHash("E4", { a: 1 }));
  });

  it("change dès qu'une entrée change", () => {
    expect(computeInputHash("E3", { a: 1 })).not.toBe(computeInputHash("E3", { a: 2 }));
  });

  it("préserve l'ORDRE des tableaux, qui porte du sens", () => {
    expect(computeInputHash("A", { l: [1, 2] })).not.toBe(computeInputHash("A", { l: [2, 1] }));
  });

  it("traite `undefined` comme absent, pas comme une valeur distincte", () => {
    expect(computeInputHash("A", { a: 1, b: undefined })).toBe(computeInputHash("A", { a: 1 }));
  });

  it("ne confond pas NaN, Infinity et null", () => {
    // Tous trois deviennent `null` en JSON : sans traitement, trois entrées différentes
    // partageraient une empreinte, et deux d'entre elles ne seraient jamais recalculées.
    const nan = computeInputHash("A", { v: Number.NaN });
    const inf = computeInputHash("A", { v: Number.POSITIVE_INFINITY });
    const nul = computeInputHash("A", { v: null });
    expect(new Set([nan, inf, nul]).size).toBe(3);
  });

  it("normalise les dates", () => {
    const date = new Date("2026-08-04T10:00:00.000Z");
    expect(canonicalize({ d: date })).toEqual({ d: "2026-08-04T10:00:00.000Z" });
  });

  it("canonicalise récursivement les tableaux d'objets", () => {
    expect(canonicalize([{ b: 1, a: 2 }])).toEqual([{ a: 2, b: 1 }]);
  });
});

describe("faut-il rejouer une étape ?", () => {
  const hash = computeInputHash("E3", { a: 1 });

  it("oui si elle n'a jamais tourné", () => {
    expect(needsRerun(undefined, hash)).toBe(true);
  });

  it("oui si elle n'est pas `done`", () => {
    for (const status of ["pending", "running", "failed", "skipped"]) {
      expect(needsRerun({ status, inputHash: hash }, hash), status).toBe(true);
    }
  });

  it("oui si les entrées ont changé", () => {
    expect(needsRerun({ status: "done", inputHash: "autre" }, hash)).toBe(true);
    expect(needsRerun({ status: "done", inputHash: null }, hash)).toBe(true);
  });

  it("NON si elle est done avec les mêmes entrées — rien n'est payé deux fois", () => {
    expect(needsRerun({ status: "done", inputHash: hash }, hash)).toBe(false);
  });
});

/* ------------------------------------------------- branches défensives (couverture) */

describe("robustesse des gardes (docs/16 §2 : 100 % sur la machine à états)", () => {
  it("un statut inconnu n'ouvre AUCUNE transition, au lieu de planter", () => {
    // Une valeur venue de la base qui ne serait plus dans l'énumération ne doit pas faire
    // tomber le worker : elle ne débloque simplement rien.
    expect(canTransitionStep("inconnu" as never, "running")).toBe(false);
    expect(canTransitionRun("inconnu" as never, "running")).toBe(false);
  });

  it("nomme l'étape ou le run quand on le lui donne, et reste lisible sinon", () => {
    expect(() => transitionStep("done", "running")).toThrow(/pending|done → running/);
    try {
      transitionStep("done", "running");
    } catch (error) {
      expect((error as BookForgeError).message).not.toMatch(/\(\)/);
    }
    try {
      transitionRun("completed", "running");
    } catch (error) {
      expect((error as BookForgeError).message).not.toMatch(/\(\)/);
    }
  });

  it("`blockedSteps` ne boucle pas sur un plan cyclique qui aurait échappé à la validation", () => {
    // `validatePlan` refuse les cycles, mais `blockedSteps` peut être appelé sur un plan
    // reconstitué depuis la base : il doit rendre la main plutôt que de boucler à l'infini.
    const cyclique: PlanStep[] = [
      { key: "A", dependsOn: ["B"] },
      { key: "B", dependsOn: ["A"] },
    ];
    expect(() => blockedSteps(cyclique, etats({ A: "pending", B: "pending" }))).not.toThrow();
    expect(blockedSteps(cyclique, etats({ A: "pending", B: "pending" }))).toEqual([]);
  });
});
