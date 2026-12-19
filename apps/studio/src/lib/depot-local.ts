/**
 * LE DÉPÔT LOCAL de la console : des fichiers JSON validés par Zod, rangés dans le dossier
 * de données de l'utilisateur (tâche 3.8m, point 1).
 *
 * CÔTÉ SERVEUR SEULEMENT. Le module n'importe pas `server-only` (le paquet jette hors de
 * Next, donc le test unitaire ne pourrait pas l'ouvrir) ; à la place, un garde d'exécution
 * refuse de servir dans un navigateur.
 *
 * Garanties, chacune a son test :
 * - ÉCRITURE ATOMIQUE : fichier temporaire, synchronisé sur disque, puis renommage. Une
 *   coupure au milieu laisse l'ancien fichier intact et, au pire, un `.tmp` orphelin.
 * - COPIE PRÉCÉDENTE : l'ancien contenu valide est gardé en `.bak` avant le renommage.
 * - JAMAIS D'ÉCRASEMENT D'UN FICHIER ILLISIBLE : s'il ne passe pas son schéma, il est mis de
 *   côté (`.abime-<horodatage>`), l'appelant en est averti, et rien n'est effacé.
 * - IDENTIFIANTS PAR LISTE DE CARACTÈRES : `..`, `/`, `\`, NUL, espace… sont refusés avant
 *   toute construction de chemin.
 * - VERROU PAR FICHIER dans le processus : lire-puis-écrire (contrôle de version) est
 *   séquentiel pour un même fichier.
 */

import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import type { ZodType, ZodTypeDef } from "zod";

if (typeof window !== "undefined") {
  throw new Error("depot-local est réservé au serveur.");
}

/** Lettres, chiffres, tiret et tiret bas ; commence par une lettre ou un chiffre. */
const IDENTIFIANT = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export function identifiantValide(id: unknown): id is string {
  return typeof id === "string" && IDENTIFIANT.test(id);
}

/** Les opérations disque, injectables : c'est ainsi que le test coupe l'écriture en deux. */
export interface OperationsDisque {
  writeFile(chemin: string, donnees: Uint8Array | string): Promise<void>;
  rename(de: string, vers: string): Promise<void>;
  copyFile(de: string, vers: string): Promise<void>;
}

const OPERATIONS_REELLES: OperationsDisque = {
  async writeFile(chemin, donnees) {
    const poignee = await fs.open(chemin, "w");
    try {
      await poignee.writeFile(donnees);
      await poignee.sync();
    } finally {
      await poignee.close();
    }
  },
  rename: (de, vers) => fs.rename(de, vers),
  copyFile: (de, vers) => fs.copyFile(de, vers),
};

/**
 * Le dossier de la console. Ordre : `BOOKFORGE_CONSOLE_DIR` (tests), puis
 * `%LOCALAPPDATA%\BookForge\console`, puis le dossier de données de l'utilisateur.
 */
export function dossierConsole(env: Record<string, string | undefined> = process.env): string {
  const force = env.BOOKFORGE_CONSOLE_DIR;
  if (force !== undefined && force.trim() !== "") return resolve(force);
  const local = env.LOCALAPPDATA;
  if (local !== undefined && local.trim() !== "") return join(local, "BookForge", "console");
  if (process.platform === "darwin") {
    return join(homedir(), "Library", "Application Support", "BookForge", "console");
  }
  const xdg = env.XDG_DATA_HOME;
  const base = xdg !== undefined && xdg.trim() !== "" ? xdg : join(homedir(), ".local", "share");
  return join(base, "BookForge", "console");
}

/** Construit un chemin sous le dossier de la console, ou lève si l'identifiant est douteux. */
export function cheminDe(sousDossier: string, id: string, extension: string): string {
  if (!identifiantValide(sousDossier) || !identifiantValide(id)) {
    throw new Error("Identifiant refusé : lettres, chiffres, tiret et tiret bas seulement.");
  }
  if (!/^\.[a-z0-9]{1,8}$/.test(extension)) throw new Error("Extension refusée.");
  const racine = resolve(dossierConsole());
  const chemin = resolve(racine, sousDossier, `${id}${extension}`);
  if (!chemin.startsWith(racine + sep)) throw new Error("Chemin hors du dossier de la console.");
  return chemin;
}

export type LectureJson<T> =
  | { etat: "absent" }
  | { etat: "ok"; valeur: T }
  /** Le fichier existait mais n'était pas lisible : il a été mis de côté, pas effacé. */
  | { etat: "abime"; misDeCote: string | null; raison: string }
  /** Lecture impossible pour le moment (disque occupé, droits) : rien n'est déplacé ni écrasé. */
  | { etat: "illisible"; raison: string };

const verrous = new Map<string, Promise<unknown>>();

/** Exécute `travail` après tout ce qui vise la même clé dans ce processus. */
export function sousVerrou<R>(cle: string, travail: () => Promise<R>): Promise<R> {
  const precedent = verrous.get(cle) ?? Promise.resolve();
  const suite = precedent.then(travail, travail);
  const nettoyage = suite.catch(() => undefined);
  verrous.set(cle, nettoyage);
  void nettoyage.then(() => {
    if (verrous.get(cle) === nettoyage) verrous.delete(cle);
  });
  return suite;
}

async function existe(chemin: string): Promise<boolean> {
  try {
    await fs.access(chemin);
    return true;
  } catch {
    return false;
  }
}

