/**
 * `bookforge up` — LA PORTE D'ENTRÉE, et ce qu'elle affirmait sans l'avoir vérifié.
 *
 * Trois défauts se recouvraient ici, et leur combinaison rendait le produit inutilisable
 * pour quelqu'un qui suit le mode d'emploi :
 *
 * 1. Le worker était lancé par `pnpm --filter @bookforge/worker run start` — un script qui
 *    n'existait pas dans son `package.json`. La commande échouait immédiatement.
 * 2. Le studio était lancé par `next start`, qui EXIGE un `next build` préalable que `up`
 *    n'a jamais fait. Sur une machine neuve, il n'y a rien à servir.
 * 3. `startDetached` n'écoutait ni `error` ni `exit` : quoi qu'il arrive au processus, la
 *    ligne s'affichait `[OK] démarré`. C'est ce troisième point qui rendait les deux
 *    premiers invisibles — y compris sur les machines de développement, où le gate avait
 *    déjà construit `.next` et où l'on démarre le worker à la main.
 *
 * Un démarrage qui annonce « OK » sans rien avoir démarré est le vert menteur dans sa forme
 * la plus coûteuse : l'utilisateur attend devant une page qui ne répondra jamais.
 */

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createPaths } from "@bookforge/shared";
import { runUp, type UpDeps } from "./up";
import { repoRoot } from "../lib/repo";

/** `runUp` crée VRAIMENT ses dossiers : une racine jetable, jamais `/donnees` (interdit sous Linux). */
const RACINE = mkdtempSync(join(tmpdir(), "bookforge-up-"));
afterAll(() => rmSync(RACINE, { recursive: true, force: true }));

interface Trace {
  lancements: { label: string; command: string; args: readonly string[] }[];
  commandes: string[];
}

function deps(
  overrides: {
    existe?: (path: string) => boolean;
    demarrage?: (label: string) => { ok: boolean; detail?: string };
  } = {},
): { deps: UpDeps; trace: Trace } {
  const trace: Trace = { lancements: [], commandes: [] };
  const upDeps: UpDeps = {
    repoRoot: "/depot",
    paths: createPaths(RACINE),
    fileExists: overrides.existe ?? (() => true),
    exec: async (command, args) => {
      trace.commandes.push(`${command} ${args.join(" ")}`);
      // `docker compose ps` doit répondre quelque chose de plausible, sans quoi le
      // démarrage s'arrête avant d'arriver aux deux étapes qui nous intéressent.
      return {
        ok: true,
        stdout: "bookforge-postgres  running",
        stderr: "",
        code: 0,
        notFound: false,
        timedOut: false,
      };
    },
    startDetached: async (label, command, args) => {
      trace.lancements.push({ label, command, args });
      return overrides.demarrage?.(label) ?? { ok: true };
    },
    openBrowser: async () => {},
  };
  return { deps: upDeps, trace };
}

describe("bookforge up — le worker et le studio démarrent VRAIMENT", () => {
  it("le script `start` que `up` appelle existe dans apps/worker", () => {
    // Le défaut ne se voyait dans aucun test : `up` appelait un script absent, et le
    // lancement détaché avalait l'échec. Ce test lit les deux côtés du contrat.
    const manifeste = JSON.parse(
      readFileSync(join(repoRoot(), "apps", "worker", "package.json"), "utf8"),
    ) as { scripts?: Record<string, string> };
    expect(Object.keys(manifeste.scripts ?? {})).toContain("start");
  });

  it("un lancement qui meurt aussitôt est rapporté en ÉCHEC, pas en OK", async () => {
    const { deps: d } = deps({
      demarrage: (label) =>
        label === "worker" ? { ok: false, detail: 'Command "start" not found' } : { ok: true },
    });

    const rapport = await runUp(d);
    const worker = rapport.steps.find((step) => step.key === "worker");
    expect(worker?.status).toBe("failed");
    expect(worker?.detail).toContain("start");
    // Et le démarrage entier n'est pas déclaré réussi : sans worker, rien ne se fabrique.
    expect(rapport.ok).toBe(false);
  });

  it("le studio est CONSTRUIT quand il ne l'a jamais été", async () => {
    // `next start` sur une machine neuve sert une erreur, pas le Studio. La construction
    // est longue — elle a donc sa propre ligne, plutôt que d'allonger « studio » en silence.
    const { deps: d, trace } = deps({
      existe: (path) => !path.includes("BUILD_ID"),
    });

    const rapport = await runUp(d);
    expect(trace.commandes.some((c) => c.includes("@bookforge/studio run build"))).toBe(true);
    expect(rapport.steps.find((step) => step.key === "studio-build")?.status).toBe("ok");
  });

  it("un studio déjà construit n'est pas reconstruit à chaque démarrage", async () => {
    // La construction dure une centaine de secondes : la refaire à chaque `up` ferait
    // renoncer à `up`.
    const { deps: d, trace } = deps();
    const etat = { commit: "a".repeat(40), empreinte: "0".repeat(64) };
    d.etatCompilation = {
      actuel: async () => etat,
      lire: async () => etat,
      ecrire: async () => {},
    };
    const rapport = await runUp(d);
    expect(trace.commandes.some((c) => c.includes("@bookforge/studio run build"))).toBe(false);
    expect(rapport.steps.find((step) => step.key === "studio-build")?.status).toBe("skipped");
  });
});

