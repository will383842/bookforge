/**
 * RELECTURE ADVERSARIALE — LE MOTEUR DU RUN (docs/17 §5, rôle « casseur »).
 *
 * Le Livre d'Or prouve que le pipeline va au bout QUAND TOUT SE PASSE BIEN, et qu'il
 * reprend après une coupure propre. Ce fichier attaque l'autre moitié, celle que docs/06 §5
 * décrit comme contractuelle et que rien n'éprouve encore :
 *
 * - le quota tombe au milieu du run, puis le run REPART ;
 * - une étape échoue vraiment, plusieurs fois ;
 * - deux processus poussent le MÊME run en même temps (le worker relancé sans que le
 *   précédent soit mort — docs/19 R1 : « rien n'est payé deux fois ») ;
 * - la reprise passe pendant qu'une étape tourne pour de bon ;
 * - le plan archivé en base ne dit plus ce qu'il devrait dire.
 *
 * HONNÊTETÉ DU RAPPORT (docs/16 §1) : sans PostgreSQL joignable, chaque test s'arrête par
 * `ctx.skip(raison)` et apparaît IGNORÉ. Jamais vert sans avoir rien vérifié.
 */

import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { BookForgeError, canTransitionStep, createLogger, errorMessage } from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  isTestDatabaseReachable,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import {
  createGateway,
  loadFixtures,
  LlmQueue,
  MockTransport,
  type LlmTransport,
} from "@bookforge/llm";
import { loadTemplates } from "@bookforge/prompts";
import { launchRun, loadRun, markStep } from "./run";
import { driveRun } from "./drive";
import { executeStep, type ExecutorDeps } from "./execute";

/* ============================================================== mise en place */

const log = createLogger({ name: "casseur-drive", level: "error" });

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let personaId: string | undefined;
let moldId: string | undefined;

function exige<T>(ctx: TestContext, valeur: T | undefined, quoi: string): T {
  if (socleErreur !== undefined) ctx.skip(socleErreur);
  if (valeur === undefined) ctx.skip(`${quoi} indisponible`);
  return valeur as T;
}

/**
 * Transport pilotable : il délègue au mock (fixtures du disque, docs/05 §5) mais laisse le
 * test décider, appel par appel, de ce qui arrive. `MockGateway` ne sait provoquer ses
 * scénarios qu'au PREMIER appel d'un gabarit ; ici on choisit le rang, ce qui est la seule
 * façon de faire tomber une panne « au pire moment » plutôt qu'au début.
 */
class TransportPilote implements LlmTransport {
  readonly name = "casseur";
  readonly #mock = new MockTransport({ fixtures: loadFixtures() });
  readonly #appels = new Map<string, number>();

  constructor(
    private readonly incident: (promptKey: string, rang: number) => Promise<void> | void,
  ) {}

  appels(promptKey: string): number {
    return this.#appels.get(promptKey) ?? 0;
  }

  async send(input: {
    request: Parameters<LlmTransport["send"]>[0]["request"];
    model: string;
    correction?: string;
  }): Promise<{ text: string; approxTokens?: number }> {
    const rang = this.appels(input.request.promptKey) + 1;
    this.#appels.set(input.request.promptKey, rang);
    await this.incident(input.request.promptKey, rang);
    return this.#mock.send(input);
  }
}

/**
 * Un exécuteur = un PROCESSUS worker. La file est propre à chacun, et c'est exact : la file
 * à concurrence 1 de docs/05 §3 est partagée par tout un processus, pas par la machine. Deux
 * exécuteurs représentent donc deux `pnpm dev` ouverts — le cas que ce fichier attaque — et
 * non un contournement du plafond de quota.
 */
function deps(client: PrismaClient, transport: LlmTransport): ExecutorDeps {
  return {
    prisma: client,
    gateway: createGateway({ transport, queue: new LlmQueue(), sleep: () => Promise.resolve() }),
    templates: new Map(loadTemplates().map((template) => [template.key, template])),
    log,
  };
}

