/**
 * ÉCRIRE UN LIVRE DANS UN JOB GITHUB (tâche 3.1, D-184). Appelé par `.github/workflows/livre.yml`.
 *
 *   preparer : première tâche, SANS secret. Valide `inputs` (fichier d'événement) et le passage,
 *              signale (simple avis) une demande déjà passée, n'écrit dans `GITHUB_OUTPUT` que des
 *              valeurs strictes (livre, type, commande, passage, paiement).
 *   reprendre: restaure la sauvegarde du livre (Release GitHub privée) AVANT toute lecture de la base,
 *              ajoute les provisions des ouvertures non fermées (3.2-b, D-194). Aucune clé.
 *   arreter  : « arrêter » (pause dans la base), sans clé ni jeton.
 *   paiement : lit le paiement dans le bref enregistré du livre ; échoue s'il est introuvable.
 *   ecrire   : tâche d'écriture (clés « api » ou jeton du forfait). Lit `inputs` dans le fichier
 *              d'événement, refait le contrôle du passage, dit le relais dans `GITHUB_OUTPUT`.
 *   relayer  : le relais (`gh workflow run --json`), sans aucune clé.
 *
 * Entrées : fichier d'événement (`GITHUB_EVENT_PATH`) ; jamais un `env:` ni un argument.
 * Journaux : clés d'étapes, durées et montants. Jamais un titre, une remarque ni un texte.
 */
import { execFile, spawn } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { promisify } from "node:util";
import { DepotGitHub, createPrismaClient } from "@bookforge/db";
import { createPrismaJournal, type GardeDepense } from "@bookforge/llm";
import { createLogger, getRuntime, type BookForgeConfig } from "@bookforge/shared";
import { loadTemplates } from "@bookforge/prompts";
import {
  creerGardeDepense,
  type GardeDepenseAvecEnveloppe,
} from "../apps/worker/src/garde-depense";
import { passerelleDuMode } from "../apps/worker/src/passerelle";
import { modelesDuRunDepuisBase } from "../apps/worker/src/run";
import type { ExecutorDeps } from "../apps/worker/src/execute";
import {
  COMMIT_RE,
  CODES_RAISON,
  ECHEANCE_FORCE_MS,
  RAISON_SANS_RELAIS,
  codeDeSortie,
  creerExecuteur,
  creerSauvegardeLivre,
  environnementGhSobre,
  environnementSansSecrets,
  lireReprise,
  sortiesDeReprise,
  type SauvegardeLivre,
  PAIEMENTS,
  creerGardeLivre,
  creerSondeAttente,
  echeancesDepuis,
  ecrireLivre,
  envoyerRelais,
  MESSAGE_RELAIS_IMPOSSIBLE,
  estDoublon,
  journalFiltre,
  lireEntrees,
  lireEvenement,
  lireDebutMs,
  brancherAvantForfait,
  controlerExecution,
  nomDePassage,
  passageAutorise,
  passageEnAttenteParmi,
  type LignePassage,
  sortiesSures,
  verifierPaiement,
  type Paiement,
} from "./lib/ecrire-livre";
import { creerMoteurPrisma } from "./lib/ecrire-livre/moteur-prisma";
import { controlerLancement } from "./lib/livre-github/resume";

const execFileAsync = promisify(execFile);

/**
 * `gh` ne reçoit JAMAIS les clés : son environnement est reconstruit (chemin, maison, jeton du
 * workflow). L'étape d'écriture porte les clés, ses enfants non.
 */
function environnementGh(): Record<string, string> {
  return environnementGhSobre(process.env);
}
function gh(commande: string, args: string[], options: { timeout: number }) {
  return execFileAsync(commande, args, { ...options, env: environnementGh() });
}
const WORKFLOW = "livre.yml";
const MODES: Record<Paiement, BookForgeConfig["llm"]["mode"]> = {
  api: "api-key",
  forfait: "claude-max",
  simule: "mock",
};

function env(nom: string): string {
  return process.env[nom] ?? "";
}

