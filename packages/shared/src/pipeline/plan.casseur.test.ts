/**
 * RELECTURE ADVERSARIALE — LE PLAN DE RUN (docs/17 §5, rôle « casseur »).
 *
 * `plan.test.ts` vérifie que le plan est juste sur les cas que le dossier décrit. Ce
 * fichier-ci cherche l'inverse : les moules et les options que PERSONNE n'a écrits en
 * exemple, et qui arrivent pourtant dès qu'un deuxième moule est seedé ou qu'un curseur du
 * wizard part à sa borne. Le plan est un DAG figé en base pour la durée du run (docs/06 §5) :
 * une topologie fausse ne se corrige pas en cours de route, elle se rejoue.
 *
 * Chaque test dit POURQUOI l'attaque est pertinente, et les défauts trouvés sont marqués
 * `DÉFAUT TROUVÉ` — ils échouent volontairement, c'est leur rôle.
 */

import { describe, expect, it } from "vitest";
import {
  MIN_CHAPTER_WORDS,
  buildRunPlan,
  chapterCount,
  subPlanThrough,
  visualCount,
  wordsPerChapter,
} from "./plan";
import type { RunPlanStep } from "./plan";
import { validatePlan } from "./dag";
import { launchOptionsSchema } from "../schemas/launch";
import { moldConfigSchema, moldStructureSchema } from "../schemas/mold";
import type { MoldConfig } from "../schemas/mold";
import { BookForgeError } from "../errors";

/* ------------------------------------------------------------------ fixtures */

/** Structure du moule `essai` seedé — le point de départ de toutes les déformations. */
const structureEssai = moldStructureSchema.parse({
  items: [
    { kind: "preambule", presence: "required", targetWords: 500 },
    { kind: "introduction", presence: "required", targetWords: 900 },
    { kind: "chapitre", presence: "required" },
    { kind: "conclusion", presence: "required", targetWords: 800 },
    { kind: "essentiel", presence: "required", targetWords: 1_200 },
    { kind: "lexique", presence: "optional" },
  ],
});

function mold(overrides: Partial<MoldConfig> = {}): MoldConfig {
  return moldConfigSchema.parse({
    key: "essai",
    structure: structureEssai,
    wordsPerChapter: { min: 2_200, max: 3_000 },
    ...overrides,
  });
}

function options(overrides: Record<string, unknown> = {}) {
  // Défaut de langue `["fr"]` (tâche 2.1) : ces tests décrivent le plan bilingue.
  return launchOptionsSchema.parse({
    title: "Livre du casseur",
    locales: ["fr", "en"],
    ...overrides,
  });
}

const cles = (steps: readonly { key: string }[]): string[] => steps.map((step) => step.key);

/** Vrai si `key` dépend de `ancetre`, directement ou transitivement. */
function dependDe(steps: readonly RunPlanStep[], key: string, ancetre: string): boolean {
  const byKey = new Map(steps.map((step) => [step.key, step]));
  const vus = new Set<string>();
  const descendre = (courant: string): boolean => {
    if (vus.has(courant)) return false;
    vus.add(courant);
    for (const dep of byKey.get(courant)?.dependsOn ?? []) {
      if (dep === ancetre || descendre(dep)) return true;
    }
    return false;
  };
  return descendre(key);
}

/** Contrôles qu'un plan doit passer QUELLES QUE SOIENT les entrées qui l'ont produit. */
function planSain(plan: ReturnType<typeof buildRunPlan>, quoi: string): void {
  expect(() => validatePlan(plan.steps), `${quoi} : DAG invalide`).not.toThrow();
  expect(new Set(cles(plan.steps)).size, `${quoi} : clés en double`).toBe(plan.steps.length);
  const racines = plan.steps.filter((step) => step.dependsOn.length === 0);
  expect(cles(racines), `${quoi} : seconde racine`).toEqual(["S1"]);
  expect(plan.chapterCount, `${quoi} : zéro chapitre`).toBeGreaterThanOrEqual(1);
  expect(plan.wordsPerChapter, `${quoi} : chapitres de zéro mot`).toBeGreaterThanOrEqual(1);
}

/* ================================================ la cascade poussée à ses bornes */

