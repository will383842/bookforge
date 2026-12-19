/**
 * 3.2-a — le dépôt des sauvegardes d'un livre (Release GitHub « prerelease » par livre).
 * AUCUNE vraie Release : la version GitHub tourne sur un `gh` simulé qui enregistre ses appels.
 */

import { mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RunCommand } from "./backup";
import {
  DepotGitHub,
  DepotMemoire,
  MESSAGE_DEPOT_PUBLIC,
  TAILLE_MAX_OCTETS,
  choisirReprise,
  deposerAvecRotation,
  type DepotSauvegardes,
} from "./depot-sauvegardes";

const LIVRE = "clivre0001";
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "bookforge-depot-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function fichier(nom: string, contenu = nom): string {
  const chemin = join(dir, nom);
  writeFileSync(chemin, contenu);
  return chemin;
}

/** Ordre croissant garanti : chaque dépôt a une date plus récente. */
let horloge = 0;
const maintenant = () => new Date(Date.UTC(2026, 11, 19, 10, 0, horloge++));

/* ------------------------------------------------------------------ mémoire */

describe("DepotMemoire", () => {
  it("dépose, liste (récent d'abord), télécharge, supprime", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    await depot.deposer({ livre: LIVRE, fichier: fichier("sauvegarde-a.tar.gz", "A") });
    await depot.deposer({ livre: LIVRE, fichier: fichier("sauvegarde-b.tar.gz", "B") });
    const liste = await depot.lister(LIVRE);
    expect(liste.map((e) => e.nom)).toEqual(["sauvegarde-b.tar.gz", "sauvegarde-a.tar.gz"]);
    const dest = join(dir, "dl.tar.gz");
    await depot.telecharger(LIVRE, "sauvegarde-a.tar.gz", dest);
    expect(readFileSync(dest, "utf8")).toBe("A");
    await depot.supprimer(LIVRE, "sauvegarde-a.tar.gz");
    expect((await depot.lister(LIVRE)).map((e) => e.nom)).toEqual(["sauvegarde-b.tar.gz"]);
  });

  it("supprimer refuse toute archive finale-*, en mémoire", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    await depot.deposer({ livre: LIVRE, fichier: fichier("finale-z.tar.gz") });
    await expect(depot.supprimer(LIVRE, "finale-z.tar.gz")).rejects.toThrow(/finale/i);
    expect((await depot.lister(LIVRE)).map((e) => e.nom)).toEqual(["finale-z.tar.gz"]);
  });

  it("marque `finale` les fichiers finale-*", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    await depot.deposer({ livre: LIVRE, fichier: fichier("finale-x.tar.gz") });
    expect((await depot.lister(LIVRE))[0]?.finale).toBe(true);
  });

  it("refuse un dépôt public avec le message exact, sans rien envoyer", async () => {
    const depot = new DepotMemoire({ prive: false, now: maintenant });
    await expect(
      depot.deposer({ livre: LIVRE, fichier: fichier("sauvegarde-a.tar.gz") }),
    ).rejects.toThrow(MESSAGE_DEPOT_PUBLIC);
    expect(MESSAGE_DEPOT_PUBLIC).toBe(
      "Ce dépôt est public : la sauvegarde du livre n'est pas envoyée.",
    );
    expect(await depot.lister(LIVRE)).toEqual([]);
  });

  it("refuse un fichier de plus de 1,9 Go avec un message clair", async () => {
    const gros = fichier("sauvegarde-gros.tar.gz", "");
    truncateSync(gros, TAILLE_MAX_OCTETS + 1); // fichier creux : aucun octet écrit
    const depot = new DepotMemoire({ now: maintenant });
    await expect(depot.deposer({ livre: LIVRE, fichier: gros })).rejects.toThrow(/1,9 Go/);
    expect(await depot.lister(LIVRE)).toEqual([]);
  });

  it("refuse un nom de fichier dangereux", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    await expect(
      depot.deposer({ livre: LIVRE, fichier: fichier("évasion.tar.gz"), nom: "../x.tar.gz" }),
    ).rejects.toThrow(/nom/i);
  });

  it("une marque d'ouverture n'apparaît pas parmi les sauvegardes", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    await depot.deposer({ livre: LIVRE, fichier: fichier("sauvegarde-a.tar.gz") });
    await depot.marquerOuverture(LIVRE, "sauvegarde-a.tar.gz", 7);
    expect((await depot.lister(LIVRE)).map((e) => e.nom)).toEqual(["sauvegarde-a.tar.gz"]);
    expect(depot.ouvertures(LIVRE)).toEqual([{ sauvegarde: "sauvegarde-a.tar.gz", passage: 7 }]);
  });

  it("marquerOuverture refuse aussi un dépôt public", async () => {
    const depot = new DepotMemoire({ prive: false, now: maintenant });
    await expect(depot.marquerOuverture(LIVRE, "sauvegarde-a.tar.gz", 1)).rejects.toThrow(
      MESSAGE_DEPOT_PUBLIC,
    );
  });
});