/** Un livre du Livre d'Or — mêmes options, pour que les fixtures du disque s'appliquent. */
async function livre(client: PrismaClient, titre: string): Promise<string> {
  const book = await client.book.create({
    data: {
      title: "Guide de test",
      subtitle: titre,
      personaId: personaId ?? "",
      moldId: moldId ?? "",
      audience: "grand-public",
      sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
      brand: "aucune",
      targetWords: 5_000,
      forcedChapters: 3,
      locales: ["fr"],
      formats: ["ebook"],
      status: "draft",
    },
  });
  return book.id;
}

/**
 * Attend un signal, mais JAMAIS indéfiniment : si l'appel LLM attendu n'a pas lieu (une
 * étape qui échoue plus tôt, un tronc momentanément cassé), un test bloqué occuperait la
 * suite pendant deux minutes avant de rendre un « timeout » qui ne dit rien. Mieux vaut
 * échouer vite, en nommant ce qu'on attendait.
 */
async function attendre(signal: Promise<void>, quoi: string): Promise<void> {
  let minuterie: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      signal,
      new Promise<never>((_, reject) => {
        minuterie = setTimeout(() => reject(new Error(`jamais atteint : ${quoi}`)), 20_000);
      }),
    ]);
  } finally {
    if (minuterie !== undefined) clearTimeout(minuterie);
  }
}

async function statutEtape(client: PrismaClient, runId: string, stepKey: string) {
  return client.stepState.findUniqueOrThrow({
    where: { runId_stepKey: { runId, stepKey } },
    select: { status: true, attempt: true, error: true, inputHash: true },
  });
}