describe("cascade de la longueur — bornes et moules extrêmes (docs/06 §3)", () => {
  it("reste un DAG valide quand la fourchette du moule est un point (min === max)", () => {
    // Un moule qui impose une longueur EXACTE est parfaitement légitime (un format de fiche,
    // un livre de recettes). Aucun entier ne satisfait alors les deux bornes sauf par
    // miracle arithmétique : c'est le cas où le calcul de `chapterCount` a le plus de
    // chances de se contredire (plancher > plafond).
    for (const exact of [200, 1_000, 2_500, 8_000]) {
      const rigide = mold({ wordsPerChapter: { min: exact, max: exact } });
      for (const cible of [5_000, 25_000, 50_000]) {
        const n = chapterCount(rigide, cible);
        expect(n, `${exact} mots/chapitre, cible ${cible}`).toBeGreaterThanOrEqual(1);
        expect(Number.isInteger(n), `${exact}/${cible} : compte non entier`).toBe(true);
        planSain(
          buildRunPlan({ options: options({ targetWords: cible }), mold: rigide }),
          `${exact} mots/chapitre, cible ${cible}`,
        );
      }
    }
  });

  it("tient les deux bornes du wizard avec un nombre de chapitres forcé aux siennes", () => {
    // `forcedChapters` (1..60) et `targetWords` (5 000..50 000) sont deux curseurs
    // INDÉPENDANTS de l'UI : rien n'empêche de les mettre chacun à sa borne opposée.
    //
    // ARBITRAGE (le casseur avait raison, et sa conclusion a été poussée plus loin) : le
    // couple 60 chapitres / 5 000 mots donne 72 mots par chapitre. Produire un plan « sain
    // mais absurde » aurait fait payer soixante appels pour un livre inutilisable ; le plan
    // le REFUSE désormais au lancement (`MIN_CHAPTER_WORDS`). Les combinaisons viables, elles,
    // doivent rester exécutables — c'est ce que cette boucle vérifie.
    expect(() =>
      buildRunPlan({ options: options({ forcedChapters: 60, targetWords: 5_000 }), mold: mold() }),
    ).toThrow(BookForgeError);

    for (const [chapitres, cible] of [
      [1, 5_000],
      [1, 50_000],
      [60, 50_000],
    ] as const) {
      {
        const plan = buildRunPlan({
          options: options({ forcedChapters: chapitres, targetWords: cible }),
          mold: mold(),
        });
        planSain(plan, `${chapitres} chapitres pour ${cible} mots`);
        expect(plan.chapterCount).toBe(chapitres);
        expect(cles(plan.steps)).toContain(`E3:chapitre:${chapitres}`);
        expect(cles(plan.steps)).not.toContain(`E3:chapitre:${chapitres + 1}`);
        // La chaîne de traduction se déduit du même compte : un chapitre FR sans son
        // T2 correspondant produirait un livre EN amputé sans que rien n'échoue.
        expect(cles(plan.steps)).toContain(`T2:en:chapitre:${chapitres}`);
      }
    }
  });

  it("garde les chapitres en SÉRIE même à 60 chapitres", () => {
    // La sérialisation est ce qui alimente `previousSummaries` (docs/06 §2). Une boucle qui
    // se romprait au-delà d'un certain compte ne se verrait qu'en relisant le plan.
    const plan = buildRunPlan({ options: options({ forcedChapters: 60 }), mold: mold() });
    for (let i = 2; i <= 60; i += 1) {
      expect(
        dependDe(plan.steps, `E2:chapitre:${i}`, `E4:chapitre:${i - 1}`),
        `chapitre ${i}`,
      ).toBe(true);
    }
  });

  it("plafonne les visuels à zéro sans casser la chaîne du juge visuel", () => {
    // `maxVisuals: 0` est le réglage d'un moule sans illustration (un recueil de nouvelles).
    // I5 juge « les visuels » : sans aucun visuel, il ne doit pas se retrouver sans
    // dépendance ni, pire, dépendre d'une clé `RENDU:visuel:0` inexistante.
    const sansVisuel = buildRunPlan({ options: options(), mold: mold({ maxVisuals: 0 }) });
    planSain(sansVisuel, "maxVisuals 0");
    expect(sansVisuel.visualCount).toBe(0);
    expect(cles(sansVisuel.steps).filter((key) => key.startsWith("RENDU:visuel:"))).toEqual([]);
    expect(cles(sansVisuel.steps).filter((key) => key.startsWith("I2:visuel:"))).toEqual([]);

    // Même résultat par l'autre bout : un ratio si large qu'aucun visuel n'est dû.
    const ratioEnorme = mold({ visualsPerWords: 10_000_000 });
    expect(visualCount(ratioEnorme, 50_000)).toBe(0);
    planSain(buildRunPlan({ options: options(), mold: ratioEnorme }), "ratio énorme");
  });

  it("supporte un moule qui déclare cinquante gabarits, et aucun", () => {
    // docs/10 §4 : « ajouter un moule = ajouter un fichier de config + ses gabarits, AUCUN
    // code nouveau ». La promesse ne tient que si le nombre de gabarits n'a pas de limite
    // implicite — et que chacun entre bien dans le livre AVANT les passes globales.
    const nu = buildRunPlan({ options: options(), mold: mold({ templates: [] }) });
    expect(cles(nu.steps).filter((key) => key.startsWith("MOULE:"))).toEqual([]);
    planSain(nu, "aucun gabarit de moule");

    const cinquante = mold({
      templates: Array.from({ length: 50 }, (_, index) => ({
        key: `Z${index + 1}-piece-de-moule`,
        phase: "moule" as const,
        description: `Pièce ${index + 1}`,
      })),
    });
    const plan = buildRunPlan({ options: options(), mold: cinquante });
    planSain(plan, "cinquante gabarits de moule");
    // Un gabarit de moule contracte pour UN objet (« la fiche complète d'UN prompt », « UN
    // exercice ») : il y a donc une étape par gabarit ET PAR CHAPITRE, sur le patron de
    // `U1:chapitre:<i>`. La version mono-étape ne pouvait pas compiler — six gabarits sur neuf
    // demandent `{{chapterBrief}}`, que le contexte refuse à une étape sans numéro de chapitre.
    const etapesMoule = cles(plan.steps).filter((key) => key.startsWith("MOULE:"));
    expect(etapesMoule).toHaveLength(50 * plan.chapterCount);
    for (const template of cinquante.templates) {
      for (let i = 1; i <= plan.chapterCount; i += 1) {
        const key = `MOULE:${template.key}:chapitre:${i}`;
        expect(etapesMoule, key).toContain(key);
        expect(dependDe(plan.steps, "W4", key), key).toBe(true);
      }
    }
  });

  it("refuse un moule dont les pièces fixes mangent tout le budget de mots", () => {
    // DÉFAUT TROUVÉ (mineur) : un moule dont les pièces fixes valent plus que `targetWords`
    // (ici 30 000 mots d'essentiel pour un livre de 5 000) laisse `wordsPerChapter` à 0, et
    // c'est ZOD qui refuse le plan — « wordsPerChapter : Number must be greater than 0 »,
    // sans nommer le moule ni la cause. `wordsPerChapter()` sait pourtant lever une
    // `BookForgeError` explicite pour le cas jumeau (zéro chapitre) : le budget nul mérite
    // le même traitement, sinon c'est l'utilisateur qui doit deviner que son moule est
    // dimensionné pour un autre format.
    const gouffre = mold({
      structure: moldStructureSchema.parse({
        items: [
          { kind: "essentiel", presence: "required", targetWords: 30_000 },
          { kind: "chapitre", presence: "required" },
        ],
      }),
    });
    expect(() => buildRunPlan({ options: options({ targetWords: 5_000 }), mold: gouffre })).toThrow(
      BookForgeError,
    );
  });

  it("ne laisse pas un nombre de chapitres forcé absurde traverser le calcul", () => {
    // DÉFAUT TROUVÉ (mineur) : `chapterCount` rend `forced` TEL QUEL, sans le contrôler. Le
    // schéma du wizard borne le champ à 1..60, mais cette fonction est exportée et appelée
    // avec la valeur d'une colonne (`Book.forcedChapters`) écrite avant l'ajout de la borne
    // — c'est exactement le scénario que `optionsFromBook` documente comme devant repasser
    // par un schéma. Zéro chapitre forcé rend 0, et c'est `wordsPerChapter` qui explosera
    // plus loin, sur une cause qu'il ne connaît plus.
    expect(() => chapterCount(mold(), 25_000, 0)).toThrow(BookForgeError);
    expect(() => chapterCount(mold(), 25_000, -3)).toThrow(BookForgeError);
  });
});