/* ------------------------------------------------------------------- rotation */

describe("deposerAvecRotation", () => {
  async function deposer(depot: DepotSauvegardes, nom: string, contenu = nom) {
    return deposerAvecRotation({
      depot,
      livre: LIVRE,
      fichier: fichier(nom, contenu),
      dossierTemporaire: dir,
    });
  }
  const noms = async (depot: DepotSauvegardes) => (await depot.lister(LIVRE)).map((e) => e.nom);

  it("quatrième dépôt : trois restent, plus la finale", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    await deposer(depot, "finale-f.tar.gz");
    for (const n of ["a", "b", "c", "d"]) await deposer(depot, `sauvegarde-${n}.tar.gz`);
    expect(await noms(depot)).toEqual([
      "sauvegarde-d.tar.gz",
      "sauvegarde-c.tar.gz",
      "sauvegarde-b.tar.gz",
      "finale-f.tar.gz",
    ]);
  });

  it("ne supprime jamais un finale-*, même au-delà de trois fichiers", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    for (const n of ["f1", "f2", "f3", "f4"]) await deposer(depot, `finale-${n}.tar.gz`);
    expect((await noms(depot)).length).toBe(4);
  });

  it("envoi coupé : aucune ancienne sauvegarde n'est supprimée", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    for (const n of ["a", "b", "c"]) await deposer(depot, `sauvegarde-${n}.tar.gz`);
    depot.pannes.deposer = true;
    await expect(deposer(depot, "sauvegarde-d.tar.gz")).rejects.toThrow();
    expect((await noms(depot)).length).toBe(3);
  });

  it("empreinte différente après retéléchargement : rien n'est supprimé", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    for (const n of ["a", "b", "c"]) await deposer(depot, `sauvegarde-${n}.tar.gz`);
    depot.pannes.corrompreTelechargement = true;
    await expect(deposer(depot, "sauvegarde-d.tar.gz")).rejects.toThrow(/empreinte/i);
    expect((await noms(depot)).length).toBe(4); // le nouveau est là, aucun ancien n'a disparu
  });

  it("dépôt public : rien n'est envoyé ni supprimé", async () => {
    const depot = new DepotMemoire({ prive: false, now: maintenant });
    await expect(deposer(depot, "sauvegarde-a.tar.gz")).rejects.toThrow(MESSAGE_DEPOT_PUBLIC);
  });
});

/* --------------------------------------------------------------------- reprise */