describe("realUpDeps.startDetached — la sortie du service atterrit dans un journal", () => {
  /**
   * QUATRIÈME DÉFAUT de cette famille, trouvé par l'audit du 2026-08-09 : `stdio: "ignore"`.
   * Le worker est mort en pleine exécution (un octet non-JSON sur le canal Redis), et sa
   * mort n'avait laissé AUCUNE trace — `~/BookForge/logs/` était vide à côté d'un port
   * fermé. La leçon de B-001 (« le stdio: ignore de testing.ts interdisait de voir la
   * panne ») était revenue sous une autre forme.
   *
   * Ces tests utilisent le VRAI `startDetached` sur un processus jetable : c'est le geste
   * réel — spawn détaché, descripteur transmis — qui doit écrire le journal, pas un mock
   * qui promettrait qu'il le fait.
   */
  it("écrit la sortie du processus dans logs/<label>.log", async () => {
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const racine = mkdtempSync(join(tmpdir(), "bookforge-up-logs-"));
    const { realUpDeps } = await import("./up");
    const reels = realUpDeps(repoRoot(), createPaths(racine));

    // `node -p 1` écrit « 1 » et sort aussitôt : le verdict sera « terminé aussitôt »
    // (c'est le comportement correct pour un non-service), mais la trace doit être là.
    await reels.startDetached("audit-jetable", process.execPath, ["-p", "1"]);
    // Le processus détaché écrit après que `startDetached` a rendu la main : on attend le
    // contenu, pas seulement le fichier.
    const fichier = join(racine, "logs", "audit-jetable.log");
    const contenu = await attendreContenu(fichier);
    expect(contenu).toContain("1");
  });

  it("APPEND d'un lancement à l'autre : relancer n'efface pas la trace de la panne", async () => {
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const racine = mkdtempSync(join(tmpdir(), "bookforge-up-append-"));
    const { realUpDeps } = await import("./up");
    const reels = realUpDeps(repoRoot(), createPaths(racine));

    await reels.startDetached("audit-jetable", process.execPath, ["-e", "console.log(111)"]);
    await reels.startDetached("audit-jetable", process.execPath, ["-e", "console.log(222)"]);

    const fichier = join(racine, "logs", "audit-jetable.log");
    const contenu = await attendreContenu(fichier, (c) => c.includes("111") && c.includes("222"));
    // On relance `up` précisément pour comprendre la panne précédente : elle doit y être encore.
    expect(contenu).toContain("111");
    expect(contenu).toContain("222");
  });
});

