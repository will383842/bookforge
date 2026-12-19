import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import {
  Jeton,
  SCRIPT_LECTURE,
  creerLecteurJeton,
  dossierConsole,
  estDansDepot,
  formeJetonValide,
  type ExecFile,
} from "./jeton";

const TEMOIN = "github_pat_TEMOIN0123456789abcdefABCDEF_zzzz";
// Chemins absolus propres à la plateforme du test (Windows en prod, Linux en CI).
const ENV = {
  LOCALAPPDATA: resolve("/hors-depot/AppData/Local"),
  SystemRoot: resolve("/hors-depot/Windows"),
};

describe("Jeton (règle 13)", () => {
  const j = new Jeton(TEMOIN);
  it("se masque partout", () => {
    expect(String(j)).toBe("[masqué]");
    expect(`${j}`).toBe("[masqué]");
    expect(JSON.stringify({ j })).toBe('{"j":"[masqué]"}');
    expect(inspect(j)).toBe("[masqué]");
    expect(inspect({ a: { j } }, { depth: 5 })).not.toContain("TEMOIN");
    expect(Object.keys(j)).toEqual([]);
    expect(JSON.stringify(Object.getOwnPropertyNames(j))).not.toContain("TEMOIN");
  });
  it("ne se révèle que par reveler()", () => {
    expect(j.reveler()).toBe(TEMOIN);
  });
});

describe("forme (règle 8)", () => {
  it("n'accepte que github_pat_", () => {
    expect(formeJetonValide(TEMOIN)).toBe(true);
    expect(formeJetonValide("ghp_" + "a".repeat(36))).toBe(false);
    expect(formeJetonValide("gho_" + "a".repeat(36))).toBe(false);
    expect(formeJetonValide("github_pat_")).toBe(false);
    expect(formeJetonValide(TEMOIN + "\nx")).toBe(false);
  });
});

describe("emplacement (règle 11)", () => {
  it("refuse un fichier dans le dépôt, accepte hors dépôt", () => {
    expect(estDansDepot("/depot/x/github.dpapi", "/depot")).toBe(true);
    expect(estDansDepot("/depot", "/depot")).toBe(true);
    expect(estDansDepot("/autre/github.dpapi", "/depot")).toBe(false);
    expect(estDansDepot("/depot-frere/x", "/depot")).toBe(false);
  });
  it("dossier : exige un LOCALAPPDATA absolu", () => {
    expect(dossierConsole({})).toBeNull();
    expect(dossierConsole({ LOCALAPPDATA: "relatif" })).toBeNull();
  });
});

describe("lecture (règle 12)", () => {
  const racineDepot = "/depot";
  it("lance powershell.exe en environnement minimal, script constant, délai 10 s", async () => {
    let vu: {
      f: string;
      a: readonly string[];
      env: Record<string, string | undefined>;
      timeout: number;
    } | null = null;
    const execFile: ExecFile = (f, a, o, cb) => {
      vu = { f, a, env: o.env, timeout: o.timeout };
      cb(null, TEMOIN + "\r\n");
    };
    const l = creerLecteurJeton({
      env: { ...ENV, PSModulePath: "evil", GITHUB_TOKEN: "x" },
      racineDepot,
      existe: () => true,
      execFile,
    });
    const jeton = await l.lire();
    expect(jeton?.reveler()).toBe(TEMOIN);
    expect(vu!.f.toLowerCase()).toContain("windowspowershell");
    expect(vu!.f).toMatch(/powershell\.exe$/);
    expect(vu!.a).toEqual(["-NoProfile", "-NonInteractive", "-Command", SCRIPT_LECTURE]);
    expect(vu!.env.PSModulePath).toBeUndefined();
    expect(vu!.env.GITHUB_TOKEN).toBeUndefined();
    expect(vu!.timeout).toBe(10_000);
    expect(SCRIPT_LECTURE).not.toContain("github.dpapi");
  });
  it("garde la valeur en mémoire puis l'oublie", async () => {
    let appels = 0;
    const l = creerLecteurJeton({
      env: ENV,
      racineDepot,
      existe: () => true,
      execFile: (_f, _a, _o, cb) => {
        appels++;
        cb(null, TEMOIN);
      },
    });
    await l.lire();
    await l.lire();
    expect(appels).toBe(1);
    l.oublier();
    await l.lire();
    expect(appels).toBe(2);
  });
  it("rend null : fichier absent, erreur, sortie non conforme, exception, sans repli sur l'environnement", async () => {
    const base = { racineDepot, execFile: ((_f, _a, _o, cb) => cb(null, TEMOIN)) as ExecFile };
    expect(await creerLecteurJeton({ ...base, env: ENV, existe: () => false }).lire()).toBeNull();
    expect(await creerLecteurJeton({ ...base, env: {}, existe: () => true }).lire()).toBeNull();
    expect(
      await creerLecteurJeton({
        ...base,
        env: { ...ENV, GITHUB_TOKEN: TEMOIN },
        existe: () => false,
      }).lire(),
    ).toBeNull();
    const erreur = creerLecteurJeton({
      env: ENV,
      racineDepot,
      existe: () => true,
      execFile: (_f, _a, _o, cb) => cb(new Error("boom " + TEMOIN), ""),
    });
    expect(await erreur.lire()).toBeNull();
    const mauvais = creerLecteurJeton({
      env: ENV,
      racineDepot,
      existe: () => true,
      execFile: (_f, _a, _o, cb) => cb(null, "ghp_" + "a".repeat(40)),
    });
    expect(await mauvais.lire()).toBeNull();
    const leve = creerLecteurJeton({
      env: ENV,
      racineDepot,
      existe: () => true,
      execFile: () => {
        throw new Error("x");
      },
    });
    expect(await leve.lire()).toBeNull();
  });
  it("refuse un LOCALAPPDATA situé dans le dépôt", async () => {
    const l = creerLecteurJeton({
      env: { ...ENV, LOCALAPPDATA: "/depot/AppData" },
      racineDepot,
      existe: () => true,
      execFile: (_f, _a, _o, cb) => cb(null, TEMOIN),
    });
    expect(await l.lire()).toBeNull();
  });
});

