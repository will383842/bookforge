/**
 * PARCOURS ALÉATOIRES À GRAINE FIXE du tribunal `clarte-1` (PR 64, 3e passage, point 6).
 *
 * Rejoue, contre une vraie base et `runChapterTribunal` (passerelle simulée, aucun appel payant),
 * des parcours tirés d'une graine fixe : refus, quotas (coupures), retouches humaines (dont
 * fins de ligne Windows et espaces finaux), accords de Will, restaurations de la meilleure
 * version. Invariants vérifiés à CHAQUE reprise :
 *  1. aucune convergence avec un juge bloquant en refus ou jamais entendu sur le texte final ;
 *  2. aucun arrêt pour arbitrage sans bouton : la liste nommée est celle de `verdictsArbitrables`,
 *     la MÊME que celle de l'écran (`synthetiserQualite`) et du script (`selectionnerArbitrables`) ;
 *  3. aucun appel payé deux fois pour le même juge et la même empreinte ;
 *  4. tout parcours finit.
 *
 * PARCOURS (défaut 2000) et PARCOURS_GRAINE (défaut 20261220) règlent la taille et la graine.
 */
import { afterAll, beforeAll, describe, it, type TestContext } from "vitest";
import { createLogger, errorMessage, type RunPlanStep } from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import { JUDGE_SEEDS } from "@bookforge/db/seed";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { createMockGateway, createPrismaJournal, type MockFixture } from "@bookforge/llm";
import { loadTemplates } from "@bookforge/prompts";
import { etatsDesJuges, verdictsArbitrables } from "@bookforge/shared";
import { buildContext, upsertPiece, type ExecutorDeps } from "../execute";
import { launchRun } from "../run";
import { arbitrateVerdicts, runChapterTribunal } from "../tribunal";
import { selectionnerArbitrables } from "../../../../scripts/lib/arbitrage-chapitre";
import { synthetiserQualite } from "../../../studio/src/lib/verdicts";
import { JUGES_CHAPITRE_CLARTE, empreinteTexte } from "./juges";

const log = createLogger({ name: "clarte-parcours", level: "error" });

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let personaId: string | undefined;
let moldId: string | undefined;

function exige<T>(ctx: TestContext, valeur: T | undefined, quoi: string): T {
  if (socleErreur !== undefined) ctx.skip(socleErreur);
  if (valeur === undefined) ctx.skip(`${quoi} indisponible`);
  return valeur as T;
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
    await runSeeds(prisma, { onWarning: () => {} });
    personaId = (await prisma.authorPersona.findFirstOrThrow()).id;
    moldId = (await prisma.mold.findFirstOrThrow({ where: { key: "guide" } })).id;
  } catch (error) {
    socleErreur = `socle de test indisponible : ${errorMessage(error)}`;
  }
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

/* ------------------------------------------------------------------- fixtures */

const BASE =
  "Je garde mes photos sur deux disques. Le premier reste dans la maison. " +
  "Le second dort chez ma mère. Chaque semaine je fais une copie. Cela prend cinq minutes.";
const CITATIONS = ["je fais une copie", "cinq minutes", "mes photos"] as const;
const texteAvec = (mot: string): string => `${BASE} La marque ${mot} est posée.`;
const ALPHA = texteAvec("alpha");
/** La marque avance d'un mot à chaque passe : assez de mots pour les parcours les plus longs. */
const MOTS = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel", "india"];
const SUITE: Record<string, string> = Object.fromEntries(
  MOTS.map((mot, i) => [mot, MOTS[(i + 1) % MOTS.length] ?? "alpha"]),
);

function verdictPour(cle: string, score: number): MockFixture {
  const seed = JUDGE_SEEDS.find((s) => s.key === cle && s.language === "fr");
  if (seed === undefined) throw new Error(`seed absent : ${cle}`);
  return {
    criterionScores: seed.rubric.criteria.map((c) => ({
      criterion: c.key,
      score,
      reason: `Ancré sur la grille (${c.key}).`,
    })),
    charges: Array.from({ length: seed.rubric.minCharges }, (_, i) => ({
      criterion: seed.rubric.criteria[0]?.key ?? "clarte",
      severity: "majeur" as const,
      quote: CITATIONS[i % CITATIONS.length] ?? CITATIONS[0],
      location: "paragraphe 1",
      explanation: "Reproche cité verbatim.",
    })),
    strengths: ["Concret."],
    summary: "Verdict de fixture.",
  };
}