describe("choisirReprise", () => {
  async function peupler(depot: DepotMemoire, noms: string[]) {
    for (const n of noms)
      await depot.deposer({
        livre: LIVRE,
        fichier: fichier(n, n.includes("abimee") ? "BAD" : "OK"),
      });
  }
  const verifier = async (chemin: string) => {
    if (readFileSync(chemin, "utf8") === "BAD") throw new Error("archive illisible");
    return chemin;
  };

  it("prend la plus récente valide", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    await peupler(depot, ["sauvegarde-a.tar.gz", "sauvegarde-b.tar.gz"]);
    const r = await choisirReprise({
      depot,
      livre: LIVRE,
      dossierTemporaire: dir,
      verifier,
      dejaCommence: true,
    });
    expect(r?.nom).toBe("sauvegarde-b.tar.gz");
    expect(r?.avertissements).toEqual([]);
  });

  it("dernière archive abîmée : utilise la précédente, avec un avertissement", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    await peupler(depot, ["sauvegarde-a.tar.gz", "sauvegarde-b-abimee.tar.gz"]);
    const r = await choisirReprise({
      depot,
      livre: LIVRE,
      dossierTemporaire: dir,
      verifier,
      dejaCommence: true,
    });
    expect(r?.nom).toBe("sauvegarde-a.tar.gz");
    expect(r?.avertissements.join(" ")).toMatch(/sauvegarde-b-abimee/);
  });

  it("aucune valide alors que le livre a commencé : arrêt, jamais de départ de zéro", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    await peupler(depot, ["sauvegarde-a-abimee.tar.gz"]);
    await expect(
      choisirReprise({ depot, livre: LIVRE, dossierTemporaire: dir, verifier, dejaCommence: true }),
    ).rejects.toThrow(/arrêt|aucune sauvegarde valide/i);
  });

  it("aucune sauvegarde du tout alors que le livre a commencé : arrêt", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    await expect(
      choisirReprise({ depot, livre: LIVRE, dossierTemporaire: dir, verifier, dejaCommence: true }),
    ).rejects.toThrow(/arrêt|aucune sauvegarde valide/i);
  });

  it("livre tout neuf sans sauvegarde : renvoie null", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    expect(
      await choisirReprise({
        depot,
        livre: LIVRE,
        dossierTemporaire: dir,
        verifier,
        dejaCommence: false,
      }),
    ).toBeNull();
  });

  it("livre neuf mais archives toutes abîmées : arrêt aussi (rien n'est écrasé en silence)", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    await peupler(depot, ["sauvegarde-a-abimee.tar.gz"]);
    await expect(
      choisirReprise({
        depot,
        livre: LIVRE,
        dossierTemporaire: dir,
        verifier,
        dejaCommence: false,
      }),
    ).rejects.toThrow();
  });
});

/* --------------------------------------------------------------------- GitHub */