/**
 * Passages en attente, du même livre, hors celui-ci et hors ceux qui portent le nom de la commande
 * en cours. `run-name` = « livre <livre> · <commande> ».
 */
async function passageEnAttente(livre: string, nom: string): Promise<boolean> {
  const propre = Number(env("GITHUB_RUN_ID"));
  for (const statut of ["queued", "pending", "waiting"]) {
    const { stdout } = await gh(
      "gh",
      [
        "run",
        "list",
        "--workflow",
        WORKFLOW,
        "--status",
        statut,
        "--json",
        "databaseId,displayTitle",
        "--limit",
        "50",
      ],
      { timeout: 20_000 },
    );
    const lignes = JSON.parse(stdout) as LignePassage[];
    if (passageEnAttenteParmi(lignes, { livre, propreId: propre, nom })) return true;
  }
  return false;
}

/** `gh workflow run --json` : la commande arrive par l'entrée standard, jamais en argument. */
function lancerRelais(stdin: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const enfant = spawn(
      "gh",
      ["workflow", "run", WORKFLOW, "--ref", env("GITHUB_REF_NAME") || "main", "--json"],
      { env: environnementGh(), stdio: ["pipe", "ignore", "ignore"], timeout: 30_000 },
    );
    enfant.on("error", () => reject(new Error("relais")));
    enfant.on("close", (code) => (code === 0 ? resolve() : reject(new Error("relais"))));
    enfant.stdin.end(stdin);
  });
}

/**
 * Les entrées de l'exécution, lues dans le fichier d'événement de GitHub : jamais dans `env:` ni
 * dans un `run:` (GitHub imprime les `env:` d'une étape). Le numéro de passage vient de ce fichier,
 * jamais d'une sortie de la première tâche (une relance partielle les réutilise).
 */
function lireEv(): { commande: string; passage: string } {
  return lireEvenement(process.env, (chemin) => readFileSync(chemin, "utf8"));
}

function ecrireSorties(texte: string): void {
  const fichier = env("GITHUB_OUTPUT");
  if (fichier !== "") appendFileSync(fichier, texte);
}

/** Le paiement du bref ENREGISTRÉ du livre (après restauration) ; sans bref lisible : « api » (le plus prudent). */
async function paiementEnregistre(
  prisma: ReturnType<typeof createPrismaClient>,
  livre: string,
): Promise<"api" | "forfait"> {
  const ligne = await prisma.book.findUnique({
    where: { id: livre },
    select: { launchBrief: true },
  });
  const brief = (ligne?.launchBrief ?? null) as { mode?: string } | null;
  return brief?.mode === "forfait" ? "forfait" : "api";
}

/**
 * La sauvegarde du livre (3.2-b, D-194) : dépôt GitHub PRIVÉ (une Release par livre), archive, minuteur.
 * `gh` reçoit un environnement sobre ; `docker`, `tar` et le reste, tout sauf les clés.
 */
function monterSauvegarde(options: {
  prisma: ReturnType<typeof createPrismaClient>;
  livre: string;
  passage: number;
  paiement: () => Promise<"api" | "forfait">;
  noterSauvegarde: (depenseNano: bigint) => void;
  appelsLances?: () => number | null;
  derniere?: string | null;
  commitEnregistre?: string | null;
}): SauvegardeLivre {
  const runtime = getRuntime();
  const depot = new DepotGitHub({
    depot: env("GITHUB_REPOSITORY"),
    exec: creerExecuteur(environnementGh()),
  });
  return creerSauvegardeLivre({
    prisma: options.prisma,
    livre: options.livre,
    passage: options.passage,
    commit: env("GITHUB_SHA"),
    commitEnregistre: options.commitEnregistre ?? null,
    derniere: options.derniere ?? null,
    depot,
    options: {
      paths: runtime.paths,
      databaseUrl: env("DATABASE_URL"),
      repoRoot: process.cwd(),
      exec: creerExecuteur(environnementSansSecrets(process.env)),
    },
    paiement: options.paiement,
    noterSauvegarde: options.noterSauvegarde,
    ...(options.appelsLances === undefined ? {} : { appelsLances: options.appelsLances }),
    avertir: (m) => process.stderr.write(`Avertissement : ${m}\n`),
  });
}