/** Une passe de réécriture : fait avancer la marque (alpha → bravo → charlie). */
function passe(pass: "W1" | "W2" | "W3", compiled: string): MockFixture {
  const mot = /marque ([a-z]+) est posée/.exec(compiled)?.[1] ?? "alpha";
  const suivant = SUITE[mot] ?? "charlie";
  const avant = `La marque ${mot} est posée.`;
  // Le texte écrit par la passe porte ce que la typographie réécrit à l'enregistrement :
  // apostrophe droite, points de suspension, espace avant les deux-points.
  const apres =
    suivant === "bravo"
      ? "La marque bravo est posée. L'ordinateur tombe... Pourquoi : parce que."
      : `La marque ${suivant} est posée.`;
  const socle = {
    content: texteAvec(suivant),
    wordCountBefore: 20,
    wordCountAfter: 20,
    tagsBefore: { fig: 0, encadre: 0, aretenir: 0, lexique: 0, action: 0 },
    tagsAfter: { fig: 0, encadre: 0, aretenir: 0, lexique: 0, action: 0 },
    removed: [],
    unaddressed: [],
  };
  if (pass === "W1") {
    return {
      ...socle,
      factsUsed: [],
      changes: [
        {
          chargeQuote: avant,
          operation: "reformule" as const,
          excerptBefore: avant,
          excerptAfter: apres,
          rationale: "Une marque après l'autre.",
        },
      ],
    };
  }
  if (pass === "W2") {
    return {
      ...socle,
      changes: [{ before: avant, after: apres, tic: "autre" as const, rationale: "Une marque." }],
      meaningDrifts: [],
    };
  }
  return {
    ...socle,
    rewrittenSentences: [{ before: avant, after: apres, obstacle: "phrase longue" }],
    addedAnalogies: [],
    glossarySuggestions: [],
    ideasDropped: [],
    averageSentenceWordsAfter: 8,
  };
}

interface Scenario {
  /** Note rendue par un juge pour le texte qu'il reçoit (`compiled`). */
  note: (cle: string, compiled: string) => number;
  /** Juges dont le premier appel épuise le quota (une fois). */
  quota?: readonly string[];
  /** Quota épuisé (une fois) au premier appel de ce juge dont le prompt satisfait la condition. */
  quotaSi?: (cle: string, compiled: string) => boolean;
  /** Ce que chaque juge a reçu, dans l'ordre. */
  espion?: { cle: string; compiled: string }[];
  /** Posé par le test lui-même quand le quota a été tiré : il ne l'est qu'une fois. */
  quotaTire?: boolean;
  /** Quota épuisé (une fois) à cet appel d'une passe (1 = premier appel de la passe dans la gateway). */
  quotaPasse?: { cle: string; appel: number };
  quotaPasseTire?: boolean;
  /** Les passes s'abstiennent : texte rendu à l'identique, `unaddressed` motivé (D-142). */
  abstention?: boolean;
}

/** Une passe qui rend le texte tel quel et motive son refus (`unaddressed`). */
function passeAbstenue(pass: "W1" | "W2" | "W3", compiled: string): MockFixture {
  const mot = /marque ([a-z]+) est posée/.exec(compiled)?.[1] ?? "alpha";
  return {
    ...(passe(pass, compiled) as Record<string, unknown>),
    content: texteAvec(mot),
    changes: [],
    rewrittenSentences: [],
    unaddressed: [{ chargeQuote: "mes photos", reason: "Rien à corriger sans inventer." }],
  } as MockFixture;
}