/** Relit le fichier jusqu'à ce qu'il ait du contenu (ou 5 s) — un détaché écrit quand il veut. */
async function attendreContenu(
  fichier: string,
  pret: (contenu: string) => boolean = (c) => c.trim().length > 0,
): Promise<string> {
  const { existsSync } = await import("node:fs");
  for (let essai = 0; essai < 50; essai += 1) {
    if (existsSync(fichier)) {
      const contenu = readFileSync(fichier, "utf8");
      if (pret(contenu)) return contenu;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return existsSync(fichier) ? readFileSync(fichier, "utf8") : "";
}

describe("resoudreSansShell — le lancement sans cmd.exe", () => {
  const wrapper = (reponses: Record<string, string | undefined>) => (nom: string) => reponses[nom];

  it("résout un wrapper npm vers node + son entrée JS, sans shell", async () => {
    const { resoudreSansShell } = await import("./up");
    const r = resoudreSansShell(
      "pnpm",
      ["run", "start"],
      "win32",
      wrapper({ pnpm: "C:\npm\node_modules\pnpm\bin\pnpm.cjs" }),
    );
    expect(r.shell).toBe(false);
    expect(r.executable).toBe(process.execPath);
    expect(r.argv).toEqual(["C:\npm\node_modules\pnpm\bin\pnpm.cjs", "run", "start"]);
  });

  it("lance un exécutable à chemin (même avec espaces) sans shell — spawn n'a plus à le protéger", async () => {
    const { resoudreSansShell } = await import("./up");
    const r = resoudreSansShell(
      "C:\Program Files\nodejs\node.exe",
      ["-p", "1"],
      "win32",
      wrapper({}),
    );
    expect(r).toEqual({
      executable: "C:\Program Files\nodejs\node.exe",
      argv: ["-p", "1"],
      shell: false,
    });
  });

  it("garde le shell en DERNIER recours pour un nom nu non résolu", async () => {
    // Un service qui tourne sans journal vaut mieux qu'un service qui ne démarre pas :
    // si le wrapper est introuvable, on démarre comme avant, on ne refuse pas.
    const { resoudreSansShell } = await import("./up");
    expect(resoudreSansShell("pnpm", [], "win32", wrapper({})).shell).toBe(true);
  });

  it("ne touche à rien hors Windows", async () => {
    const { resoudreSansShell } = await import("./up");
    expect(resoudreSansShell("pnpm", ["x"], "linux", wrapper({ pnpm: "/npm/pnpm.cjs" }))).toEqual({
      executable: "pnpm",
      argv: ["x"],
      shell: false,
    });
  });

  it("SUR CETTE MACHINE, `pnpm` se résout réellement — le worker sera journalisé", async () => {
    // Test d'environnement volontaire : si la résolution échoue ici, le produit retombe
    // sur le shell et les journaux redeviennent muets. Autant le savoir par un test rouge
    // que par la prochaine mort silencieuse.
    const { resoudreSansShell } = await import("./up");
    const r = resoudreSansShell("pnpm", ["--version"]);
    if (process.platform === "win32") {
      expect(r.shell).toBe(false);
      expect(r.argv[0]).toMatch(/pnpm\.cjs$/);
    }
  });
});

describe("bookforge up — la console compilée suit le code (D-185)", () => {
  const ETAT = { commit: "a".repeat(40), empreinte: "0".repeat(64) };

  function avecEtat(opts: {
    enregistre: typeof ETAT | null;
    actuel: typeof ETAT | null;
    enCours?: boolean;
    buildOk?: boolean;
  }) {
    const { deps: d, trace } = deps();
    const ecrits: (typeof ETAT | null)[] = [];
    d.portEcoute = async () => opts.enCours === true;
    d.exec = async (command, args) => {
      trace.commandes.push(`${command} ${args.join(" ")}`);
      const build = args.join(" ").includes("@bookforge/studio run build");
      const ok = build ? opts.buildOk !== false : true;
      return {
        ok,
        stdout: "bookforge-postgres  running",
        stderr: ok ? "" : "erreur de compilation",
        code: ok ? 0 : 1,
        notFound: false,
        timedOut: false,
      };
    };
    d.etatCompilation = {
      actuel: async () => opts.actuel,
      lire: async () => opts.enregistre,
      ecrire: async (e) => {
        ecrits.push(e);
      },
    };
    return { d, trace, ecrits };
  }

  const compile = (t: Trace) => t.commandes.some((c) => c.includes("@bookforge/studio run build"));

  it("code inchangé : pas de recompilation", async () => {
    const { d, trace } = avecEtat({ enregistre: ETAT, actuel: ETAT });
    await runUp(d);
    expect(compile(trace)).toBe(false);
  });

  it("code mis à jour : recompile, enregistre le nouvel état APRÈS la compilation", async () => {
    const neuf = { ...ETAT, commit: "b".repeat(40) };
    const { d, trace, ecrits } = avecEtat({ enregistre: ETAT, actuel: neuf });
    const rapport = await runUp(d);
    expect(compile(trace)).toBe(true);
    expect(ecrits.at(-1)).toEqual(neuf);
    expect(rapport.steps.find((s) => s.key === "studio-build")?.status).toBe("ok");
  });

  it("état manquant : recompile", async () => {
    const { d, trace } = avecEtat({ enregistre: null, actuel: ETAT });
    await runUp(d);
    expect(compile(trace)).toBe(true);
  });

  it("git absent : recompile, et n'enregistre aucun état faux", async () => {
    const { d, trace, ecrits } = avecEtat({ enregistre: ETAT, actuel: null });
    await runUp(d);
    expect(compile(trace)).toBe(true);
    expect(ecrits.filter((e) => e !== null)).toEqual([]);
  });

  it("console déjà en marche et code changé : ne recompile pas, demande d'arrêter, ne lance rien", async () => {
    const neuf = { ...ETAT, commit: "b".repeat(40) };
    const { d, trace } = avecEtat({ enregistre: ETAT, actuel: neuf, enCours: true });
    const rapport = await runUp(d);
    expect(compile(trace)).toBe(false);
    const etape = rapport.steps.find((s) => s.key === "studio-build");
    expect(etape?.status).toBe("failed");
    expect(etape?.detail).toContain("arrêt");
    expect(rapport.ok).toBe(false);
  });

  it("compilation en échec : erreur claire, état effacé, l'ancienne console n'est PAS servie", async () => {
    const neuf = { ...ETAT, commit: "b".repeat(40) };
    const { d, ecrits } = avecEtat({ enregistre: ETAT, actuel: neuf, buildOk: false });
    const lances: string[] = [];
    d.startDetached = async (label) => {
      lances.push(label);
      return { ok: true };
    };
    const navigateur: string[] = [];
    d.openBrowser = async (url) => {
      navigateur.push(url);
    };
    const rapport = await runUp(d);
    const etape = rapport.steps.find((s) => s.key === "studio-build");
    expect(etape?.status).toBe("failed");
    expect(etape?.detail).toContain("erreur de compilation");
    expect(lances).not.toContain("studio");
    expect(navigateur).toEqual([]);
    expect(ecrits).toEqual([null]);
    expect(rapport.ok).toBe(false);
  });
});