describe("DepotGitHub (gh simulé)", () => {
  interface Etat {
    prive: boolean;
    release: boolean;
    assets: { id: number; name: string; size: number; created_at: string }[];
  }

  function ghSimule(etat: Etat) {
    const appels: string[][] = [];
    const exec: RunCommand = async (commande, args, opt) => {
      appels.push([commande, ...args]);
      const ligne = args.join(" ");
      const ok = (stdout = "") => ({ ok: true, stdout, stderr: "" });
      if (commande !== "gh") return { ok: false, stdout: "", stderr: "commande inattendue" };
      if (/^api repos\/o\/r$/.test(ligne)) return ok(JSON.stringify({ private: etat.prive }));
      if (ligne.includes(`releases/tags/livre-${LIVRE}`)) {
        return etat.release
          ? ok(JSON.stringify({ id: 42, prerelease: true }))
          : { ok: false, stdout: "", stderr: "HTTP 404: Not Found" };
      }
      if (ligne.includes("-X POST repos/o/r/releases") && !ligne.includes("uploads")) {
        etat.release = true;
        return ok(JSON.stringify({ id: 42 }));
      }
      if (ligne.includes("uploads.github.com")) {
        const nom = /name=([^ &]+)/.exec(ligne)?.[1] ?? "?";
        etat.assets.push({
          id: etat.assets.length + 1,
          name: nom,
          size: 1,
          created_at: "2026-12-19T10:00:00Z",
        });
        return ok(JSON.stringify({ id: etat.assets.length }));
      }
      if (ligne.includes("repos/o/r/releases/42/assets")) return ok(JSON.stringify(etat.assets));
      if (ligne.includes("-X DELETE")) return ok();
      if (opt.stdoutFile) {
        writeFileSync(opt.stdoutFile, "contenu");
        return ok();
      }
      return ok("{}");
    };
    return { exec, appels };
  }

  const creer = (etat: Etat) => {
    const { exec, appels } = ghSimule(etat);
    return { depot: new DepotGitHub({ depot: "o/r", exec }), appels };
  };
  const aEcrit = (appels: string[][]) =>
    appels.some((a) => a.some((x) => /POST|DELETE|uploads/.test(x)));

  it("dépôt public : refus AVANT toute écriture", async () => {
    const { depot, appels } = creer({ prive: false, release: false, assets: [] });
    await expect(
      depot.deposer({ livre: LIVRE, fichier: fichier("sauvegarde-a.tar.gz") }),
    ).rejects.toThrow(MESSAGE_DEPOT_PUBLIC);
    expect(aEcrit(appels)).toBe(false);
  });

  it("visibilité illisible : refus aussi (on n'envoie jamais dans le doute)", async () => {
    const depot = new DepotGitHub({
      depot: "o/r",
      exec: async () => ({ ok: false, stdout: "", stderr: "réseau" }),
    });
    await expect(
      depot.deposer({ livre: LIVRE, fichier: fichier("sauvegarde-a.tar.gz") }),
    ).rejects.toThrow();
  });

  it("crée la Release « prerelease » `livre-<id>` si elle manque, puis envoie", async () => {
    const etat: Etat = { prive: true, release: false, assets: [] };
    const { depot, appels } = creer(etat);
    await depot.deposer({ livre: LIVRE, fichier: fichier("sauvegarde-a.tar.gz") });
    const creation = appels.find((a) => a.join(" ").includes("-X POST repos/o/r/releases"));
    expect(creation?.join(" ")).toContain(`tag_name=livre-${LIVRE}`);
    expect(creation?.join(" ")).toMatch(/prerelease=true/);
    expect(etat.assets.map((a) => a.name)).toEqual(["sauvegarde-a.tar.gz"]);
  });

  it("n'écrit aucune Release si elle existe déjà", async () => {
    const etat: Etat = { prive: true, release: true, assets: [] };
    const { depot, appels } = creer(etat);
    await depot.deposer({ livre: LIVRE, fichier: fichier("sauvegarde-a.tar.gz") });
    expect(appels.some((a) => a.join(" ").includes("-X POST repos/o/r/releases "))).toBe(false);
  });

  it("liste sans les marques d'ouverture, télécharge et supprime par identifiant", async () => {
    const etat: Etat = {
      prive: true,
      release: true,
      assets: [
        { id: 1, name: "sauvegarde-a.tar.gz", size: 5, created_at: "2026-12-19T10:00:00Z" },
        {
          id: 2,
          name: "ouverture-3-sauvegarde-a.json",
          size: 1,
          created_at: "2026-12-19T10:01:00Z",
        },
        { id: 3, name: "finale-z.tar.gz", size: 5, created_at: "2026-12-19T10:02:00Z" },
      ],
    };
    const { depot, appels } = creer(etat);
    const liste = await depot.lister(LIVRE);
    expect(liste.map((e) => e.nom)).toEqual(["finale-z.tar.gz", "sauvegarde-a.tar.gz"]);
    expect(liste[0]?.finale).toBe(true);
    await depot.telecharger(LIVRE, "sauvegarde-a.tar.gz", join(dir, "dl"));
    await depot.supprimer(LIVRE, "sauvegarde-a.tar.gz");
    expect(appels.some((a) => a.join(" ").includes("-X DELETE repos/o/r/releases/assets/1"))).toBe(
      true,
    );
  });

  it("supprimer refuse toute archive finale-* sur GitHub, sans aucun appel d'écriture", async () => {
    const etat: Etat = {
      prive: true,
      release: true,
      assets: [{ id: 3, name: "finale-z.tar.gz", size: 5, created_at: "2026-12-19T10:02:00Z" }],
    };
    const { depot, appels } = creer(etat);
    await expect(depot.supprimer(LIVRE, "finale-z.tar.gz")).rejects.toThrow(/finale/i);
    expect(aEcrit(appels)).toBe(false);
  });

  it("marquerOuverture envoie une petite pièce `ouverture-…` et refuse un dépôt public", async () => {
    const etat: Etat = { prive: true, release: true, assets: [] };
    const { depot } = creer(etat);
    await depot.marquerOuverture(LIVRE, "sauvegarde-a.tar.gz", 5);
    expect(etat.assets[0]?.name).toMatch(/^ouverture-5-/);
    const { depot: pub, appels } = creer({ prive: false, release: true, assets: [] });
    await expect(pub.marquerOuverture(LIVRE, "sauvegarde-a.tar.gz", 5)).rejects.toThrow(
      MESSAGE_DEPOT_PUBLIC,
    );
    expect(aEcrit(appels)).toBe(false);
  });

  it("refuse un nom de dépôt mal formé", () => {
    expect(
      () =>
        new DepotGitHub({
          depot: "pas un depot",
          exec: async () => ({ ok: true, stdout: "", stderr: "" }),
        }),
    ).toThrow();
  });
});