/* ============================== ce que le moule DÉCLARE et que le plan ignore */

describe("la structure déclarée par le moule gouverne les pièces planifiées (docs/09 §4, docs/10 §4)", () => {
  /** Le moule `fiction` seedé : ni introduction, ni conclusion, ni essentiel, ni lexique. */
  const structureFiction = moldStructureSchema.parse({
    items: [
      { kind: "preambule", presence: "optional", notes: "prologue optionnel (docs/09 §4)" },
      { kind: "chapitre", presence: "required" },
      { kind: "annexe", presence: "optional" },
    ],
    requiresARetenir: false,
    requiresAction: false,
    glossaryMinTerms: 0,
  });

  it("ne planifie pas une introduction, une conclusion et un essentiel pour un roman", () => {
    // DÉFAUT TROUVÉ PUIS CORRIGÉ pendant la relecture (une autre escouade a ajouté la
    // lecture de `presence` dans `plan.ts` le temps que ce test s'écrive) : `buildRunPlan`
    // ne lisait `structure.items` QUE pour le budget de mots. E5 (intro magistrale), E6
    // (conclusion envol) et E9 (essentiel) étaient poussées inconditionnellement — y compris
    // pour le moule `fiction` seedé, dont la structure n'en déclare aucune et dont docs/09 §4
    // dit qu'il n'en a pas : un roman recevait un « Essentiel du livre », payé, jugé,
    // fabriqué. Le test reste ici comme GARDE-FOU : c'est le critère d'acceptation de
    // docs/10 §4 (« un moule agit par sa seule config ») qui se vérifie ici.
    const roman = mold({ key: "fiction", structure: structureFiction, fiction: true });
    const keys = cles(buildRunPlan({ options: options(), mold: roman }).steps);
    expect(keys, "E5 introduction planifiée pour un roman").not.toContain("E5");
    expect(keys, "E6 conclusion planifiée pour un roman").not.toContain("E6");
    expect(keys, "E9 essentiel planifié pour un roman").not.toContain("E9");
  });

  it("ne planifie pas le lexique d'un moule qui le déclare RETIRÉ", () => {
    // Même cause, même correction concurrente : `presence: "removed"` était un mot du schéma
    // (`structureItemSchema`) que le plan n'utilisait que pour ne pas compter les mots de la
    // pièce. L'étape LEXIQUE restait planifiée, et son exécuteur ne regarde que
    // `glossaryMinTerms` : un moule qui retire le lexique en obtenait un quand même dès que
    // le seuil était franchi. « Retiré » doit vouloir dire retiré, sinon le mot ment — et le
    // moule `fiction` seedé déclare justement `glossaryMinTerms: 0`, seuil qu'un glossaire
    // VIDE franchit (`0 < 0` est faux) : la pièce aurait été générée sans un seul terme.
    const sansLexique = mold({
      structure: moldStructureSchema.parse({
        items: [
          { kind: "chapitre", presence: "required" },
          { kind: "lexique", presence: "removed" },
        ],
      }),
    });
    expect(cles(buildRunPlan({ options: options(), mold: sansLexique }).steps)).not.toContain(
      "LEXIQUE",
    );
  });

  it("refuse un moule qui déclare deux fois le même gabarit, en le NOMMANT", () => {
    // DÉFAUT TROUVÉ (mineur) : deux gabarits de même clé passent `moldConfigSchema`, puis
    // produisent deux étapes `MOULE:<clé>` identiques que `validatePlan` refuse — avec un
    // message qui parle de DAG (« Étape en double dans le plan ») là où la faute est dans le
    // fichier de config du moule. C'est très exactement la raison pour laquelle
    // `launchOptionsSchema` refuse lui-même `locales: ["fr","fr"]` au lieu de laisser le DAG
    // s'en plaindre ; le moule mérite la même politesse.
    const doublon = {
      key: "essai",
      structure: structureEssai,
      wordsPerChapter: { min: 2_200, max: 3_000 },
      templates: [
        { key: "X1-exercice", phase: "moule", description: "Énoncé" },
        { key: "X1-exercice", phase: "moule", description: "Énoncé, une seconde fois" },
      ],
    };
    expect(moldConfigSchema.safeParse(doublon).success, "doublon de gabarit accepté").toBe(false);
  });
});