beforeAll(async () => {
  if (!(await ensureTestDatabase())) {
    socleErreur = "base de test injoignable (docker compose up -d)";
    return;
  }
  try {
    migrateTestDatabase();
    prisma = createTestClient();
    await resetTestDatabase(prisma);
    await runSeeds(prisma);
  } catch (error) {
    socleErreur = `socle de test indisponible : ${errorMessage(error)}`;
    return;
  }
  if (!(await isTestDatabaseReachable())) {
    socleErreur = "base de test injoignable après migration";
    return;
  }
  personaId = (await prisma.authorPersona.findFirstOrThrow()).id;
  moldId = (await prisma.mold.findUniqueOrThrow({ where: { key: "guide" } })).id;
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

/* ====================================================== le quota au pire moment */

describe("pause quota et reprise (docs/06 §5, ligne 1 du tableau)", () => {
  /**
   * Monte un run de deux étapes (S1 puis S2) dont la seconde tombe UNE fois sur le quota.
   * Le quota frappe donc après un appel déjà payé : c'est le seul montage qui éprouve
   * réellement la promesse « la reprise ne repaie rien ».
   *
   * Le dossier parle du « milieu de la rédaction du chapitre 2 » ; le mécanisme y est
   * strictement le même (une étape quelconque, précédée d'étapes `done`) et ce montage-ci
   * coûte deux appels au lieu de quarante — un test de reprise doit pouvoir tourner dans le
   * gate de docs/16 §3.
   */
  async function runEnPause(client: PrismaClient, titre: string) {
    const bookId = await livre(client, titre);
    let quotaArme = true;
    const transport = new TransportPilote((promptKey) => {
      if (quotaArme && promptKey === "S2-compilateur-de-prompts") {
        quotaArme = false;
        throw new Error("Claude AI usage limit reached (simulé)");
      }
    });
    const executeur = deps(client, transport);
    const lance = await launchRun(client, { bookId, until: ["S2"] });
    const premier = await driveRun(executeur, lance.runId, { maxSteps: 20 });
    // Diagnostic : si une étape a échoué pour une autre raison que le quota simulé, le dire
    // ICI plutôt que de laisser les assertions suivantes accuser la pause quota.
    expect(
      premier.failed.map((echec) => `${echec.stepKey} → ${echec.message}`),
      "une étape a échoué avant le quota simulé",
    ).toEqual([]);
    return { transport, executeur, runId: lance.runId, premier };
  }

  it("met le RUN en pause sans marquer l'étape en échec", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, premier } = await runEnPause(client, "quota — la pause");

    expect(premier.status, "le run aurait dû se mettre en pause quota").toBe("paused_quota");
    const run = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status).toBe("paused_quota");
    expect(run.pausedReason ?? "", "la raison de la pause n'est pas affichable").not.toBe("");

    // L'étape n'a PAS échoué : elle repart telle quelle.
    const s2 = await statutEtape(client, runId, "S2");
    expect(s2.status).toBe("pending");
    expect(s2.error).toBeNull();
    // DÉFAUT TROUVÉ (mineur) : `attempt` a pourtant été incrémenté juste avant l'appel, et
    // rien ne le rend. Trois pauses quota sur la même étape la porteront au seuil des trois
    // tentatives de docs/06 §5 sans qu'elle ait jamais échoué — exactement ce que
    // `recoverRun` refuse de faire pour un redémarrage machine, et pour la même raison :
    // « un redémarrage machine n'est pas une tentative ratée ». Une pause quota non plus.
    expect(s2.attempt, "le quota a compté comme une tentative ratée").toBe(0);
  }, 120_000);

  it("REPART après la pause, conclut le run, et ne repaie rien", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { transport, executeur, runId } = await runEnPause(client, "quota — la reprise");

    // DÉFAUT TROUVÉ (CRITIQUE) : `driveRun` ne repasse JAMAIS le run en `running`. À la
    // reprise il exécute pourtant toutes les étapes restantes, puis appelle
    // `markRun(…, "completed")` — or `paused_quota → completed` est une transition ILLÉGALE
    // (`transitions.ts` : depuis `paused_quota`, seuls `running`, `cancelled` et `failed`
    // sont permis). Le run finit donc son travail et EXPLOSE à la dernière ligne : exception
    // nue hors de `driveRun`, statut figé sur `paused_quota`, verrou « un seul run actif par
    // livre » (docs/04 §3) jamais relâché — le livre devient impossible à relancer alors que
    // son manuscrit est écrit. C'est le chemin nominal de docs/06 §5 (« reprise auto
    // 15/30/60 min »), et rien ne l'éprouvait : le Livre d'Or ne connaît pas la pause.
    const second = await driveRun(executeur, runId, { maxSteps: 20 });
    expect(second.failed.map((f) => `${f.stepKey} → ${f.message}`)).toEqual([]);
    expect(second.status, "le run repris ne conclut pas").toBe("completed");
    expect(second.executed, "S1 a été repayée à la reprise").not.toContain("S1");
    expect(transport.appels("S1-carte-identite-livre"), "appels S1 après reprise").toBe(1);

    const apres = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(apres.status).toBe("completed");
    expect(apres.pausedReason, "la raison de pause survit à la reprise").toBeNull();
  }, 120_000);
});

/* ============================================== une étape qui échoue vraiment */

describe("échec répété d'une étape (docs/06 §5, ligne 3 du tableau)", () => {
  it("réessaie trois fois avant de déclarer la branche morte", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "erreur de schéma répétée");

    // Le modèle rend une sortie non conforme, encore et encore. La passerelle fait sa
    // relance unique (docs/05 §2) ; ensuite, c'est à la machine à états de décider.
    const executeur = deps(client, {
      name: "sortie-toujours-non-conforme",
      send: () => Promise.resolve({ text: '{"reponse":"jamais conforme"}' }),
    });
    const lance = await launchRun(client, { bookId, until: ["S1"] });

    const resultat = await driveRun(executeur, lance.runId, { maxSteps: 20 });
    // Aucune boucle infinie : c'est le premier acquis, et il tient.
    expect(resultat.status).toBe("failed");
    expect(resultat.failed.map((echec) => echec.stepKey)).toEqual(["S1"]);

    const s1 = await statutEtape(client, lance.runId, "S1");
    expect(s1.status).toBe("failed");
    expect(s1.error ?? "", "l'échec ne dit pas ce qui s'est passé").not.toBe("");
    // docs/06 §5 : « Étape en échec ×3 → branche marquée `failed` ». Le seuil est tenu (il
    // l'est depuis `failStep`) : ce test le VERROUILLE. Revenir à un échec définitif au
    // premier incident tuerait une branche entière sur un hoquet, et le bouton « réessayer
    // cette étape » de l'UI supposerait à tort que la machine a déjà essayé.
    expect(s1.attempt, "le seuil des trois tentatives n'est plus respecté").toBe(3);
  }, 120_000);
});