/** Notes par défaut : H refuse toujours ; le lecteur aime alpha seulement. */
const NOTE_PAR_DEFAUT = (cle: string, compiled: string): number => {
  if (cle === "H-harmonie") return 5;
  if (cle === "L-lecteur") return compiled.includes("marque alpha") ? 9 : 3;
  return 9;
};

function executeur(
  cles: readonly string[],
  scenario: Scenario,
): ExecutorDeps & { gateway: ReturnType<typeof createMockGateway> } {
  const fixtures: Record<string, MockFixture> = {};
  for (const cle of cles) {
    fixtures[cle] = (request: { compiled: string }) => {
      if (scenario.quotaTire !== true && scenario.quotaSi?.(cle, request.compiled) === true) {
        scenario.quotaTire = true;
        throw new Error("Claude AI usage limit reached (simulé)");
      }
      scenario.espion?.push({ cle, compiled: request.compiled });
      return verdictPour(cle, scenario.note(cle, request.compiled));
    };
  }
  const passes = {
    "W1-chirurgien-du-fond": "W1",
    "W2-styliste": "W2",
    "W3-simplificateur-radical": "W3",
  } as const;
  const comptes = new Map<string, number>();
  for (const [cle, pass] of Object.entries(passes)) {
    fixtures[cle] = (request: { compiled: string }) => {
      const n = (comptes.get(cle) ?? 0) + 1;
      comptes.set(cle, n);
      if (
        scenario.quotaPasseTire !== true &&
        scenario.quotaPasse?.cle === cle &&
        scenario.quotaPasse.appel === n
      ) {
        scenario.quotaPasseTire = true;
        throw new Error("Claude AI usage limit reached (simulé)");
      }
      if (scenario.abstention === true) return passeAbstenue(pass, request.compiled);
      return passe(pass, request.compiled);
    };
  }
  return {
    prisma: prisma as PrismaClient,
    gateway: createMockGateway({
      journal: createPrismaJournal(prisma as PrismaClient, () => {}),
      fixtures,
      scenarios: Object.fromEntries((scenario.quota ?? []).map((c) => [c, { quotaOnce: true }])),
      loadFromDisk: false,
      sleep: () => Promise.resolve(),
    }),
    templates: TEMPLATES,
    log,
  };
}

const TEMPLATES = new Map(loadTemplates().map((t) => [t.key, t]));

const ETAPE: RunPlanStep = {
  key: "TRIBUNAL:chapitre:1",
  dependsOn: [],
  cost: 1,
  queue: "llm",
  mechanical: true,
  humanGate: false,
  chapterIndex: 1,
};

async function decor(
  client: PrismaClient,
  clarte: boolean,
  texte: string,
  moule?: string,
): Promise<string> {
  const livre = await client.book.create({
    data: {
      title: clarte ? "Livre clarté" : "Livre ancien",
      personaId: personaId ?? "",
      moldId:
        moule === undefined
          ? (moldId ?? "")
          : (await client.mold.findFirstOrThrow({ where: { key: moule } })).id,
      audience: "grand-public",
      sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
      brand: "aucune",
      targetWords: 6_000,
      forcedChapters: 3,
      locales: ["fr"],
      formats: ["ebook"],
      status: "draft",
      ...(clarte
        ? {
            launchBrief: {
              version: 1,
              sujet: "Sauvegarder ses photos",
              lecteur: "Quelqu'un qui n'a jamais sauvegardé",
              promesse: "Ne plus rien perdre",
              style: { cle: "direct" },
              histoires: [],
              faits: [],
              mode: "api",
              nomAuteur: "Plume",
              biographie: { texte: "Une biographie.", versionFiche: "v1" },
              chaine: "clarte-1",
            },
          }
        : {}),
    },
  });
  const { runId } = await launchRun(client, { bookId: livre.id, until: ["S1"] });
  // Les sorties dont les passes de réécriture ont besoin pour se compiler.
  for (const [stepKey, output] of [
    ["S1", { title: "Sauvegarder", promise: "Ne plus rien perdre.", audience: "grand-public" }],
    ["S2", { positioning: "Le guide qui tient en trois gestes." }],
    ["S5", { readingContract: "Le lecteur repart avec une sauvegarde qui tourne seule." }],
    ["R2", { forbidden: ["révolutionnaire"] }],
    ["R3", { angles: [] }],
    ["R5", { analogies: [] }],
    ["A3", { pillars: ["la règle des trois copies"], vocabulary: [], invariants: [] }],
    ["E1", { styleGuide: "Phrases courtes. Verbes concrets. Aucun jargon." }],
  ] as const) {
    await client.stepState.upsert({
      where: { runId_stepKey: { runId, stepKey } },
      update: { status: "done", output: output as never },
      create: { runId, stepKey, status: "done", output: output as never, attempt: 1 },
    });
  }
  await ecrire(client, livre.id, texte);
  return runId;
}