describe("script PowerShell (règles 10 et 11)", () => {
  const ps = readFileSync(new URL("../../../scripts/connexion-github.ps1", import.meta.url));
  const texte = ps.toString("latin1");
  it("est en ASCII pur", () => {
    expect([...ps].every((o) => o < 128)).toBe(true);
  });
  it("saisie masquée, DPAPI, droits réduits, refus dans le dépôt, pas d'argument", () => {
    expect(texte).toContain("Read-Host");
    expect(texte).toContain("-AsSecureString");
    expect(texte).toContain("ConvertFrom-SecureString");
    expect(texte).toContain("icacls.exe");
    expect(texte).toContain("/inheritance:r /grant:r");
    expect(texte).toContain("github_pat_");
    expect(texte).toContain("BookForge-Console");
    expect(texte).not.toMatch(/param\s*\(/i);
  });
});

describe("la clé en clair ne voyage jamais dans une promesse (PR 24, point 13)", () => {
  it("la promesse de lecture ne porte que `Jeton | null`, jamais la chaîne", async () => {
    const valeurs: unknown[] = [];
    const Original = globalThis.Promise;
    class Espion<T> extends Original<T> {
      constructor(ex: (res: (v: T | PromiseLike<T>) => void, rej: (r?: unknown) => void) => void) {
        super((res, rej) =>
          ex((v) => {
            valeurs.push(v);
            res(v);
          }, rej),
        );
      }
      static override get [Symbol.species]() {
        return Original;
      }
    }
    const l = creerLecteurJeton({
      env: ENV,
      racineDepot: "/depot",
      existe: () => true,
      execFile: (_f, _a, _o, cb) => cb(null, TEMOIN),
    });
    globalThis.Promise = Espion as unknown as PromiseConstructor;
    let jeton;
    try {
      jeton = await l.lire();
    } finally {
      globalThis.Promise = Original;
    }
    expect(jeton?.reveler()).toBe(TEMOIN);
    expect(valeurs.length).toBeGreaterThan(0);
    expect(valeurs.some((v) => typeof v === "string")).toBe(false);
    expect(valeurs.every((v) => v === null || v instanceof Jeton)).toBe(true);
  });

  it("échec du script : la promesse rend null", async () => {
    const l = creerLecteurJeton({
      env: ENV,
      racineDepot: "/depot",
      existe: () => true,
      execFile: (_f, _a, _o, cb) => cb(null, "pas une clé"),
    });
    expect(await l.lire()).toBeNull();
  });
});

describe("estDansDepot compare les chemins RÉELS (PR 24, point 20)", () => {
  it("un lien qui mène au dépôt est dans le dépôt, même si le fichier n'existe pas encore", () => {
    const base = mkdtempSync(join(tmpdir(), "bf-realpath-"));
    try {
      const depot = join(base, "depot");
      const dehors = join(base, "dehors");
      mkdirSync(depot);
      mkdirSync(dehors);
      symlinkSync(depot, join(dehors, "lien"), "junction");
      expect(estDansDepot(join(dehors, "lien", "github.dpapi"), depot)).toBe(true);
      expect(estDansDepot(join(dehors, "lien"), depot)).toBe(true);
      expect(estDansDepot(join(dehors, "autre.dpapi"), depot)).toBe(false);
      // la racine du dépôt désignée par un lien
      symlinkSync(depot, join(dehors, "racine"), "junction");
      expect(estDansDepot(join(depot, "x", "y"), join(dehors, "racine"))).toBe(true);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it("un lien rangé DANS le dépôt mais qui sort est jugé selon sa vraie place", () => {
    const base = mkdtempSync(join(tmpdir(), "bf-realpath-"));
    try {
      const depot = join(base, "depot");
      const dehors = join(base, "dehors");
      mkdirSync(depot);
      mkdirSync(dehors);
      symlinkSync(dehors, join(depot, "sortie"), "junction");
      expect(estDansDepot(join(depot, "sortie", "github.dpapi"), depot)).toBe(false);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});

describe("script PowerShell : droits contrôlés (PR 24, point 19)", () => {
  const texte = readFileSync(
    new URL("../../../scripts/connexion-github.ps1", import.meta.url),
  ).toString("latin1");
  it("contrôle le code de sortie d'icacls, supprime le fichier chiffré et sort en erreur", () => {
    const apres = texte.slice(texte.indexOf("icacls.exe"));
    expect(apres).toContain("$LASTEXITCODE");
    expect(apres).toContain("Remove-Item");
    expect(apres).toMatch(/exit 1/);
    // la suppression vient AVANT le message de succès
    expect(apres.indexOf("Remove-Item")).toBeLessThan(apres.indexOf("Cle enregistree"));
  });
});
