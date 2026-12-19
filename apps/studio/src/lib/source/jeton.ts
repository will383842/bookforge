/**
 * LE JETON GITHUB (3.8b, règles 8 à 13).
 *
 * Saisi par l'auteur dans un terminal (`scripts/connexion-github.ps1`), chiffré par DPAPI
 * (lié au compte Windows) hors du dépôt. Lu ici par `execFile` d'un PowerShell à script
 * CONSTANT ; la valeur reste en mémoire du serveur. Aucun repli sur `.env`, `GITHUB_TOKEN`
 * ou `gh` : leurs droits sont plus larges.
 */
import { execFile as execFileNode } from "node:child_process";
import { realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

/** Variables d'environnement : un simple dictionnaire (évite l'ajout de `NODE_ENV` par Next). */
export type Env = Readonly<Record<string, string | undefined>>;

const MASQUE = "[masqué]";
const PREFIXE = "github_pat_";

/** Enveloppe d'un jeton : ne se laisse ni afficher, ni sérialiser, ni inspecter. */
export class Jeton {
  readonly #valeur: string;
  constructor(valeur: string) {
    this.#valeur = valeur;
  }
  /** SEUL accès à la valeur — réservé à l'en-tête `Authorization` du client GitHub. */
  reveler(): string {
    return this.#valeur;
  }
  toString(): string {
    return MASQUE;
  }
  toJSON(): string {
    return MASQUE;
  }
  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return MASQUE;
  }
}

/** Jeton « fine-grained » exigé : `github_pat_`. `ghp_` et `gho_` ont des droits plus larges. */
export function formeJetonValide(valeur: string): boolean {
  return (
    valeur.startsWith(PREFIXE) &&
    valeur.length > PREFIXE.length + 10 &&
    /^[A-Za-z0-9_]+$/.test(valeur)
  );
}

/**
 * Le fichier ne doit JAMAIS être dans le dépôt (règle 11) : la racine de données est le
 * dossier du dépôt lui-même.
 */
export function estDansDepot(chemin: string, racineDepot: string): boolean {
  const rel = relative(cheminReel(racineDepot), cheminReel(chemin));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/**
 * Chemin RÉEL (liens et jonctions suivis). Un fichier qui n'existe pas encore est jugé par
 * son plus proche dossier existant : on ne peut pas le cacher dans le dépôt par un lien.
 */
export function cheminReel(chemin: string): string {
  let courant = resolve(chemin);
  const reste: string[] = [];
  for (;;) {
    try {
      return join(realpathSync(courant), ...reste);
    } catch {
      const parent = dirname(courant);
      if (parent === courant) return resolve(chemin);
      reste.unshift(basename(courant));
      courant = parent;
    }
  }
}

/** `%LOCALAPPDATA%\BookForge-Console` — `null` hors Windows ou variable absente. */
export function dossierConsole(env: Env): string | null {
  const base = env.LOCALAPPDATA;
  if (base === undefined || base.trim() === "" || !isAbsolute(base)) return null;
  return join(base, "BookForge-Console");
}

/** Script PowerShell CONSTANT de lecture (règle 12) : le chemin passe par l'environnement. */
export const SCRIPT_LECTURE =
  "$ErrorActionPreference='Stop';" +
  "$t=(Get-Content -LiteralPath $env:BOOKFORGE_FICHIER_JETON -Raw).Trim();" +
  "$s=ConvertTo-SecureString $t;" +
  "$b=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s);" +
  "try{[Console]::Out.Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($b))}" +
  "finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b)}";

export type ExecFile = (
  fichier: string,
  args: readonly string[],
  options: { env: Env; timeout: number; windowsHide: boolean; maxBuffer: number },
  rappel: (erreur: Error | null, stdout: string) => void,
) => void;

export interface OptionsLecteur {
  env: Env;
  racineDepot: string;
  existe: (chemin: string) => boolean;
  execFile?: ExecFile;
}

export interface LecteurJeton {
  lire(): Promise<Jeton | null>;
  /** Oublie la valeur en mémoire (après un 401). */
  oublier(): void;
}

export function creerLecteurJeton(o: OptionsLecteur): LecteurJeton {
  let enMemoire: Jeton | null = null;
  const exec: ExecFile =
    o.execFile ??
    ((f, a, opt, cb) => {
      execFileNode(
        f,
        [...a],
        { ...opt, env: opt.env as NodeJS.ProcessEnv, encoding: "utf8" },
        (e, out) => cb(e, typeof out === "string" ? out : ""),
      );
    });

  return {
    oublier() {
      enMemoire = null;
    },
    async lire() {
      if (enMemoire !== null) return enMemoire;
      const dossier = dossierConsole(o.env);
      const racineSysteme = o.env.SystemRoot;
      if (dossier === null || racineSysteme === undefined || !isAbsolute(racineSysteme))
        return null;
      const fichier = join(dossier, "github.dpapi");
      if (estDansDepot(fichier, o.racineDepot) || !o.existe(fichier)) return null;
      const powershell = join(
        racineSysteme,
        "System32",
        "WindowsPowerShell",
        "v1.0",
        "powershell.exe",
      );
      // Environnement MINIMAL : ni jeton hérité, ni `PSModulePath` (module piégé).
      const env: Env = {
        SystemRoot: racineSysteme,
        BOOKFORGE_FICHIER_JETON: fichier,
      };
      // La promesse ne porte que `Jeton | null` : la clé en clair ne vit que dans ce rappel
      // (en développement, React peut sérialiser une promesse et son contenu vers le navigateur).
      const jeton = await new Promise<Jeton | null>((fin) => {
        try {
          exec(
            powershell,
            ["-NoProfile", "-NonInteractive", "-Command", SCRIPT_LECTURE],
            { env, timeout: 10_000, windowsHide: true, maxBuffer: 16_384 },
            (erreur, stdout) => {
              if (erreur !== null) return fin(null);
              const valeur = stdout.trim();
              fin(formeJetonValide(valeur) ? new Jeton(valeur) : null);
            },
          );
        } catch {
          fin(null);
        }
      });
      if (jeton === null) return null;
      enMemoire = jeton;
      return enMemoire;
    },
  };
}
