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

  it("refuse un doublon de nom, comme GitHub", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    await depot.deposer({ livre: LIVRE, fichier: fichier("sauvegarde-a.tar.gz") });
    await expect(
      depot.deposer({ livre: LIVRE, fichier: fichier("sauvegarde-a.tar.gz") }),
    ).rejects.toThrow(/existe déjà|déjà/i);
    await depot.marquerOuverture(LIVRE, "sauvegarde-a.tar.gz", 2);
    await expect(depot.marquerOuverture(LIVRE, "sauvegarde-a.tar.gz", 2)).rejects.toThrow(/déjà/i);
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
    // La pièce fausse est retirée ; aucun ancien n'a disparu.
    expect((await noms(depot)).length).toBe(3);
  });

  it("empreinte fausse après retéléchargement : la pièce déposée est supprimée, les anciennes restent", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    await depot.deposer({ livre: LIVRE, fichier: fichier("sauvegarde-a.tar.gz") });
    depot.pannes.corrompreTelechargement = true;
    await expect(
      deposerAvecRotation({ depot, livre: LIVRE, fichier: fichier("sauvegarde-b.tar.gz") }),
    ).rejects.toThrow(/empreinte/i);
    expect((await depot.lister(LIVRE)).map((e) => e.nom)).toEqual(["sauvegarde-a.tar.gz"]);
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

  it("panne réseau au téléchargement : réessaie, puis ARRÊTE sans reculer sur la précédente", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    await peupler(depot, ["sauvegarde-a.tar.gz", "sauvegarde-b.tar.gz"]);
    const demandes: string[] = [];
    const reseauHs: DepotSauvegardes = {
      deposer: (p) => depot.deposer(p),
      lister: (l) => depot.lister(l),
      supprimer: (l, n) => depot.supprimer(l, n),
      marquerOuverture: (l, s, p) => depot.marquerOuverture(l, s, p),
      listerOuvertures: (l) => depot.listerOuvertures(l),
      fermerOuverture: (l, s, p) => depot.fermerOuverture(l, s, p),
      telecharger: async (_l, nom) => {
        demandes.push(nom);
        throw new Error("ECONNRESET");
      },
    };
    await expect(
      choisirReprise({
        depot: reseauHs,
        livre: LIVRE,
        dossierTemporaire: dir,
        verifier,
        dejaCommence: true,
        pause: async () => {},
      }),
    ).rejects.toThrow(/réseau|téléchargement|ECONNRESET/i);
    expect(new Set(demandes)).toEqual(new Set(["sauvegarde-b.tar.gz"])); // jamais la précédente
    expect(demandes.length).toBeGreaterThan(1); // réessayé
  });

  it("panne réseau passagère : le deuxième essai réussit, la plus récente est gardée", async () => {
    const depot = new DepotMemoire({ now: maintenant });
    await peupler(depot, ["sauvegarde-a.tar.gz", "sauvegarde-b.tar.gz"]);
    let essais = 0;
    const capricieux: DepotSauvegardes = {
      deposer: (p) => depot.deposer(p),
      lister: (l) => depot.lister(l),
      supprimer: (l, n) => depot.supprimer(l, n),
      marquerOuverture: (l, s, p) => depot.marquerOuverture(l, s, p),
      listerOuvertures: (l) => depot.listerOuvertures(l),
      fermerOuverture: (l, s, p) => depot.fermerOuverture(l, s, p),
      telecharger: async (l, n, d) => {
        essais += 1;
        if (essais === 1) throw new Error("ETIMEDOUT");
        return depot.telecharger(l, n, d);
      },
    };
    const r = await choisirReprise({
      depot: capricieux,
      livre: LIVRE,
      dossierTemporaire: dir,
      verifier,
      dejaCommence: true,
      pause: async () => {},
    });
    expect(r?.nom).toBe("sauvegarde-b.tar.gz");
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
    assets: { id: number; name: string; size: number; created_at: string; state?: string }[];
    /** Le dépôt lui-même répond-il ? (sert à distinguer 404 « pas de Release » de « dépôt illisible ») */
    depotLisible?: boolean;
  }

  function ghSimule(etat: Etat) {
    const appels: string[][] = [];
    const exec: RunCommand = async (commande, args, opt) => {
      appels.push([commande, ...args]);
      const ligne = args.join(" ");
      const ok = (stdout = "") => ({ ok: true, stdout, stderr: "" });
      if (commande !== "gh") return { ok: false, stdout: "", stderr: "commande inattendue" };
      if (/^api repos\/o\/r$/.test(ligne)) {
        return etat.depotLisible === false
          ? { ok: false, stdout: "", stderr: "HTTP 404: Not Found" }
          : ok(JSON.stringify({ private: etat.prive }));
      }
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
        if (etat.assets.some((a) => a.name === nom)) {
          return { ok: false, stdout: "", stderr: "HTTP 422: already_exists" };
        }
        etat.assets.push({
          id: Math.max(0, ...etat.assets.map((a) => a.id)) + 1,
          name: nom,
          size: 1,
          created_at: "2026-12-19T10:00:00Z",
          state: "uploaded",
        });
        return ok(JSON.stringify({ id: etat.assets.at(-1)?.id }));
      }
      if (ligne.includes("repos/o/r/releases/42/assets")) return ok(JSON.stringify(etat.assets));
      if (ligne.includes("-X DELETE")) {
        const id = Number(/assets\/(\d+)/.exec(ligne)?.[1]);
        etat.assets = etat.assets.filter((a) => a.id !== id);
        return ok();
      }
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
        {
          id: 1,
          name: "sauvegarde-a.tar.gz",
          size: 5,
          created_at: "2026-12-19T10:00:00Z",
          state: "uploaded",
        },
        {
          id: 2,
          name: "ouverture-3-sauvegarde-a.json",
          size: 1,
          created_at: "2026-12-19T10:01:00Z",
          state: "uploaded",
        },
        {
          id: 3,
          name: "finale-z.tar.gz",
          size: 5,
          created_at: "2026-12-19T10:02:00Z",
          state: "uploaded",
        },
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

  it("404 sur la Release alors que le dépôt est illisible : refus, jamais « aucune sauvegarde »", async () => {
    const { depot } = creer({ prive: true, release: false, assets: [], depotLisible: false });
    await expect(depot.lister(LIVRE)).rejects.toThrow(/dépôt|illisible/i);
  });

  it("404 sur la Release, dépôt lisible : liste vide", async () => {
    const { depot } = creer({ prive: true, release: false, assets: [] });
    expect(await depot.lister(LIVRE)).toEqual([]);
  });

  it("une pièce qui n'est pas `uploaded` est ignorée", async () => {
    const etat: Etat = {
      prive: true,
      release: true,
      assets: [
        {
          id: 1,
          name: "sauvegarde-a.tar.gz",
          size: 5,
          created_at: "2026-12-19T10:00:00Z",
          state: "uploaded",
        },
        {
          id: 2,
          name: "sauvegarde-b.tar.gz",
          size: 5,
          created_at: "2026-12-19T10:05:00Z",
          state: "starter",
        },
      ],
    };
    const { depot } = creer(etat);
    expect((await depot.lister(LIVRE)).map((e) => e.nom)).toEqual(["sauvegarde-a.tar.gz"]);
  });

  it("marque d'ouverture rejouée : « déjà présente » vaut succès après relecture", async () => {
    const etat: Etat = { prive: true, release: true, assets: [] };
    const { depot } = creer(etat);
    await depot.marquerOuverture(LIVRE, "sauvegarde-a.tar.gz", 5);
    await expect(depot.marquerOuverture(LIVRE, "sauvegarde-a.tar.gz", 5)).resolves.toBeUndefined();
    expect(etat.assets.filter((a) => a.name.startsWith("ouverture-5-"))).toHaveLength(1);
  });

  it("un échec d'envoi sans la pièce présente reste une erreur", async () => {
    const exec: RunCommand = async (_c, args) => {
      const l = args.join(" ");
      if (/^api repos\/o\/r$/.test(l)) return { ok: true, stdout: '{"private":true}', stderr: "" };
      if (l.includes("releases/tags")) return { ok: true, stdout: '{"id":42}', stderr: "" };
      if (l.includes("uploads")) return { ok: false, stdout: "", stderr: "HTTP 500" };
      return { ok: true, stdout: "[]", stderr: "" };
    };
    const depot = new DepotGitHub({ depot: "o/r", exec });
    await expect(depot.marquerOuverture(LIVRE, "sauvegarde-a.tar.gz", 5)).rejects.toThrow();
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