/**
 * Reprise : restaure la plus récente archive valide du livre (AVANT toute lecture de la base),
 * ajoute les provisions des ouvertures non fermées. Aucune clé ici. Dit à l'étape d'écriture
 * quelle archive est restaurée et quel est le commit de départ du livre.
 */
async function reprendre(): Promise<number> {
  const e = lireEntrees(lireEv());
  if (!e.ok) {
    process.stderr.write(`Refus : ${e.raison}\n`);
    return 1;
  }
  const autorise = controlerExecution(e.passage, process.env);
  if (!autorise.ok) {
    process.stderr.write(`Refus : ${autorise.raison}\n`);
    return 1;
  }
  if (!COMMIT_RE.test(env("GITHUB_SHA"))) {
    process.stderr.write("Refus : commit courant illisible.\n");
    return 1;
  }
  const prisma = createPrismaClient();
  try {
    const sauvegarde = monterSauvegarde({
      prisma,
      livre: e.livre,
      passage: e.passage,
      paiement: () => paiementEnregistre(prisma, e.livre),
      noterSauvegarde: () => {},
    });
    // « Déjà commencé » se lit dans la base ou les archives (PR 63, point 9), pas dans le seul numéro.
    const r = await sauvegarde.reprendre({});
    if (r.nom === null) {
      process.stdout.write("Livre tout neuf : aucune sauvegarde à restaurer.\n");
      return 0;
    }
    // Le nom et le commit sont revalidés par `lireReprise` à l'étape suivante ; ici, forme stricte.
    ecrireSorties(sortiesDeReprise(r, sauvegarde.commitDuLivre(), sauvegarde.derniere));
    process.stdout.write(
      `Sauvegarde restaurée (${r.provisions} provision(s) de dépense incertaine, ${r.avertissements.length} avertissement(s)).\n`,
    );
    return 0;
  } finally {
    await prisma.$disconnect();
  }
}

async function preparer(): Promise<number> {
  const e = lireEntrees(lireEv());
  if (!e.ok) {
    process.stderr.write(`Refus : ${e.raison}\n`);
    return 1;
  }
  const autorise = passageAutorise(e.passage, env("GITHUB_ACTOR"), env("GITHUB_RUN_ATTEMPT"));
  if (!autorise.ok) {
    process.stderr.write(`Refus : ${autorise.raison}\n`);
    return 1;
  }
  // Contrôle d'un lancement SANS secret : plafond, biographie, bref. Le résumé (sans les histoires)
  // va dans le journal du passage ; une demande `lancer` valide vaut confirmation.
  const controle = controlerLancement(lireEv().commande);
  if (!controle.ok) {
    process.stderr.write(`Refus : ${controle.raison}\n`);
    return 1;
  }
  if (controle.resume !== null && env("GITHUB_STEP_SUMMARY") !== "") {
    appendFileSync(env("GITHUB_STEP_SUMMARY"), controle.resume);
  }
  // Une demande déjà passée une fois (premier passage) n'est PAS un échec : le livre ne doit jamais
  // rester figé par une demande en double. La preuve est la ligne `CommandQueue` (tâche d'écriture,
  // qui décide s'il faut continuer). Ici : un simple avis, sans jamais faire échouer la tâche.
  if (e.passage === 1) {
    try {
      const { stdout } = await gh(
        "gh",
        [
          "run",
          "list",
          "--workflow",
          WORKFLOW,
          "--json",
          "databaseId,displayTitle,conclusion,status",
          "--limit",
          "100",
        ],
        { timeout: 20_000 },
      );
      const lignes = JSON.parse(stdout) as LignePassage[];
      if (estDoublon(lignes, Number(env("GITHUB_RUN_ID")), nomDePassage(e.livre, e.idCommande))) {
        process.stdout.write("Avis : cette demande a déjà un passage ; la file tranchera.\n");
      }
    } catch {
      process.stderr.write("Avertissement : lecture des passages impossible.\n");
    }
  }
  if (!COMMIT_RE.test(env("GITHUB_SHA"))) {
    process.stderr.write("Refus : commit courant illisible.\n");
    return 1;
  }
  ecrireSorties(sortiesSures(e));
  process.stdout.write(`Passage ${e.passage} accepté (${e.type}).\n`);
  return 0;
}