/* =========================================== deux moteurs sur le même run */

describe("deux `driveRun` concurrents sur le MÊME run (docs/19 R1)", () => {
  it("n'exécute chaque étape qu'une fois, même lancé deux fois", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "deux moteurs");

    // DÉFAUT TROUVÉ (important) : rien n'exclut deux moteurs sur un même run. Le montage est
    // DÉTERMINISTE et reproduit la situation réelle — `main.ts` relancé pendant que
    // l'instance précédente finit son étape, ou deux terminaux ouverts : le premier moteur
    // tient S1 en vol, le second démarre, `recoverRun` déclare S1 orpheline (elle est
    // `running`, et rien ne dit qui la tient), la remet `pending` et la REPAIE. Le verrou de
    // docs/04 §3 protège « un seul run ACTIF par livre » — la création du run, pas son
    // exécution. Une prise atomique (`updateMany … where status = 'pending'` : zéro ligne
    // touchée = quelqu'un d'autre l'a prise) plus un bail horodaté sur l'étape suffisent.
    let relacher: (() => void) | undefined;
    const enVol = new Promise<void>((resolve) => {
      relacher = resolve;
    });
    let signalerDepart: (() => void) | undefined;
    const parti = new Promise<void>((resolve) => {
      signalerDepart = resolve;
    });

    const transport = new TransportPilote(async (promptKey, rang) => {
      if (promptKey === "S1-carte-identite-livre" && rang === 1) {
        signalerDepart?.();
        await enVol;
      }
    });
    // Deux exécuteurs, donc deux files : c'est bien deux PROCESSUS que l'on simule.
    const premierMoteur = deps(client, transport);
    const secondMoteur = deps(client, transport);
    const lance = await launchRun(client, { bookId, until: ["S1"] });

    const premier = driveRun(premierMoteur, lance.runId, { maxSteps: 10 }).catch(
      (error: unknown) => error,
    );
    let second: unknown;
    let issue: unknown;
    try {
      // S1 doit être `running` en base, son appel réellement en cours.
      await attendre(parti, "l'appel LLM de S1 par le premier moteur");
      second = await driveRun(secondMoteur, lance.runId, { maxSteps: 10 }).catch(
        (error: unknown) => error,
      );
    } finally {
      relacher?.();
      issue = await premier;
    }

    expect(transport.appels("S1-carte-identite-livre"), "S1 payée deux fois").toBe(1);
    // Second effet du même défaut : le moteur qui tenait l'étape la retrouve `done` sans
    // l'avoir écrite, tente `done → done`, puis `done → failed` DEPUIS SON PROPRE FILET —
    // deux transitions illégales, exception nue, message d'origine perdu.
    for (const resultat of [issue, second]) {
      expect(
        resultat instanceof Error ? errorMessage(resultat) : "",
        "un des deux moteurs a explosé",
      ).toBe("");
    }
  }, 120_000);

  it("ne remet pas en attente une étape qui tourne pour de vrai", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "reprise pendant exécution");

    // DÉFAUT TROUVÉ (important, même racine) : `driveRun` appelle `recoverRun` À CHAQUE
    // démarrage, et `recoverRun` considère toute étape `running` comme orpheline. Elle ne
    // peut pas faire autrement : aucune trace ne dit QUI la tient (ni bail, ni battement de
    // cœur, ni identifiant de processus). Un second moteur remet donc en `pending` une étape
    // en cours d'appel — puis la relance. Ici, on n'appelle même pas le second moteur : on
    // demande directement à `recoverRun` ce qu'il pense d'une étape réellement en vol.
    let relacher: (() => void) | undefined;
    const enVol = new Promise<void>((resolve) => {
      relacher = resolve;
    });
    let signalerDepart: (() => void) | undefined;
    const parti = new Promise<void>((resolve) => {
      signalerDepart = resolve;
    });

    const transport = new TransportPilote(async () => {
      signalerDepart?.();
      await enVol;
    });
    const executeur = deps(client, transport);
    const lance = await launchRun(client, { bookId, until: ["S1"] });

    const course = driveRun(executeur, lance.runId, { maxSteps: 10 }).catch(() => undefined);
    let reprises: string[] = [];
    try {
      await attendre(parti, "l'appel LLM de S1"); // S1 est `running`, l'appel est en cours.
      const { recoverRun } = await import("./run");
      reprises = await recoverRun(client, lance.runId);
    } finally {
      relacher?.();
      await course;
    }

    expect(reprises, "une étape en vol a été déclarée orpheline").toEqual([]);
  }, 120_000);
});

