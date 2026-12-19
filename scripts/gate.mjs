#!/usr/bin/env node
/**
 * `pnpm gate` — la commande des gates du Playbook (docs/16 §3, docs/17 §4).
 *
 * gate = tsc --noEmit + eslint + prettier check + vitest + Livre d'Or + build studio/worker.
 * Budget : < 10 min (docs/16 §3). Une étape dont le code n'existe pas encore est
 * affichée `IGNORÉE` avec son lot d'arrivée — jamais omise en silence.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BUDGET_MS = 10 * 60 * 1000;

const has = (...segments) => existsSync(join(REPO_ROOT, ...segments));

/**
 * Rapports JSON de vitest, pour la garde de GitHub (.github/workflows/gate.yml).
 * Sans `GATE_RAPPORTS` (usage local), rien ne change. Avec, vitest écrit aussi un rapport
 * JSON dans ce dossier, EN PLUS du reporter `dot` : la garde y vérifie que les fichiers
 * d'intégration ont réellement tourné, sans test ignoré.
 */
const rapportJson = (nom) =>
  process.env.GATE_RAPPORTS
    ? ["--reporter=json", `--outputFile.json=${join(process.env.GATE_RAPPORTS, nom)}`]
    : [];

/**
 * LES GROUPES — la seule façon honnête de tenir le budget.
 *
 * Le gate a franchi les 600 s au lot 9 (610,4 s), et docs/16 §3 les fixe en plafond. La
 * tentation évidente serait de retirer des tests ou de rogner une couverture : CLAUDE.md
 * l'interdit, et ce serait de toute façon acheter du temps avec de la preuve.
 *
 * Le temps était ailleurs. Les neuf étapes s'exécutaient l'une APRÈS l'autre alors que les
 * cinq premières — format, lint, deux typages, build worker — ne partagent rien : elles ne
 * lisent que des fichiers et n'écrivent rien. Elles forment donc un groupe qui part
 * ensemble. Le reste demeure séquentiel, et ce n'est pas de la timidité : la suite vitest
 * ouvre Postgres, Redis, Chromium et une JVM, et le dépôt a déjà payé pour savoir qu'un
 * gate rouge une fois sur deux PAR CONTENTION ne prouve rien (voir `hookTimeout` dans
 * `vitest.config.ts`). On parallélise ce qui ne se dispute rien, pas ce qui se dispute la
 * machine.
 *
 * Une étape sans `group` forme son propre groupe : l'ordre du tableau reste l'ordre
 * d'exécution, et une étape ajoutée sans y penser reste séquentielle.
 *
 * @typedef {{ key: string, label: string, command: string, args: string[],
 *   available: () => boolean, unavailableReason?: string, group?: string,
 *   env?: Record<string, string> | ((results: {step: GateStep, status: string}[]) => Record<string, string>) }} GateStep
 */

