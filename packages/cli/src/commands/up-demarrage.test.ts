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

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createPaths } from "@bookforge/shared";
import { runUp, type UpDeps } from "./up";
import { repoRoot } from "../lib/repo";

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
    paths: createPaths("/donnees"),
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
    const rapport = await runUp(d);
    expect(trace.commandes.some((c) => c.includes("@bookforge/studio run build"))).toBe(false);
    expect(rapport.steps.find((step) => step.key === "studio-build")?.status).toBe("skipped");
  });
});