async function ecrire(): Promise<number> {
  const depart = lireDebutMs(process.env);
  if (!depart.ok) {
    process.stderr.write(`Refus : ${depart.raison}\n`);
    return 1;
  }
  const debut = depart.debutMs;
  const evenement = lireEv();
  const commandeBrute = evenement.commande;
  const e = lireEntrees(evenement);
  if (!e.ok) {
    process.stderr.write(`Refus : ${e.raison}\n`);
    return 1;
  }
  // Refait ici, avec l'acteur et la tentative de CETTE exécution : une relance partielle réutilise
  // les sorties de la première tâche, qui ne prouvent plus rien.
  const autorise = controlerExecution(e.passage, process.env);
  if (!autorise.ok) {
    process.stderr.write(`Refus : ${autorise.raison}\n`);
    return 1;
  }
  const reprise = lireReprise(process.env);
  if (!reprise.ok) {
    process.stderr.write(`Refus : ${reprise.raison}\n`);
    return 1;
  }
  const demande = (PAIEMENTS as readonly string[]).includes(env("PAIEMENT"))
    ? (env("PAIEMENT") as Paiement)
    : null;
  const prisma = createPrismaClient();
  try {
    const livre = await prisma.book.findUnique({
      where: { id: e.livre },
      select: { launchBrief: true },
    });
    const brief = (livre?.launchBrief ?? null) as { mode?: string } | null;
    const enregistre: Paiement | null =
      brief?.mode === "api" || brief?.mode === "forfait" ? brief.mode : null;
    const p = verifierPaiement(demande, enregistre);
    if (!p.ok) {
      process.stderr.write(`Refus : ${p.raison}\n`);
      return 1;
    }

    const echeance = echeancesDepuis(debut);
    const sonde = creerSondeAttente({
      lister: () => passageEnAttente(e.livre, nomDePassage(e.livre, e.idCommande)),
      maintenant: Date.now,
      avertir: (m) => process.stderr.write(`Avertissement : ${m}\n`),
    });
    const runtime = getRuntime();
    const config = { ...runtime.config, llm: { ...runtime.config.llm, mode: MODES[p.paiement] } };
    // Forfait : rien ne se paie à l'appel, donc aucune réserve ni plafond ; la garde du livre
    // (échéance, demande en attente) entoure pourtant chaque appel.
    // Sauvegarde du livre : l'enveloppe de 6 $ de la garde demande une sauvegarde par ce port.
    let sauvegarde: SauvegardeLivre | null = null;
    const interne: GardeDepense &
      Partial<Pick<GardeDepenseAvecEnveloppe, "noterSauvegarde" | "appelsLances">> =
      p.paiement === "forfait"
        ? { dernierRefus: null, reserver: async () => "forfait", solder: async () => {} }
        : creerGardeDepense(prisma, {
            bookId: e.livre,
            echeance: new Date(echeance.garde),
            sauvegarde: {
              demander: async () => (await sauvegarde?.sauvegardeur.demanderPourGarde()) === true,
            },
          });
    sauvegarde = monterSauvegarde({
      prisma,
      livre: e.livre,
      passage: e.passage,
      paiement: async () => (p.paiement === "forfait" ? "forfait" : "api"),
      noterSauvegarde: (n) => interne.noterSauvegarde?.(n),
      // Forfait : pas de réserve, donc pas de compteur (inconnu = marques laissées ouvertes).
      appelsLances: () => interne.appelsLances?.() ?? null,
      derniere: reprise.derniere,
      commitEnregistre: reprise.commitLivre,
    });
    const garde = creerGardeLivre(interne, { echeance, maintenant: Date.now, sonde });
    const log = journalFiltre(createLogger({ name: "ecrire-livre", level: "info" }));
    const choisie = await passerelleDuMode(config, {
      secretsDir: runtime.paths.secrets,
      journal: createPrismaJournal(prisma, () =>
        log.warn("Journal des appels : écriture impossible."),
      ),
      garde,
      ...brancherAvantForfait(p.paiement === "forfait" ? "forfait" : "api", garde),
      modelesDuRun: modelesDuRunDepuisBase(prisma),
    });
    const executeur: ExecutorDeps = {
      prisma,
      gateway: choisie.gateway,
      templates: new Map(loadTemplates().map((t) => [t.key, t])),
      log,
      reutiliserReponses: choisie.mode === "api-key" || choisie.mode === "claude-max",
    };
    const moteur = creerMoteurPrisma(prisma, executeur, {
      onProgress: (cle, statut) => process.stdout.write(`étape ${cle} : ${statut}\n`),
    });
    const force = new Promise<void>((resolve) => {
      const attente = Math.max(0, echeance.force - Date.now());
      setTimeout(resolve, Math.min(attente, ECHEANCE_FORCE_MS)).unref();
    });
    const sortie = await ecrireLivre(
      {
        moteur,
        garde,
        sonde,
        maintenant: Date.now,
        sauvegarde,
        // Le relais n'est PAS envoyé d'ici (cette étape porte les clés) : la sortie `relais` dit
        // quel passage lancer, et l'étape « Relayer le livre » le fait sans aucune clé.
        relayer: async (passage) => {
          ecrireSorties(`relais=${passage}\n`);
        },
        force,
        log: (m) => process.stdout.write(`${m}\n`),
      },
      {
        livre: e.livre,
        commande: commandeBrute,
        echeance,
        passage: e.passage,
        paiement: p.paiement === "forfait" ? "forfait" : "api",
      },
    );
    process.stdout.write(
      `Issue : ${sortie.issue}${sortie.message === undefined ? "" : ` — ${sortie.message}`}\n`,
    );
    // « panne » et « refusee » font échouer le job : les autres issues sont des fins normales.
    return codeDeSortie(sortie.issue);
  } finally {
    await prisma.$disconnect();
  }
}