/* ================================================= le plan archivé corrompu */

describe("un plan archivé qui ne dit plus ce qu'il devrait dire (docs/04, docs/06 §5)", () => {
  it("refuse un plan hors schéma avec une erreur TYPÉE qui nomme le run", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "plan corrompu");
    const lance = await launchRun(client, { bookId, until: ["S1"] });

    // JSON parfaitement valide, plan parfaitement faux : c'est le cas d'une migration, d'un
    // import de sauvegarde ou d'un code plus ancien. `runPlanSchema` doit le refuser — il le
    // fait — mais l'erreur remonte NUE.
    await client.pipelineRun.update({
      where: { id: lance.runId },
      data: { plan: { steps: [{ key: "S1" }], chapterCount: 0 } },
    });

    const erreur = await loadRun(client, lance.runId).catch((error: unknown) => error);
    // DÉFAUT TROUVÉ (mineur) : c'est une `ZodError` brute qui sort, alors que le même cas —
    // relire une colonne `Json` écrite par un code plus ancien — est enveloppé dans une
    // `BookForgeError` lisible par `parseSnapshotContent` (packages/prompts/src/snapshot.ts),
    // avec le motif explicite qu'« un gel à demi lisible ferait un diagnostic à demi faux ».
    // Le plan mérite le même soin : sans code d'erreur BookForge, la CLI et l'UI ne savent
    // pas le classer, et le run reste ACTIF — donc le livre reste verrouillé (docs/04 §3),
    // sans qu'aucun écran ne permette de le débloquer.
    expect(erreur, "erreur non typée sur un plan corrompu").toBeInstanceOf(BookForgeError);
  }, 120_000);
});

/* ======================================== rejouer une étape déjà faite */

describe("une étape `done` dont les entrées ont changé (docs/04 §1, docs/15)", () => {
  it("est rejouable au lieu de casser sur une transition illégale", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "inputHash périmé");

    const transport = new TransportPilote(() => {});
    const executeur = deps(client, transport);
    const lance = await launchRun(client, { bookId, until: ["S1"] });
    await driveRun(executeur, lance.runId, { maxSteps: 10 });

    // Les entrées ont bougé (édition manuelle, run partiel de docs/15, gabarit recompilé) :
    // `needsRerun` dit alors « rejoue ». C'est le contrat de docs/04 §1, dans son sens le
    // moins souvent testé — celui où le hash NE correspond PAS.
    await client.stepState.update({
      where: { runId_stepKey: { runId: lance.runId, stepKey: "S1" } },
      data: { inputHash: "hash-de-la-version-precedente" },
    });

    const etape = lance.plan.steps.find((step) => step.key === "S1");
    expect(etape, "S1 absente du plan").toBeDefined();
    const issue = await executeStep(executeur, lance.runId, etape ?? lance.plan.steps[0]!).catch(
      (error: unknown) => error,
    );

    // DÉFAUT TROUVÉ (important) : `executeStep` enchaîne `markStep(… "running")` sur une
    // étape `done`, or `done → running` est ILLÉGALE (`transitions.ts` n'autorise que
    // `done → pending`). L'étape n'est donc pas rejouable : elle lève. Pire, le filet de
    // `drive.ts` (`executerAvecFilet`) tente alors `done → failed`, elle aussi illégale :
    // l'exception sort DU BLOC CATCH, le message d'origine est perdu et `driveRun` meurt.
    // Le correctif tient en une ligne — repasser par `pending` avant `running`, comme le
    // fait déjà le filet pour les étapes `pending`.
    expect(issue, `executeStep a levé : ${errorMessage(issue)}`).not.toBeInstanceOf(Error);
  }, 120_000);

  it("ne peut de toute façon pas être marquée `failed` par le filet de sécurité", () => {
    // Pur, sans base : c'est la moitié du défaut ci-dessus qui se démontre en deux lignes.
    // `executerAvecFilet` promet qu'« une étape ne reste JAMAIS `running` » et marque
    // `failed` tout ce qui n'y est pas déjà. Deux statuts sur cinq ne l'acceptent pas.
    expect(canTransitionStep("done", "failed")).toBe(false);
    expect(canTransitionStep("skipped", "failed")).toBe(false);
  });
});