async function ecrire(client: PrismaClient, bookId: string, content: string): Promise<void> {
  await upsertPiece(
    { prisma: client },
    {
      bookId,
      locale: "fr",
      position: 2,
      kind: "chapitre",
      title: "Chapitre 1 — Les deux disques",
      content,
      producedBy: "E3-redacteur-chapitre",
      summary: "Deux copies, une vérification.",
    },
  );
}

async function livreDuRun(client: PrismaClient, runId: string): Promise<string> {
  return (await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).bookId;
}

async function texteEnBase(client: PrismaClient, runId: string): Promise<string> {
  const chapitre = await client.chapter.findFirstOrThrow({
    where: { bookId: await livreDuRun(client, runId), position: 2, language: "fr" },
    include: { versions: { orderBy: { number: "desc" }, take: 1 } },
  });
  return chapitre.versions[0]?.content ?? "";
}

async function jouer(
  client: PrismaClient,
  runId: string,
  cles: readonly string[],
  scenario: Scenario = { note: NOTE_PAR_DEFAUT },
): Promise<{
  deps: ReturnType<typeof executeur>;
  resultat: Awaited<ReturnType<typeof runChapterTribunal>>;
}> {
  const deps = executeur(cles, scenario);
  // Une reprise remet d'abord le run en marche (`arbitrate-verdict` fait de même).
  await client.pipelineRun.updateMany({
    where: { id: runId, status: "paused_user" },
    data: { status: "running", pausedReason: null },
  });
  const { ctx } = await buildContext(deps, runId, ETAPE);
  const resultat = await runChapterTribunal(deps, runId, ctx, 1);
  return { deps, resultat };
}

const TARGET = "chapitre:1";
const BLOQUANTS = ["L12-clarte", "H-harmonie", "X-exactitude", "V-voix"];
const PASSES = ["W1-chirurgien-du-fond", "W2-styliste", "W3-simplificateur-radical"];
const NB_PARCOURS = Number(process.env.PARCOURS ?? 200);
const GRAINE = Number(process.env.PARCOURS_GRAINE ?? 20261220);