/** « Arrêter » : une pause posée dans la base, puis sauvegardée. Aucune passerelle, aucune clé. */
async function arreter(): Promise<number> {
  const evenement = lireEv();
  const e = lireEntrees(evenement);
  if (!e.ok || e.type !== "arreter") {
    process.stderr.write("Refus : demande d'arrêt illisible.\n");
    return 1;
  }
  const reprise = lireReprise(process.env);
  if (!reprise.ok) {
    process.stderr.write(`Refus : ${reprise.raison}\n`);
    return 1;
  }
  const prisma = createPrismaClient();
  try {
    const sortie = await ecrireLivre(
      {
        moteur: creerMoteurPrisma(prisma, null),
        garde: { dernierMotif: () => null },
        sonde: { signal: () => false, verifier: async () => false },
        maintenant: Date.now,
        sauvegarde: monterSauvegarde({
          prisma,
          livre: e.livre,
          passage: e.passage,
          paiement: () => paiementEnregistre(prisma, e.livre),
          noterSauvegarde: () => {},
          derniere: reprise.derniere,
          commitEnregistre: reprise.commitLivre,
        }),
        relayer: async () => {},
        force: new Promise<void>(() => {}),
        log: (m) => process.stdout.write(`${m}\n`),
      },
      {
        livre: e.livre,
        commande: evenement.commande,
        echeance: echeancesDepuis(Date.now()),
        passage: e.passage,
      },
    );
    process.stdout.write(
      `Issue : ${sortie.issue}${sortie.message === undefined ? "" : ` — ${sortie.message}`}\n`,
    );
    return codeDeSortie(sortie.issue);
  } finally {
    await prisma.$disconnect();
  }
}