/** @type {GateStep[]} */
const STEPS = [
  {
    key: "prettier",
    group: "statique",
    label: "format (prettier --check)",
    command: "pnpm",
    args: ["exec", "prettier", "--check", "."],
    available: () => true,
  },
  {
    key: "eslint",
    group: "statique",
    label: "lint (eslint)",
    command: "pnpm",
    args: ["exec", "eslint", "."],
    available: () => true,
  },
  {
    key: "typecheck",
    group: "statique",
    label: "typage (tsc --noEmit)",
    command: "pnpm",
    // Le script, pas `tsc` en direct : il compile DEUX projets — le dépôt, et les tests
    // d'interface qui ont besoin de la bibliothèque DOM. Appeler `tsc` seul laisserait la
    // moitié des tests Playwright hors du contrôle de typage.
    args: ["run", "typecheck"],
    available: () => true,
  },
  {
    key: "typecheck-studio",
    group: "statique",
    label: "typage studio (tsc --noEmit)",
    command: "pnpm",
    args: ["--filter", "@bookforge/studio", "run", "typecheck"],
    available: () => has("apps", "studio", "tsconfig.json"),
    unavailableReason: "apps/studio arrive au lot 8",
  },
  {
    key: "build-worker",
    group: "statique",
    label: "build worker",
    command: "pnpm",
    // Remonté ici avec les autres contrôles statiques : `grouper` réunit les étapes
    // CONSÉCUTIVES d'un même groupe, et cette étape n'est qu'un `tsc --noEmit` de plus.
    args: ["--filter", "@bookforge/worker", "run", "build"],
    available: () => has("apps", "worker", "package.json"),
    unavailableReason: "apps/worker arrive au lot 3",
  },
  {
    key: "vitest",
    label: "tests unitaires + intégration (vitest)",
    command: "pnpm",
    // `--coverage` dès le lot 0 : le rapport est produit à chaque gate, ce qui rend la
    // couverture visible en continu. Les SEUILS bloquants sont armés au lot 10
    // (DECISIONS D-007), sur les cibles de docs/16 §2.
    args: ["exec", "vitest", "run", "--reporter=dot", ...rapportJson("vitest.json"), "--coverage"],
    available: () => true,
  },
  {
    key: "livre-dor",
    /**
     * SÉQUENTIEL, et c'est une correction MESURÉE, pas une précaution.
     *
     * Le Livre d'Or a d'abord été mis en parallèle avec la build du studio : les deux ne
     * partagent ni base ni racine de données, et le raisonnement paraissait solide. La
     * mesure dit l'inverse — 114 s seul, 270 s à côté de `next build`. Le Livre d'Or
     * attend beaucoup de Postgres, et `next build` sature tous les cœurs : le premier
     * passe son temps à ne pas être ordonnancé. Les deux ensemble coûtent plus cher que
     * l'un après l'autre.
     *
     * On ne parallélise donc que ce qui a été MESURÉ comme gagnant. Le groupe statique
     * l'est (154,7 s cumulés → ~96 s d'horloge) ; celui-ci ne l'était pas.
     */
    label: "Livre d'Or (e2e maître, mock)",
    command: "pnpm",
    args: [
      "exec",
      "vitest",
      "run",
      "--config",
      "vitest.livre-dor.config.ts",
      ...rapportJson("livre-dor.json"),
    ],
    available: () => has("vitest.livre-dor.config.ts"),
    unavailableReason: "le Livre d'Or arrive au lot 3",
  },
  {
    key: "build-studio",
    label: "build studio (production)",
    command: "pnpm",
    args: ["--filter", "@bookforge/studio", "run", "build"],
    available: () => has("apps", "studio", "package.json"),
    unavailableReason: "apps/studio arrive au lot 8",
  },
  {
    key: "e2e-ui",
    label: "e2e UI (Playwright — les 6 exigences UX)",
    command: "pnpm",
    args: ["exec", "playwright", "test"],
    available: () => has("playwright.config.ts"),
    unavailableReason: "les tests d'interface arrivent au lot 8",
    /**
     * La build de production n'est réutilisée QUE si l'étape qui la produit vient de
     * réussir DANS CETTE MÊME invocation.
     *
     * La version précédente attachait le drapeau à la définition de l'étape. Or les
     * étapes se filtrent : `pnpm gate e2e-ui` sautait `build-studio`, gardait le drapeau,
     * servait le `.next` présent sur le disque — vieux de trois jours au besoin — et
     * affichait GATE VERT. Le commentaire jurait le contraire ; c'est le drapeau qui avait
     * raison.
     */
    env: (results) => ({
      BOOKFORGE_E2E_SKIP_BUILD:
        results.find((r) => r.step.key === "build-studio")?.status === "ok" ? "1" : "0",
    }),
  },
];

const ESC = String.fromCharCode(27);
const color = (code, text) =>
  process.stdout.isTTY && !process.env.NO_COLOR ? `${ESC}[${code}m${text}${ESC}[0m` : text;
const green = (t) => color(32, t);
const red = (t) => color(31, t);
const gray = (t) => color(90, t);
const bold = (t) => color(1, t);

/**
 * @param {GateStep} step
 * @param {{step: GateStep, status: string}[]} results
 * @param {boolean} capture Vrai quand l'étape partage la console avec d'autres.
 */
function run(step, results, capture) {
  return new Promise((resolvePromise) => {
    const startedAt = Date.now();
    // `env` peut être une fonction : certaines étapes ne peuvent décider de leur
    // environnement qu'en sachant ce que les étapes précédentes ont RÉELLEMENT fait.
    const supplement = typeof step.env === "function" ? step.env(results) : step.env;
    const child = spawn(step.command, step.args, {
      cwd: REPO_ROOT,
      // Les étapes d'un groupe écrivent TOUTES en même temps : laisser passer leur sortie
      // en direct donnerait des lignes entrelacées, et un message d'erreur illisible vaut
      // un message d'erreur absent. On la retient, et on la restitue en bloc à la fin.
      stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
      shell: process.platform === "win32",
      env: supplement === undefined ? process.env : { ...process.env, ...supplement },
    });

    let sortie = "";
    if (capture) {
      child.stdout?.on("data", (chunk) => {
        sortie += chunk.toString();
      });
      child.stderr?.on("data", (chunk) => {
        sortie += chunk.toString();
      });
    }

    child.on("error", (error) => {
      resolvePromise({
        ok: false,
        durationMs: Date.now() - startedAt,
        detail: error.message,
        sortie,
      });
    });
    child.on("close", (code) => {
      resolvePromise({
        ok: code === 0,
        durationMs: Date.now() - startedAt,
        detail: `code ${code}`,
        sortie,
      });
    });
  });
}

/** Les étapes retenues, découpées en groupes consécutifs de même nom. */
function grouper(steps) {
  const groupes = [];
  for (const step of steps) {
    const dernier = groupes[groupes.length - 1];
    // Une étape sans `group` est seule dans le sien : rien ne se parallélise par accident.
    if (dernier !== undefined && step.group !== undefined && dernier.nom === step.group) {
      dernier.steps.push(step);
    } else {
      groupes.push({ nom: step.group, steps: [step] });
    }
  }
  return groupes;
}