/* ==================================================== sous-plan et fermeture */

describe("sous-plan — le gate du lot 3 ne doit jamais rendre un plan tronqué (docs/17)", () => {
  const plan = buildRunPlan({ options: options(), mold: mold() });

  it("reste stable si la même cible est demandée deux fois", () => {
    // La CLI et le worker construisent cette liste à partir d'arguments : un doublon y est
    // banal. Rendre deux fois les mêmes étapes produirait des clés `StepState` en double,
    // donc un `createMany` en violation d'unicité au lancement.
    const une = subPlanThrough(plan.steps, ["MANUSCRIT-COMPLET"]);
    const deux = subPlanThrough(plan.steps, ["MANUSCRIT-COMPLET", "MANUSCRIT-COMPLET"]);
    expect(cles(deux)).toEqual(cles(une));
    expect(new Set(cles(deux)).size).toBe(deux.length);
  });

  it("refuse une cible inconnue même quand une cible valide l'accompagne", () => {
    // Un plan partiel rendu malgré une cible fautive ferait croire à un run « allégé »
    // alors qu'une moitié de la demande a été perdue en silence.
    expect(() => subPlanThrough(plan.steps, ["MANUSCRIT-COMPLET", "ETAPE-IMAGINAIRE"])).toThrow(
      BookForgeError,
    );
  });

  it("rend un sous-plan qui reste un DAG pour CHAQUE étape du plan complet", () => {
    // Le lot 4 coupera ailleurs (après le double jury), le lot 6 encore ailleurs. Si une
    // seule étape du plan produit une fermeture transitive incomplète, le run correspondant
    // attendrait une dépendance absente — sans erreur, indéfiniment.
    for (const step of plan.steps) {
      const sous = subPlanThrough(plan.steps, [step.key]);
      expect(() => validatePlan(sous), `sous-plan jusqu'à ${step.key}`).not.toThrow();
      expect(cles(sous), `sous-plan jusqu'à ${step.key}`).toContain(step.key);
    }
  });
});