/** Le paiement, lu dans le bref ENREGISTRÉ du livre ; introuvable = échec au message fixe. */
async function paiement(): Promise<number> {
  const e = lireEntrees(lireEv());
  if (!e.ok) {
    process.stderr.write(`Refus : ${e.raison}\n`);
    return 1;
  }
  const demande = (PAIEMENTS as readonly string[]).includes(env("PAIEMENT_DEMANDE"))
    ? (env("PAIEMENT_DEMANDE") as Paiement)
    : null;
  const prisma = createPrismaClient();
  try {
    const livre = await prisma.book.findUnique({
      where: { id: e.livre },
      select: { launchBrief: true },
    });
    const brief = (livre?.launchBrief ?? null) as { mode?: string } | null;
    const enregistre: Paiement | null =
      brief?.mode === "api" || brief?.mode === "forfait" ? brief.mode : null;
    const p = verifierPaiement(demande, enregistre);
    if (!p.ok || p.paiement === "simule") {
      process.stderr.write("Refus : le mode de paiement du livre est introuvable ou refusé.\n");
      return 1;
    }
    ecrireSorties(`paiement=${p.paiement}\n`);
    process.stdout.write(`Paiement : ${p.paiement}\n`);
    return 0;
  } finally {
    await prisma.$disconnect();
  }
}

/** Le relais : aucune clé ici. Un échec ne dit qu'un code et fait échouer le job (livre reprenable). */
async function relayerMode(): Promise<number> {
  const evenement = lireEv();
  const suivant = Number(env("PASSAGE_SUIVANT"));
  const e = lireEntrees(evenement);
  if (!e.ok || !/^[2-6]$/.test(env("PASSAGE_SUIVANT")) || suivant !== e.passage + 1) {
    process.stderr.write("Refus : passage suivant illisible.\n");
    return 1;
  }
  // Avant le relais aussi : acteur et tentative de l'exécution EN COURS.
  const autorise = controlerExecution(e.passage, process.env);
  if (!autorise.ok) {
    process.stderr.write(`Refus : ${autorise.raison}\n`);
    return 1;
  }
  const r = await envoyerRelais({
    commande: evenement.commande,
    passage: suivant,
    executer: lancerRelais,
  });
  if (!r.ok) {
    process.stderr.write(`${MESSAGE_RELAIS_IMPOSSIBLE} (${r.code})\n`);
    // La pause d'échéance promettait « le livre reprend seul » : elle dit maintenant la vérité.
    // Au mieux : la base de ce job n'est pas la source de vérité, la sauvegarde l'est.
    const prisma = createPrismaClient();
    try {
      await prisma.pipelineRun.updateMany({
        where: {
          bookId: e.livre,
          status: "paused_quota",
          pausedReason: { startsWith: `${CODES_RAISON.echeance} ` },
        },
        data: { pausedReason: RAISON_SANS_RELAIS },
      });
    } catch {
      process.stderr.write("Avertissement : la raison de la pause n'a pas pu être corrigée.\n");
    } finally {
      await prisma.$disconnect();
    }
    return 1;
  }
  process.stdout.write(`Relais envoyé : passage ${suivant}.\n`);
  return 0;
}

const mode = process.argv[2];
let code: number;
try {
  code =
    mode === "preparer"
      ? await preparer()
      : mode === "reprendre"
        ? await reprendre()
        : mode === "ecrire"
          ? await ecrire()
          : mode === "arreter"
            ? await arreter()
            : mode === "paiement"
              ? await paiement()
              : mode === "relayer"
                ? await relayerMode()
                : 2;
} catch (erreur) {
  // Jamais le message brut (Prisma, zod, modèle) : un code seul, ou rien.
  const c = (erreur as { code?: unknown } | null)?.code;
  process.stderr.write(
    `Erreur interne du passage${typeof c === "string" && /^[A-Za-z0-9_]{1,40}$/.test(c) ? ` (${c})` : ""}.\n`,
  );
  code = 1;
}
process.exit(code);