const only = process.argv.slice(2).filter((a) => !a.startsWith("-"));

// Un filtre qui ne désigne aucune étape connue (faute de frappe, étape renommée) ne doit
// JAMAIS produire un « GATE VERT » : zéro étape exécutée n'est pas zéro étape en échec.
// C'est le pire faux positif possible pour un gate qualité.
const unknown = only.filter((key) => !STEPS.some((step) => step.key === key));
if (unknown.length > 0) {
  process.stderr.write(
    `\n  Étape(s) de gate inconnue(s) : ${unknown.join(", ")}\n` +
      `  Étapes disponibles : ${STEPS.map((s) => s.key).join(", ")}\n\n`,
  );
  process.exit(2);
}

const results = [];
const startedAt = Date.now();

const retenues = STEPS.filter((step) => only.length === 0 || only.includes(step.key));

for (const groupe of grouper(retenues)) {
  const disponibles = [];
  for (const step of groupe.steps) {
    if (step.available()) disponibles.push(step);
    else
      results.push({ step, status: "skip", durationMs: 0, detail: step.unavailableReason ?? "" });
  }
  if (disponibles.length === 0) continue;

  // Un groupe d'une seule étape garde sa sortie EN DIRECT : la suite vitest et la build du
  // studio durent des minutes, et regarder une console muette pendant ce temps-là est une
  // régression d'usage que le gain de quelques secondes ne paierait pas.
  const enParallele = disponibles.length > 1;
  if (enParallele) {
    process.stdout.write(
      `\n${bold(`── ${groupe.nom} : ${disponibles.length} étapes en parallèle`)}\n` +
        `${gray(`   ${disponibles.map((s) => s.key).join(", ")} — sortie restituée à la fin du groupe`)}\n`,
    );
  } else {
    process.stdout.write(`\n${bold(`── ${disponibles[0].label}`)}\n`);
  }

  const issues = await Promise.all(disponibles.map((step) => run(step, results, enParallele)));

  for (let i = 0; i < disponibles.length; i += 1) {
    const step = disponibles[i];
    const outcome = issues[i];
    // La sortie d'une étape parallèle n'est restituée que si elle a ÉCHOUÉ : un gate vert
    // n'a rien à raconter, un gate rouge doit tout dire. Restituer les cinq dans tous les
    // cas noierait le seul message qui compte.
    if (enParallele && !outcome.ok && outcome.sortie.trim().length > 0) {
      process.stdout.write(`\n${bold(`── ${step.label}`)}\n${outcome.sortie}\n`);
    }
    results.push({
      step,
      status: outcome.ok ? "ok" : "fail",
      durationMs: outcome.durationMs,
      detail: outcome.detail,
    });
  }

  // Inutile de continuer : le gate est déjà rouge. La coupure est au GROUPE et non à
  // l'étape — les étapes d'un groupe sont déjà parties ensemble, les arrêter en vol ne
  // rendrait rien et priverait du diagnostic complet.
  if (issues.some((outcome) => !outcome.ok)) break;
}

const totalMs = Date.now() - startedAt;
const failed = results.filter((r) => r.status === "fail");
const width = Math.max(0, ...results.map((r) => r.step.label.length));

// Aucune étape n'a pu tourner (toutes indisponibles) : le gate n'a rien vérifié, donc il
// ne peut pas être vert.
if (results.every((r) => r.status === "skip")) {
  process.stderr.write(
    `\n  Aucune étape de gate exécutable : le gate n'a rien vérifié, il n'est pas vert.\n\n`,
  );
  process.exit(1);
}

process.stdout.write(`\n${bold("  RÉCAPITULATIF DU GATE")}\n\n`);
for (const result of results) {
  const marker =
    result.status === "ok"
      ? green("  OK   ")
      : result.status === "fail"
        ? red("  ÉCHEC")
        : gray("  N/A  ");
  const duration =
    result.status === "skip"
      ? gray(result.detail ? `ignorée — ${result.detail}` : "ignorée")
      : gray(`${(result.durationMs / 1000).toFixed(1)} s`);
  process.stdout.write(`${marker} ${result.step.label.padEnd(width)}  ${duration}\n`);
}

const budget =
  totalMs > BUDGET_MS
    ? red(`  budget dépassé (> ${BUDGET_MS / 60000} min)`)
    : gray(`  budget respecté (< ${BUDGET_MS / 60000} min)`);
process.stdout.write(`\n  Durée totale : ${(totalMs / 1000).toFixed(1)} s${budget}\n`);

if (failed.length > 0) {
  process.stdout.write(
    `\n${red(`  GATE ROUGE — ${failed.map((f) => f.step.label).join(", ")}`)}\n\n`,
  );
  process.exit(1);
}
process.stdout.write(`\n${green("  GATE VERT")}\n\n`);
