/**
 * ÉCRIRE UN LIVRE DANS UN JOB GITHUB (tâche 3.1, D-184). Appelé par `.github/workflows/livre.yml`.
 *
 *   preparer : première tâche, SANS secret. Valide `inputs` (fichier d'événement), refuse un passage
 *              initial dont la demande a déjà un passage, n'écrit dans `GITHUB_OUTPUT` que des
 *              valeurs strictes (livre, type, commande, passage, paiement).
 *   ecrire   : tâche d'écriture (clés « api » ou jeton du forfait). Lit `inputs` dans le fichier d'événement.
 *
 * Entrées : fichier d'événement (`GITHUB_EVENT_PATH`) ; jamais un `env:` ni un argument.
 * Journaux : clés d'étapes, durées et montants. Jamais un titre, une remarque ni un texte.
 */
import { execFile } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { promisify } from "node:util";
import { createPrismaClient } from "@bookforge/db";
import { createPrismaJournal } from "@bookforge/llm";
import { createLogger, getRuntime, type BookForgeConfig } from "@bookforge/shared";
import { loadTemplates } from "@bookforge/prompts";
import { creerGardeDepense } from "../apps/worker/src/garde-depense";
import { passerelleDuMode } from "../apps/worker/src/passerelle";
import { modelesDuRunDepuisBase } from "../apps/worker/src/run";
import type { ExecutorDeps } from "../apps/worker/src/execute";
import {
  COMMIT_RE,
  ECHEANCE_FORCE_MS,
  PAIEMENTS,
  creerGardeLivre,
  creerSondeAttente,
  echeancesDepuis,
  ecrireLivre,
  estDoublon,
  lireEntrees,
  nomDePassage,
  passageAutorise,
  passageEnAttenteParmi,
  type LignePassage,
  sortiesSures,
  verifierPaiement,
  type Issue,
  type Paiement,
} from "./lib/ecrire-livre";
import { creerMoteurPrisma } from "./lib/ecrire-livre/moteur-prisma";

const execFileAsync = promisify(execFile);

/**
 * `gh` ne reçoit JAMAIS les clés : son environnement est reconstruit (chemin, maison, jeton du
 * workflow). L'étape d'écriture porte les clés, ses enfants non.
 */
function gh(commande: string, args: string[], options: { timeout: number }) {
  const sobre: Record<string, string> = {};
  for (const nom of ["PATH", "HOME", "GH_TOKEN", "GITHUB_REPOSITORY", "GH_REPO"]) {
    const v = process.env[nom];
    if (v !== undefined) sobre[nom] = v;
  }
  if (sobre["GH_REPO"] === undefined && sobre["GITHUB_REPOSITORY"] !== undefined) {
    sobre["GH_REPO"] = sobre["GITHUB_REPOSITORY"];
  }
  return execFileAsync(commande, args, { ...options, env: sobre });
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

async function relayer(commande: string, passage: number): Promise<void> {
  await gh(
    "gh",
    [
      "workflow",
      "run",
      WORKFLOW,
      "--ref",
      env("GITHUB_REF_NAME") || "main",
      "-f",
      `commande=${commande}`,
      "-f",
      `passage=${passage}`,
    ],
    { timeout: 30_000 },
  );
}

/**
 * Les entrées de l'exécution, lues dans le fichier d'événement de GitHub : jamais dans `env:` ni
 * dans un `run:` (GitHub imprime les `env:` d'une étape). `passage` : la sortie validée de la
 * première tâche si elle existe, sinon l'entrée brute (validée ensuite par `lireEntrees`).
 */
function lireEvenement(): { commande: string; passage: string } {
  try {
    const brut = JSON.parse(readFileSync(env("GITHUB_EVENT_PATH"), "utf8")) as {
      inputs?: { commande?: unknown; passage?: unknown };
    };
    const c = brut.inputs?.commande;
    const p = brut.inputs?.passage;
    return {
      commande: typeof c === "string" ? c : "",
      passage: env("PASSAGE") !== "" ? env("PASSAGE") : typeof p === "string" ? p : "",
    };
  } catch {
    return { commande: "", passage: "" };
  }
}

function ecrireSorties(texte: string): void {
  const fichier = env("GITHUB_OUTPUT");
  if (fichier !== "") appendFileSync(fichier, texte);
}

async function preparer(): Promise<number> {
  const e = lireEntrees(lireEvenement());
  if (!e.ok) {
    process.stderr.write(`Refus : ${e.raison}\n`);
    return 1;
  }
  const autorise = passageAutorise(e.passage, env("GITHUB_ACTOR"), env("GITHUB_RUN_ATTEMPT"));
  if (!autorise.ok) {
    process.stderr.write(`Refus : ${autorise.raison}\n`);
    return 1;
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
  const debut = Number(env("DEBUT_MS")) || Date.now();
  const evenement = lireEvenement();
  const commandeBrute = evenement.commande;
  const e = lireEntrees(evenement);
  if (!e.ok) {
    process.stderr.write(`Refus : ${e.raison}\n`);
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
    const interne = creerGardeDepense(prisma, {
      bookId: e.livre,
      echeance: new Date(echeance.garde),
    });
    const garde = creerGardeLivre(interne, { echeance, maintenant: Date.now, sonde });
    const log = createLogger({ name: "ecrire-livre", level: "info" });
    const choisie = await passerelleDuMode(config, {
      secretsDir: runtime.paths.secrets,
      journal: createPrismaJournal(prisma, (m) => log.warn(m)),
      garde,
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
        relayer: (passage) => relayer(commandeBrute, passage),
        force,
        log: (m) => process.stdout.write(`${m}\n`),
      },
      { livre: e.livre, commande: commandeBrute, echeance, passage: e.passage },
    );
    process.stdout.write(
      `Issue : ${sortie.issue}${sortie.message === undefined ? "" : ` — ${sortie.message}`}\n`,
    );
    // « panne » seule fait échouer le job : les autres issues sont des fins normales.
    return (["panne"] as Issue[]).includes(sortie.issue) ? 1 : 0;
  } finally {
    await prisma.$disconnect();
  }
}

const mode = process.argv[2];
const code = mode === "preparer" ? await preparer() : mode === "ecrire" ? await ecrire() : 2;
process.exit(code);