/* ========================================== combinaisons d'options du wizard */

describe("toutes les combinaisons du wizard produisent un plan exécutable (docs/10 §1)", () => {
  it("croise marque × formats × langues × checkpoint sans jamais casser le DAG", () => {
    // Le produit cartésien complet est le seul contrôle honnête : les tests d'exemple
    // couvrent une option à la fois, et les défauts de topologie naissent des croisements
    // (un `livre-de-marque` supprime CONTROLE-MARQUE, dont dépendent les visuels ET la
    // fabrication — une branche qui n'est plus retenue par rien).
    const marques = ["aucune", "mention-discrete", "livre-de-marque"] as const;
    const formats = [["ebook"], ["ebook", "audio"], ["ebook", "print", "grands-caracteres"]];
    const langues = [["fr"], ["fr", "en"], ["en", "fr"]];

    for (const brand of marques) {
      for (const format of formats) {
        for (const locales of langues) {
          for (const checkpointToc of [false, true]) {
            const quoi = `${brand} / ${format.join("+")} / ${locales.join("+")} / cp=${checkpointToc}`;
            const plan = buildRunPlan({
              options: options({ brand, formats: format, locales, checkpointToc }),
              mold: mold(),
            });
            planSain(plan, quoi);
            // Rien de ce qui se fabrique ne peut précéder le jugement final (docs/06 §2).
            for (const step of plan.steps) {
              if (step.queue !== "fabrication") continue;
              expect(dependDe(plan.steps, step.key, "DOUBLE-JURY"), `${quoi} — ${step.key}`).toBe(
                true,
              );
            }
          }
        }
      }
    }
  });

  it("ne dépend jamais d'une étape produite plus tard dans la lecture du plan", () => {
    // L'ordre du tableau est celui de la timeline de l'UI (docs/06 §6). Une arête « en
    // arrière » n'est pas invalide pour le DAG, mais elle afficherait une étape qui démarre
    // avant une étape déjà passée — la timeline mentirait sans qu'aucun test ne le voie.
    const plan = buildRunPlan({ options: options(), mold: mold() });
    const rang = new Map(plan.steps.map((step, index) => [step.key, index]));
    for (const step of plan.steps) {
      for (const dep of step.dependsOn) {
        expect(rang.get(dep) ?? -1, `${step.key} dépend de ${dep}, déclaré après lui`).toBeLessThan(
          rang.get(step.key) ?? -1,
        );
      }
    }
  });
});

/* ====================================================== mots par chapitre */

describe("mots par chapitre — la valeur injectée dans les prompts (docs/06 §3)", () => {
  it("ne rend jamais un compte de mots nul ou négatif pour un plan accepté", () => {
    // `wordsPerChapter` part dans le prompt E3 comme consigne de longueur. Un 0 ferait
    // demander au modèle un chapitre de zéro mot, et le Juge Structure jugerait l'écart au
    // contrat contre une cible impossible.
    for (const cible of [5_000, 7_500, 12_000, 25_000, 41_000, 50_000]) {
      for (const forces of [undefined, 1, 12, 60]) {
        // Les combinaisons non viables (60 chapitres pour 5 000 mots) sont désormais REFUSÉES
        // au lancement plutôt que rendues sous forme de chapitres de 72 mots. Le test porte
        // donc sur la promesse restante, et elle est plus forte : tout plan ACCEPTÉ a des
        // chapitres d'au moins `MIN_CHAPTER_WORDS`.
        let n: number;
        try {
          n = chapterCount(mold(), cible, forces);
        } catch (error) {
          expect(error, `${cible} mots / ${String(forces)}`).toBeInstanceOf(BookForgeError);
          continue;
        }
        expect(
          wordsPerChapter(mold(), cible, n),
          `${cible} mots / ${String(forces)}`,
        ).toBeGreaterThanOrEqual(MIN_CHAPTER_WORDS);
      }
    }
  });
});
