/**
 * 3.2-b — lire et fermer les marques d'ouverture d'un passage (D-194). Tests écrits AVANT le code.
 * Une ouverture est posée AVANT le premier appel payant d'un passage ; elle est fermée par un
 * passage qui a fini proprement. À la reprise, les ouvertures non fermées valent une provision.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RunCommand } from "./backup";
import { DepotGitHub, DepotMemoire } from "./depot-sauvegardes";

const LIVRE = "clivre0001";
const S1 = "sauvegarde-clivre0001-2026-12-19T100000-p1.tar.gz";
const S2 = "sauvegarde-clivre0001-2026-12-19T110000-p2.tar.gz";
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "bookforge-ouv-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("DepotMemoire : ouvertures", () => {
  it("liste les ouvertures, ouvertes puis fermées", async () => {
    const depot = new DepotMemoire();
    await depot.marquerOuverture(LIVRE, S1, 1);
    await depot.marquerOuverture(LIVRE, S2, 2);
    expect(await depot.listerOuvertures(LIVRE)).toEqual([
      { sauvegarde: S1, passage: 1, fermee: false },
      { sauvegarde: S2, passage: 2, fermee: false },
    ]);
    await depot.fermerOuverture(LIVRE, S1, 1);
    expect((await depot.listerOuvertures(LIVRE)).map((o) => o.fermee)).toEqual([true, false]);
  });

  it("fermer une ouverture inconnue est refusé ; fermer deux fois est sans effet", async () => {
    const depot = new DepotMemoire();
    await expect(depot.fermerOuverture(LIVRE, S1, 1)).rejects.toThrow();
    await depot.marquerOuverture(LIVRE, S1, 1);
    await depot.fermerOuverture(LIVRE, S1, 1);
    await depot.fermerOuverture(LIVRE, S1, 1);
    expect(await depot.listerOuvertures(LIVRE)).toHaveLength(1);
  });

  it("un dépôt public refuse aussi la fermeture", async () => {
    const depot = new DepotMemoire({ prive: false });
    await expect(depot.fermerOuverture(LIVRE, S1, 1)).rejects.toThrow();
  });
});

describe("DepotGitHub : ouvertures (gh simulé)", () => {
  function gh(assets: { id: number; name: string }[]) {
    const exec: RunCommand = async (commande, args) => {
      const ligne = args.join(" ");
      const ok = (stdout = "") => ({ ok: true, stdout, stderr: "" });
      if (commande !== "gh") return { ok: false, stdout: "", stderr: "inattendu" };
      if (/^api repos\/o\/r$/.test(ligne)) return ok(JSON.stringify({ private: true }));
      if (ligne.includes(`releases/tags/livre-${LIVRE}`)) return ok(JSON.stringify({ id: 42 }));
      if (ligne.includes("uploads.github.com")) {
        const nom = decodeURIComponent(/name=([^ &]+)/.exec(ligne)?.[1] ?? "?");
        if (assets.some((a) => a.name === nom))
          return { ok: false, stdout: "", stderr: "HTTP 422: already_exists" };
        assets.push({ id: assets.length + 1, name: nom });
        return ok("{}");
      }
      if (ligne.includes("releases/42/assets?")) {
        return ok(
          JSON.stringify(
            assets.map((a) => ({
              ...a,
              size: 1,
              created_at: "2026-12-19T10:00:00Z",
              state: "uploaded",
            })),
          ),
        );
      }
      return { ok: false, stdout: "", stderr: `non prévu : ${ligne}` };
    };
    return new DepotGitHub({ depot: "o/r", exec });
  }

  it("relit les marques posées et fermées, sans les prendre pour des sauvegardes", async () => {
    const assets: { id: number; name: string }[] = [{ id: 1, name: S1 }];
    const depot = gh(assets);
    await depot.marquerOuverture(LIVRE, S1, 1);
    await depot.marquerOuverture(LIVRE, S1, 2);
    await depot.fermerOuverture(LIVRE, S1, 1);
    expect(await depot.listerOuvertures(LIVRE)).toEqual([
      { sauvegarde: S1, passage: 1, fermee: true },
      { sauvegarde: S1, passage: 2, fermee: false },
    ]);
    expect((await depot.lister(LIVRE)).map((s) => s.nom)).toEqual([S1]);
  });

  it("fermer une ouverture qui n'a jamais été posée est refusé", async () => {
    const depot = gh([]);
    await expect(depot.fermerOuverture(LIVRE, S1, 1)).rejects.toThrow();
  });

  it("rejouer la fermeture après un arrêt brutal est un succès", async () => {
    const depot = gh([]);
    await depot.marquerOuverture(LIVRE, S1, 1);
    await depot.fermerOuverture(LIVRE, S1, 1);
    await depot.fermerOuverture(LIVRE, S1, 1);
  });
});