/* ================================================ le gel du PromptSet (docs/07 §4) */

describe("le gel archive les VERSIONS réelles des gabarits (docs/07 §4 et §5)", () => {
  it("fige la version du catalogue, pas un 1 de convenance", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "gel et versions");

    // docs/07 §5 : « toute édition d'un gabarit maître crée une version ». On simule un
    // catalogue qui a vécu : S1 en est à sa troisième version.
    await client.promptTemplate.update({
      where: { key_version: { key: "S1-carte-identite-livre", version: 1 } },
      data: { version: 3 },
    });

    const transport = new TransportPilote(() => {});
    const executeur = deps(client, transport);
    const lance = await launchRun(client, { bookId, until: ["PROMPT-SNAPSHOT"] });
    const resultat = await driveRun(executeur, lance.runId, { maxSteps: 30 });
    expect(
      resultat.failed.map((echec) => `${echec.stepKey} → ${echec.message}`),
      "le gel n'a pas été atteint",
    ).toEqual([]);

    const gel = await client.promptSnapshot.findUniqueOrThrow({ where: { runId: lance.runId } });
    const contenu = gel.content as { prompts?: { templateKey: string; templateVersion: number }[] };
    const s1 = (contenu.prompts ?? []).find((p) => p.templateKey === "S1-carte-identite-livre");

    // DÉFAUT TROUVÉ (important) : `gelerLePromptSet` (execute.ts) construit ses entrées avec
    // `version: 1`, en dur, pour TOUS les gabarits. `snapshot.ts` avertit pourtant en toutes
    // lettres que la version « naît en base (PromptTemplate.version) […] l'appelant la
    // fournit ici plutôt que ce module ne l'invente — une version devinée rendrait le gel
    // faux sans le dire ». C'est exactement ce qui se produit : le gel affirme que le livre a
    // été écrit avec la version 1 de chaque gabarit. `verifySnapshot` déclarera donc le
    // livre non rejouable (VERSION_DIFFERENTE) dès la première édition d'un gabarit — ou,
    // pire, rejouable à tort si le catalogue revient un jour en version 1. La traçabilité
    // « un livre est re-générable avec ses prompts d'époque » repose entièrement là-dessus.
    expect(s1?.templateVersion, "version figée pour S1").toBe(3);
  }, 180_000);
});

/* ============================================ transitions illégales explicites */

describe("`markStep` ne laisse pas réécrire l'histoire d'une étape", () => {
  it("refuse une transition illégale et une étape absente du run", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "transitions");
    const lance = await launchRun(client, { bookId, until: ["S1"] });

    await expect(
      markStep(client, lance.runId, "ETAPE-JAMAIS-PLANIFIEE", "done"),
      "une étape inconnue a été marquée",
    ).rejects.toBeInstanceOf(BookForgeError);

    await markStep(client, lance.runId, "S1", "running");
    await markStep(client, lance.runId, "S1", "done");
    // `done → running` referait une étape déjà payée ; `done → failed` masquerait une
    // réussite derrière un échec. Les deux doivent être refusées.
    await expect(markStep(client, lance.runId, "S1", "running")).rejects.toBeInstanceOf(
      BookForgeError,
    );
    await expect(markStep(client, lance.runId, "S1", "failed")).rejects.toBeInstanceOf(
      BookForgeError,
    );
  }, 120_000);
});
