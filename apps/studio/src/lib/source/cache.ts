/**
 * LE CACHE (règle 29) : `<dossier>/cache/<livre>/<sha>/<sha256 du chemin>`.
 * Écriture temporaire puis renommage ; deux SHA gardés par livre ; ni jeton, ni en-tête,
 * ni URL signée. Un cache illisible est IGNORÉ : jamais d'exception vers l'appelant.
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const sha256 = (donnees: string | Uint8Array): string =>
  createHash("sha256").update(donnees).digest("hex");

const SHA = /^[0-9a-f]{40}$/;
const GARDES = 2;

export interface Cache {
  lire(livre: string, sha: string, chemin: string): Promise<Uint8Array | null>;
  ecrire(livre: string, sha: string, chemin: string, octets: Uint8Array): Promise<void>;
  lireMeta<T>(nom: string): Promise<T | null>;
  ecrireMeta(nom: string, valeur: unknown): Promise<void>;
}

export function creerCache(dossier: string): Cache {
  const racine = join(dossier, "cache");
  const dossierSha = (livre: string, sha: string) => join(racine, livre, sha);
  return {
    async lire(livre, sha, chemin) {
      if (!SHA.test(sha)) return null;
      try {
        return new Uint8Array(await readFile(join(dossierSha(livre, sha), sha256(chemin))));
      } catch {
        return null;
      }
    },
    async ecrire(livre, sha, chemin, octets) {
      if (!SHA.test(sha)) return;
      try {
        const d = dossierSha(livre, sha);
        await mkdir(d, { recursive: true });
        const cible = join(d, sha256(chemin));
        const temp = `${cible}.${randomBytes(6).toString("hex")}.tmp`;
        await writeFile(temp, octets);
        await rename(temp, cible);
        await elaguer(join(racine, livre));
      } catch {
        // Un cache qui échoue ne casse jamais la lecture.
      }
    },
    async lireMeta<T>(nom: string) {
      try {
        return JSON.parse(await readFile(join(racine, `${nom}.json`), "utf8")) as T;
      } catch {
        return null;
      }
    },
    async ecrireMeta(nom, valeur) {
      try {
        await mkdir(racine, { recursive: true });
        const cible = join(racine, `${nom}.json`);
        const temp = `${cible}.${randomBytes(6).toString("hex")}.tmp`;
        await writeFile(temp, JSON.stringify(valeur));
        await rename(temp, cible);
      } catch {
        // idem
      }
    },
  };
}

/** Garde les deux SHA les plus récents d'un livre. */
async function elaguer(dossierLivre: string): Promise<void> {
  const noms = (await readdir(dossierLivre)).filter((n) => SHA.test(n));
  if (noms.length <= GARDES) return;
  const avecDate = await Promise.all(
    noms.map(async (n) => ({ n, t: (await stat(join(dossierLivre, n))).mtimeMs })),
  );
  avecDate.sort((a, b) => b.t - a.t);
  for (const { n } of avecDate.slice(GARDES)) {
    await rm(join(dossierLivre, n), { recursive: true, force: true });
  }
}