async function mettreDeCote(chemin: string): Promise<string | null> {
  const cible = `${chemin}.abime-${Date.now()}-${randomBytes(3).toString("hex")}`;
  try {
    await fs.rename(chemin, cible);
    return cible;
  } catch {
    return null;
  }
}

export async function lireJson<T>(
  sousDossier: string,
  id: string,
  schema: ZodType<T, ZodTypeDef, unknown>,
): Promise<LectureJson<T>> {
  const chemin = cheminDe(sousDossier, id, ".json");
  let texte: string;
  try {
    texte = await fs.readFile(chemin, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { etat: "absent" };
    return { etat: "illisible", raison: "Le fichier ne peut pas être lu pour le moment." };
  }
  let brut: unknown;
  try {
    brut = JSON.parse(texte);
  } catch {
    return { etat: "abime", misDeCote: await mettreDeCote(chemin), raison: "JSON illisible." };
  }
  const analyse = schema.safeParse(brut);
  if (!analyse.success) {
    return {
      etat: "abime",
      misDeCote: await mettreDeCote(chemin),
      raison: "Le contenu ne correspond pas au format attendu.",
    };
  }
  return { etat: "ok", valeur: analyse.data };
}

/**
 * Écrit `valeur` après l'avoir validée. Un fichier existant mais illisible est mis de côté
 * AVANT l'écriture (jamais écrasé) : `misDeCote` le dit à l'appelant.
 */
export async function ecrireJson<T>(
  sousDossier: string,
  id: string,
  schema: ZodType<T, ZodTypeDef, unknown>,
  valeur: unknown,
  operations: OperationsDisque = OPERATIONS_REELLES,
): Promise<{ misDeCote: string | null }> {
  const analyse = schema.safeParse(valeur);
  if (!analyse.success) throw new Error("Contenu refusé : il ne correspond pas au format.");
  const chemin = cheminDe(sousDossier, id, ".json");
  await fs.mkdir(resolve(chemin, ".."), { recursive: true });

  let misDeCote: string | null = null;
  let ancienValide = false;
  if (await existe(chemin)) {
    const lecture = await lireJson(sousDossier, id, schema);
    if (lecture.etat === "illisible") {
      throw new Error("Le fichier existant ne peut pas être lu : rien n'est écrit par-dessus.");
    }
    if (lecture.etat === "abime") misDeCote = lecture.misDeCote;
    else ancienValide = lecture.etat === "ok";
  }

  const temporaire = `${chemin}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await operations.writeFile(temporaire, `${JSON.stringify(analyse.data, null, 2)}\n`);
    if (ancienValide) await operations.copyFile(chemin, `${chemin}.bak`);
    await operations.rename(temporaire, chemin);
  } catch (e) {
    await fs.rm(temporaire, { force: true }).catch(() => undefined);
    throw e;
  }
  return { misDeCote };
}

/** Les identifiants des fichiers `.json` d'un sous-dossier, triés. */
export async function listerIdentifiants(sousDossier: string): Promise<string[]> {
  if (!identifiantValide(sousDossier)) throw new Error("Sous-dossier refusé.");
  let noms: string[];
  try {
    noms = await fs.readdir(join(dossierConsole(), sousDossier));
  } catch {
    return [];
  }
  return noms
    .filter((n) => n.endsWith(".json"))
    .map((n) => n.slice(0, -".json".length))
    .filter(identifiantValide)
    .sort();
}

/**
 * Les fichiers mis de côté (`<id>.json.abime-…`) dont l'identifiant n'a plus de `.json` :
 * ils restent signalés à chaque chargement tant que personne ne les a réparés. Le plus récent
 * est donné (l'horodatage est dans le nom).
 */
export async function listerAbimes(
  sousDossier: string,
): Promise<{ id: string; misDeCote: string }[]> {
  if (!identifiantValide(sousDossier)) throw new Error("Sous-dossier refusé.");
  const dir = join(dossierConsole(), sousDossier);
  let noms: string[];
  try {
    noms = await fs.readdir(dir);
  } catch {
    return [];
  }
  const vivants = new Set(noms.filter((n) => n.endsWith(".json")));
  const parId = new Map<string, string>();
  for (const n of [...noms].sort()) {
    const m = /^(.+)\.json\.abime-\d+-[0-9a-f]+$/.exec(n);
    if (m === null || !identifiantValide(m[1]) || vivants.has(`${m[1]}.json`)) continue;
    parId.set(m[1], join(dir, n));
  }
  return [...parId].map(([id, misDeCote]) => ({ id, misDeCote }));
}

/** Octets bruts (photos) : même écriture atomique, extension choisie par l'appelant. */
export async function ecrireOctets(
  sousDossier: string,
  id: string,
  extension: string,
  octets: Uint8Array,
  operations: OperationsDisque = OPERATIONS_REELLES,
): Promise<void> {
  const chemin = cheminDe(sousDossier, id, extension);
  await fs.mkdir(resolve(chemin, ".."), { recursive: true });
  const temporaire = `${chemin}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await operations.writeFile(temporaire, octets);
    await operations.rename(temporaire, chemin);
  } catch (e) {
    await fs.rm(temporaire, { force: true }).catch(() => undefined);
    throw e;
  }
}

export async function lireOctets(
  sousDossier: string,
  id: string,
  extension: string,
): Promise<Buffer | null> {
  try {
    return await fs.readFile(cheminDe(sousDossier, id, extension));
  } catch {
    return null;
  }
}

export async function supprimerOctets(
  sousDossier: string,
  id: string,
  extension: string,
): Promise<void> {
  await fs.rm(cheminDe(sousDossier, id, extension), { force: true });
}