/** Générateur à graine fixe (mulberry32). */
function aleatoire(graine: number): () => number {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hachage stable d'une chaîne vers [0, 1) : le sort d'un juge ne dépend que de (graine, juge, texte). */
function tirage(cle: string): number {
  let h = 2166136261;
  for (let i = 0; i < cle.length; i += 1) h = Math.imul(h ^ cle.charCodeAt(i), 16777619);
  return ((h >>> 0) % 100000) / 100000;
}

/** La signature d'un texte vue d'un juge : la marque des passes et les retouches de Will. */
function signature(compiled: string): string {
  const marque = /marque ([a-z]+) est posée/.exec(compiled)?.[1];
  const retouches = [...compiled.matchAll(/Retouche (\d+)\./g)].map((m) => m[1]).join(",");
  return `${marque ?? "?"}|${retouches}`;
}

interface Parcours {
  graine: number;
  /** Probabilité qu'un juge refuse un texte donné. */
  pRefus: number;
  /** Quotas à tirer : (juge, n-ième appel du juge dans la reprise courante). */
  quotas: { juge: string; appel: number }[];
  quotaPasse: { cle: string; appel: number } | undefined;
  /** Les passes s'abstiennent-elles (texte identique, `unaddressed` motivé) ? */
  abstention: boolean;
}

function scenarioDe(
  p: Parcours,
  reprise: number,
  espion: { cle: string; compiled: string }[],
): Scenario {
  const compte = new Map<string, number>();
  const tires = new Set<string>();
  return {
    espion,
    abstention: p.abstention,
    note: (cle, compiled) =>
      tirage(`${p.graine}|${cle}|${signature(compiled)}`) < p.pRefus && cle !== "L-lecteur" ? 4 : 9,
    quotaSi: (cle) => {
      const n = (compte.get(cle) ?? 0) + 1;
      compte.set(cle, n);
      const evenement = p.quotas.find((q) => q.juge === cle && q.appel === n);
      // Chaque quota n'est tiré qu'à la première reprise qui l'atteint.
      if (evenement === undefined || reprise > 3 || tires.has(cle)) return false;
      tires.add(cle);
      return true;
    },
    quotaPasse: p.quotaPasse,
  };
}

interface Rapport {
  graine: number;
  actions: string[];
}

/** Les verdicts de la chaîne tels que l'écran, le script et le tribunal les lisent. */
async function lectures(client: PrismaClient, runId: string) {
  const verdicts = await client.verdict.findMany({
    where: { runId, targetId: TARGET, judgeKey: { in: [...JUGES_CHAPITRE_CLARTE] } },
  });
  const texte = await texteEnBase(client, runId);
  const empreinte = empreinteTexte(texte);
  const tribunal = verdictsArbitrables(verdicts, empreinte, BLOQUANTS).map((v) => v.judgeKey);
  const definitions = new Map(JUGES_CHAPITRE_CLARTE.map((c) => [c, BLOQUANTS.includes(c)]));
  const script = selectionnerArbitrables(
    verdicts.map((v) => ({
      id: v.id,
      judgeKey: v.judgeKey,
      loop: v.loop,
      score: v.score,
      passed: v.passed,
      humanOverride: v.humanOverride,
      textHash: v.textHash,
      createdAt: v.createdAt,
    })),
    definitions,
    empreinte,
  ).map((v) => v.judgeKey);
  const [cible] = synthetiserQualite(
    verdicts.map((v) => ({
      id: v.id,
      judgeKey: v.judgeKey,
      language: v.language,
      targetType: v.targetType,
      targetId: v.targetId,
      loop: v.loop,
      score: v.score,
      passed: v.passed,
      humanOverride: v.humanOverride,
      charges: v.charges,
      textHash: v.textHash,
      createdAt: v.createdAt,
    })),
    [],
    [],
    new Map([[`fr:${TARGET}`, empreinte]]),
    definitions,
  );
  const ecran = (cible?.verdicts ?? []).filter((l) => l.arbitrable).map((l) => l.judgeKey);
  return { verdicts, texte, empreinte, tribunal, script, ecran };
}

async function remettreAZero(client: PrismaClient, runId: string): Promise<void> {
  await client.verdict.deleteMany({ where: { runId } });
  await client.llmCall.deleteMany({ where: { runId } });
  await client.pipelineRun.update({
    where: { id: runId },
    data: { status: "running", pausedReason: null },
  });
  await ecrire(client, await livreDuRun(client, runId), ALPHA);
}

async function parcours(client: PrismaClient, runId: string, numero: number): Promise<Rapport> {
  const graine = GRAINE + numero;
  const alea = aleatoire(graine);
  const choix = <T>(liste: readonly T[]): T => liste[Math.floor(alea() * liste.length)] as T;
  const p: Parcours = {
    graine,
    pRefus: choix([0.1, 0.3, 0.5, 0.8]),
    quotas: Array.from({ length: Math.floor(alea() * 3) }, () => ({
      juge: choix(JUGES_CHAPITRE_CLARTE),
      appel: 1 + Math.floor(alea() * 4),
    })),
    quotaPasse:
      alea() < 0.2 ? { cle: choix(PASSES), appel: 1 + Math.floor(alea() * 3) } : undefined,
    abstention: alea() < 0.3,
  };
  const rapport: Rapport = { graine, actions: [] };
  let etat = "";
  const echec = (message: string): never => {
    throw new Error(
      `parcours ${numero} (graine ${graine}) : ${message}\n${rapport.actions.join("\n")}\n${etat}`,
    );
  };
  const releverEtat = async (): Promise<void> => {
    const lu = await lectures(client, runId);
    etat =
      `texte courant ${lu.empreinte.slice(0, 6)} : ${JSON.stringify(lu.texte.slice(-90))}\n` +
      [...lu.verdicts]
        .sort((a, b) => a.loop - b.loop || a.judgeKey.localeCompare(b.judgeKey))
        .map(
          (v) =>
            `  boucle ${v.loop} ${v.judgeKey} texte ${v.textHash?.slice(0, 6)} ` +
            `${v.passed ? "passé" : "refusé"}${v.humanOverride ? " + accord" : ""}`,
        )
        .join("\n");
  };
  await remettreAZero(client, runId);
  let retouches = 0;
  let reprises = 0;

  // 3. Un APPEL payé = une entrée de l'espion. Jamais deux appels du même juge pour le même texte
  // (les lignes recopiées d'une boucle à l'autre ne sont pas des appels : on compte les appels).
  const appelsParJugeEtTexte = new Map<string, number>();
  // Vrai tant que rien n'a changé depuis un arbitrage demandé : la reprise suivante ne paie RIEN.
  let arbitrageEnCours = false;

  const verifierPaiements = (espion: readonly { cle: string; compiled: string }[]): void => {
    for (const { cle, compiled } of espion) {
      // Le texte jugé est le reste du prompt à partir du chapitre ; son empreinte est celle des
      // verdicts (mêmes normalisations : fins de ligne, espaces finaux, typographie).
      const debut = Math.max(0, compiled.indexOf("Je garde mes photos"));
      const clef = `${cle}|${empreinteTexte(compiled.slice(debut)).slice(0, 8)}|${signature(compiled)}`;
      const n = (appelsParJugeEtTexte.get(clef) ?? 0) + 1;
      appelsParJugeEtTexte.set(clef, n);
      if (n > 1) echec(`juge payé ${n} fois (appels) pour ${clef}`);
    }
  };

  /** Une reprise du tribunal ; renvoie `true` si le chapitre a convergé. */
  const reprendre = async (): Promise<boolean> => {
    reprises += 1;
    let converge = false;
    const espion: { cle: string; compiled: string }[] = [];
    const etaitEnArbitrage = arbitrageEnCours;
    try {
      const { resultat, deps } = await jouer(
        client,
        runId,
        JUGES_CHAPITRE_CLARTE,
        scenarioDe(p, reprises, espion),
      );
      converge = resultat.converged;
      arbitrageEnCours = !converge;
      verifierPaiements(espion);
      // Passes payées après un arbitrage demandé, sans rien de nouveau : attendu 0 (B1).
      if (etaitEnArbitrage) {
        const passesPayees = PASSES.reduce((n, c) => n + deps.gateway.transport.callCount(c), 0);
        if (passesPayees > 0) echec(`${passesPayees} passe(s) payée(s) après arbitrage`);
        if (espion.length > 0) echec(`${espion.length} juge(s) payé(s) après arbitrage`);
      }
      rapport.actions.push(
        `reprise ${reprises} : ${converge ? "converge" : `arbitrage ${resultat.failedJudges.join("+")}`} (boucle ${resultat.loops})`,
      );
      const lu = await lectures(client, runId);
      await releverEtat();
      if (converge) {
        // 1. aucune convergence avec un juge bloquant en refus ou jamais entendu sur le texte final
        const etats = etatsDesJuges(lu.verdicts, lu.empreinte, BLOQUANTS);
        for (const cle of BLOQUANTS) {
          if (etats[cle] !== "accepte") echec(`convergence avec ${cle} en état ${etats[cle]}`);
          if (!lu.verdicts.some((v) => v.judgeKey === cle && v.textHash === lu.empreinte)) {
            echec(`convergence sans verdict de ${cle} sur le texte final`);
          }
        }
      } else {
        // 2. aucun arrêt pour arbitrage sans bouton ; mêmes listes partout
        const nommes = [...resultat.failedJudges].sort();
        if (nommes.length === 0) echec("arbitrage demandé sans aucun juge nommé");
        const memes = (autre: string[]): boolean =>
          JSON.stringify([...autre].sort()) === JSON.stringify(nommes);
        if (!memes(lu.tribunal)) echec(`tribunal ${nommes} ≠ verdictsArbitrables ${lu.tribunal}`);
        if (!memes(lu.script)) echec(`script ${lu.script} ≠ tribunal ${nommes}`);
        if (!memes(lu.ecran)) echec(`écran ${lu.ecran} ≠ tribunal ${nommes}`);
      }
    } catch (error) {
      if (errorMessage(error).startsWith("parcours ")) throw error;
      if (!/quota/i.test(errorMessage(error))) {
        return echec(
          `erreur inattendue : ${errorMessage(error)}\ntexte en base : ${JSON.stringify(await texteEnBase(client, runId))}`,
        );
      }
      rapport.actions.push(`reprise ${reprises} : coupure (quota)`);
    }
    return converge;
  };

  const accorder = async (juges: readonly string[]): Promise<void> => {
    for (const juge of juges) {
      rapport.actions.push(`accord sur ${juge}`);
      arbitrageEnCours = false;
      await arbitrateVerdicts(client, {
        runId,
        targetId: TARGET,
        judgeKeys: [juge],
        accept: true,
      });
    }
  };

  const etapes = 2 + Math.floor(alea() * 7);
  for (let i = 0; i < etapes; i += 1) {
    const tirageAction = alea();
    if (tirageAction < 0.45) {
      await reprendre();
    } else if (tirageAction < 0.7) {
      retouches += 1;
      const base = await texteEnBase(client, runId);
      // Une retouche sur trois ne change que la forme (Windows, espaces finaux) : même empreinte.
      const forme = alea() < 0.33;
      const nouveau = forme
        ? `${base.replace(/\n/g, "\r\n").replace(/’/g, "'")}   \r\n`
        : `${base} Retouche ${retouches}.`;
      rapport.actions.push(forme ? "retouche de forme" : `retouche ${retouches}`);
      arbitrageEnCours = false;
      await ecrire(client, await livreDuRun(client, runId), nouveau);
    } else if (tirageAction < 0.95) {
      const lu = await lectures(client, runId);
      if (lu.tribunal.length > 0) await accorder([choix(lu.tribunal)]);
    } else {
      // Un accord sur un juge qui n'offre aucun bouton est refusé, jamais posé en silence.
      const lu = await lectures(client, runId);
      const sans = JUGES_CHAPITRE_CLARTE.find((c) => !lu.tribunal.includes(c));
      if (sans !== undefined) {
        let refuse = false;
        try {
          await arbitrateVerdicts(client, {
            runId,
            targetId: TARGET,
            judgeKeys: [sans],
            accept: true,
          });
        } catch {
          refuse = true;
        }
        if (!refuse) echec(`accord posé sur ${sans} qui n'offre aucun bouton`);
      }
    }
  }

  // 4. tout parcours finit : on reprend jusqu'à convergence, en acceptant ce qui a un bouton.
  for (let tour = 0; tour < 12; tour += 1) {
    if (await reprendre()) return rapport;
    const lu = await lectures(client, runId);
    if (lu.tribunal.length > 0) await accorder(lu.tribunal);
  }
  return echec("le parcours ne finit pas");
}

describe("3e passage, point 6 : parcours aléatoires à graine fixe", () => {
  it(`${NB_PARCOURS} parcours : aucune acceptation indue, aucun arbitrage sans bouton, aucun juge payé deux fois, tout finit`, async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    for (let numero = 0; numero < NB_PARCOURS; numero += 1) {
      await parcours(client, runId, numero);
    }
  }, 3_600_000);
});
