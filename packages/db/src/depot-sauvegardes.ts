/**
 * 3.2-a — où vont les sauvegardes d'un livre : une Release GitHub « prerelease » par livre,
 * étiquette `livre-<id>`, dans un dépôt PRIVÉ.
 *
 * Trois règles que rien ne contourne :
 *   - jamais d'envoi vers un dépôt public (ni dans le doute : visibilité illisible = refus) ;
 *   - la rotation envoie, retélécharge, vérifie l'empreinte, ET SEULEMENT ENSUITE supprime ;
 *   - les `finale-*` ne sont jamais supprimés, et on ne repart jamais de zéro en silence.
 *
 * `DepotMemoire` sert aux tests ; `DepotGitHub` parle à `gh api` (REST) par un exécuteur
 * injectable : les tests ne créent ni ne suppriment aucune vraie Release.
 */

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { BookForgeError } from "@bookforge/shared";
import type { RunCommand } from "./backup";
import { executer, identifiantLivreSchema } from "./etat-livre";

export const MESSAGE_DEPOT_PUBLIC =
  "Ce dépôt est public : la sauvegarde du livre n'est pas envoyée.";
/** GitHub plafonne un fichier de Release à 2 Gio : on s'arrête avant, avec une marge. */
export const TAILLE_MAX_OCTETS = 1_900_000_000;
/** Nombre de sauvegardes ordinaires conservées (hors `finale-*`). */
export const SAUVEGARDES_GARDEES = 3;

const NOM_ARCHIVE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.tar\.gz$/;
const NOM_SAUVEGARDE = /^(sauvegarde|finale)-[A-Za-z0-9._-]+\.tar\.gz$/;

export interface SauvegardeListee {
  nom: string;
  tailleOctets: number;
  creeLe: Date;
  /** Les `finale-*` ne sont jamais supprimés. */
  finale: boolean;
}

export interface SauvegardeDeposee {
  nom: string;
  tailleOctets: number;
  /** SHA-256 du fichier local envoyé. */
  sha256: string;
}

export interface DepotSauvegardes {
  deposer(params: { livre: string; fichier: string; nom?: string }): Promise<SauvegardeDeposee>;
  /** Les sauvegardes (jamais les marques d'ouverture), la plus récente en premier. */
  lister(livre: string): Promise<SauvegardeListee[]>;
  telecharger(livre: string, nom: string, destination: string): Promise<void>;
  supprimer(livre: string, nom: string): Promise<void>;
  /** Note qu'un passage s'ouvre au-dessus de `sauvegarde`, AVANT son premier appel payant. */
  marquerOuverture(livre: string, sauvegarde: string, passage: number): Promise<void>;
  /** 3.2-b : les ouvertures notées du livre, fermées ou non, dans l'ordre où elles ont été posées. */
  listerOuvertures(livre: string): Promise<Ouverture[]>;
  /** 3.2-b : ferme une ouverture (le passage a fini proprement). Inconnue = refus ; rejouée = sans effet. */
  fermerOuverture(livre: string, sauvegarde: string, passage: number): Promise<void>;
}

export interface Ouverture {
  /** Nom de l'archive au-dessus de laquelle le passage s'est ouvert (`….tar.gz`). */
  sauvegarde: string;
  passage: number;
  fermee: boolean;
}

function refus(message: string, details: Record<string, unknown> = {}): never {
  throw new BookForgeError("CONFIG_INVALID", message, details);
}

function verifierLivre(livre: string): void {
  if (!identifiantLivreSchema.safeParse(livre).success)
    refus(`Identifiant de livre invalide : « ${livre} ».`);
}

function verifierNom(nom: string): void {
  if (!NOM_ARCHIVE.test(nom)) refus(`Nom de fichier de sauvegarde invalide : « ${nom} ».`, { nom });
}

/** Une archive `finale-*` ne se supprime jamais : le refus est dans le dépôt lui-même. */
function refuserSuppressionFinale(nom: string): void {
  if (nom.startsWith("finale-")) {
    refus(`La sauvegarde finale ${nom} ne se supprime jamais.`, { nom });
  }
}

async function verifierTaille(fichier: string): Promise<number> {
  const { size } = await stat(fichier);
  if (size > TAILLE_MAX_OCTETS) {
    refus(
      `La sauvegarde pèse ${(size / 1e9).toFixed(2)} Go : au-delà de 1,9 Go, GitHub la refuse. Rien n'est envoyé.`,
      { size },
    );
  }
  return size;
}

export async function sha256Fichier(chemin: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const morceau of createReadStream(chemin)) hash.update(morceau as Buffer);
  return hash.digest("hex");
}

function marqueOuverture(sauvegarde: string, passage: number): string {
  if (!NOM_SAUVEGARDE.test(sauvegarde)) refus(`Nom de sauvegarde invalide : « ${sauvegarde} ».`);
  if (!Number.isInteger(passage) || passage < 0) refus(`Numéro de passage invalide : ${passage}.`);
  return `ouverture-${passage}-${sauvegarde.replace(/\.tar\.gz$/, "")}.json`;
}

function marqueFermeture(sauvegarde: string, passage: number): string {
  return marqueOuverture(sauvegarde, passage).replace(/^ouverture-/, "fermeture-");
}

/** `ouverture-<passage>-<archive sans extension>.json` (ou `fermeture-…`) → ses parties. */
const MARQUE = /^(ouverture|fermeture)-(\d+)-((?:sauvegarde|finale)-[A-Za-z0-9._-]+)\.json$/;

const plusRecentD = (a: SauvegardeListee, b: SauvegardeListee) =>
  b.creeLe.getTime() - a.creeLe.getTime() || (a.nom < b.nom ? 1 : -1);

/* ------------------------------------------------------------------- mémoire */

export class DepotMemoire implements DepotSauvegardes {
  /** Pannes à provoquer dans les tests. */
  readonly pannes = { deposer: false, corrompreTelechargement: false };
  private readonly fichiers = new Map<string, Map<string, { donnees: Buffer; creeLe: Date }>>();
  private readonly marques = new Map<
    string,
    { sauvegarde: string; passage: number; fermee: boolean }[]
  >();
  private readonly prive: boolean;
  private readonly now: () => Date;

  constructor(options: { prive?: boolean; now?: () => Date } = {}) {
    this.prive = options.prive ?? true;
    this.now = options.now ?? (() => new Date());
  }

  private exigerPrive(): void {
    if (!this.prive) refus(MESSAGE_DEPOT_PUBLIC);
  }
  private du(livre: string) {
    verifierLivre(livre);
    let m = this.fichiers.get(livre);
    if (!m) this.fichiers.set(livre, (m = new Map()));
    return m;
  }

  async deposer(params: {
    livre: string;
    fichier: string;
    nom?: string;
  }): Promise<SauvegardeDeposee> {
    this.exigerPrive();
    const nom = params.nom ?? basename(params.fichier);
    verifierNom(nom);
    const tailleOctets = await verifierTaille(params.fichier);
    if (this.pannes.deposer) refus("Envoi interrompu (panne simulée).");
    if (this.du(params.livre).has(nom))
      refus(`La pièce ${nom} existe déjà : envoi refusé.`, { nom });
    const donnees = await readFile(params.fichier);
    this.du(params.livre).set(nom, { donnees, creeLe: this.now() });
    return { nom, tailleOctets, sha256: createHash("sha256").update(donnees).digest("hex") };
  }

  async lister(livre: string): Promise<SauvegardeListee[]> {
    return [...this.du(livre)]
      .map(([nom, v]) => ({
        nom,
        tailleOctets: v.donnees.length,
        creeLe: v.creeLe,
        finale: nom.startsWith("finale-"),
      }))
      .sort(plusRecentD);
  }

  async telecharger(livre: string, nom: string, destination: string): Promise<void> {
    const v = this.du(livre).get(nom);
    if (!v) refus(`Sauvegarde introuvable : ${nom}.`);
    const donnees = this.pannes.corrompreTelechargement
      ? Buffer.concat([v.donnees, Buffer.from("!")])
      : v.donnees;
    await writeFile(destination, donnees);
  }

  async supprimer(livre: string, nom: string): Promise<void> {
    refuserSuppressionFinale(nom);
    this.exigerPrive();
    this.du(livre).delete(nom);
  }

  async marquerOuverture(livre: string, sauvegarde: string, passage: number): Promise<void> {
    this.exigerPrive();
    verifierLivre(livre);
    marqueOuverture(sauvegarde, passage);
    const l = this.marques.get(livre) ?? [];
    if (l.some((m) => m.sauvegarde === sauvegarde && m.passage === passage)) {
      refus(`La marque d'ouverture du passage ${passage} existe déjà.`);
    }
    l.push({ sauvegarde, passage, fermee: false });
    this.marques.set(livre, l);
  }

  async listerOuvertures(livre: string): Promise<Ouverture[]> {
    verifierLivre(livre);
    return (this.marques.get(livre) ?? []).map((m) => ({ ...m }));
  }

  async fermerOuverture(livre: string, sauvegarde: string, passage: number): Promise<void> {
    this.exigerPrive();
    verifierLivre(livre);
    marqueOuverture(sauvegarde, passage);
    const marque = (this.marques.get(livre) ?? []).find(
      (m) => m.sauvegarde === sauvegarde && m.passage === passage,
    );
    if (!marque) refus(`Aucune ouverture du passage ${passage} sur ${sauvegarde} à fermer.`);
    marque.fermee = true;
  }

  /** Marques d'ouverture enregistrées (tests). */
  ouvertures(livre: string): { sauvegarde: string; passage: number }[] {
    return (this.marques.get(livre) ?? []).map(({ sauvegarde, passage }) => ({
      sauvegarde,
      passage,
    }));
  }
}

/* --------------------------------------------------------------------- rotation */

export async function deposerAvecRotation(params: {
  depot: DepotSauvegardes;
  livre: string;
  fichier: string;
  dossierTemporaire?: string;
  garder?: number;
}): Promise<{ nom: string; supprimees: string[]; avertissements: string[] }> {
  const { depot, livre } = params;
  const garder = params.garder ?? SAUVEGARDES_GARDEES;
  const localSha = await sha256Fichier(params.fichier);
  const deposee = await depot.deposer({ livre, fichier: params.fichier });

  // Retéléchargement : on ne supprime rien sur la foi d'un envoi qu'on n'a pas relu.
  const scratch = await mkdtemp(join(params.dossierTemporaire ?? tmpdir(), "bookforge-rotation-"));
  try {
    const relu = join(scratch, deposee.nom);
    await depot.telecharger(livre, deposee.nom, relu);
    if ((await sha256Fichier(relu)) !== localSha) {
      // La pièce fausse ne doit pas rester : elle passerait pour la plus récente sauvegarde.
      await depot.supprimer(livre, deposee.nom).catch(() => undefined);
      refus(
        `L'empreinte de ${deposee.nom} après retéléchargement ne correspond pas : aucune ancienne sauvegarde n'est supprimée.`,
      );
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }

  // La nouvelle archive est déposée ET vérifiée : ce qui suit (le ménage) n'est JAMAIS un échec de
  // la sauvegarde qui vient de réussir. Une ancienne archive non effacée est un avertissement.
  const supprimees: string[] = [];
  const avertissements: string[] = [];
  try {
    const ordinaires = (await depot.lister(livre)).filter((s) => !s.finale);
    for (const ancienne of ordinaires.slice(garder)) {
      try {
        await depot.supprimer(livre, ancienne.nom);
        supprimees.push(ancienne.nom);
      } catch {
        avertissements.push(`Une ancienne sauvegarde n'a pas pu être effacée (${ancienne.nom}).`);
      }
    }
  } catch {
    avertissements.push(
      "Les anciennes sauvegardes n'ont pas pu être listées : aucune n'est effacée.",
    );
  }
  return { nom: deposee.nom, supprimees, avertissements };
}

/* ----------------------------------------------------------------------- reprise */

export interface Reprise<T> {
  nom: string;
  fichier: string;
  verifie: T;
  avertissements: string[];
}

/**
 * La plus récente sauvegarde VALIDE, sinon la précédente, avec un avertissement.
 * Aucune valide alors que le livre a commencé (ou que des archives existent) : arrêt.
 * `null` seulement pour un livre tout neuf sans aucune archive.
 */
export async function choisirReprise<T>(params: {
  depot: DepotSauvegardes;
  livre: string;
  dossierTemporaire: string;
  verifier: (fichier: string) => Promise<T>;
  dejaCommence: boolean;
  /** Essais de téléchargement par archive (défaut 3). */
  essais?: number;
  /** Attente entre deux essais ; injectable pour les tests. */
  pause?: (ms: number) => Promise<void>;
}): Promise<Reprise<T> | null> {
  const essais = params.essais ?? 3;
  const pause = params.pause ?? ((ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)));
  const liste = await params.depot.lister(params.livre);
  const avertissements: string[] = [];
  for (const candidate of liste) {
    const fichier = join(params.dossierTemporaire, candidate.nom);
    // Un échec de TÉLÉCHARGEMENT est une panne de réseau, pas une archive abîmée : on réessaie,
    // puis on ARRÊTE. Reculer sur une sauvegarde plus ancienne ferait perdre du travail.
    let derniere: unknown;
    let telecharge = false;
    for (let essai = 1; essai <= essais && !telecharge; essai += 1) {
      try {
        await params.depot.telecharger(params.livre, candidate.nom, fichier);
        telecharge = true;
      } catch (erreur) {
        derniere = erreur;
        await rm(fichier, { force: true });
        if (essai < essais) await pause(1000 * essai);
      }
    }
    if (!telecharge) {
      const cause = derniere instanceof Error ? derniere.message.slice(0, 200) : String(derniere);
      refus(
        `Arrêt : le téléchargement de ${candidate.nom} a échoué après ${essais} essais (réseau ?) : ${cause}. Le livre ne recule pas sur une sauvegarde plus ancienne.`,
        { livre: params.livre, nom: candidate.nom },
      );
    }
    try {
      const verifie = await params.verifier(fichier);
      return { nom: candidate.nom, fichier, verifie, avertissements };
    } catch (erreur) {
      await rm(fichier, { force: true });
      const cause = erreur instanceof Error ? erreur.message.slice(0, 200) : String(erreur);
      avertissements.push(
        `La sauvegarde ${candidate.nom} est inutilisable (${cause}) : la précédente est tentée.`,
      );
    }
  }
  if (liste.length === 0 && !params.dejaCommence) return null;
  throw new BookForgeError(
    "CONFIG_INVALID",
    liste.length === 0
      ? "Arrêt : le livre a déjà commencé mais aucune sauvegarde n'existe. Il ne repart pas de zéro en silence."
      : `Arrêt : aucune sauvegarde valide parmi ${liste.length}. Le livre ne repart pas de zéro en silence. ${avertissements.join(" ")}`,
    { livre: params.livre, avertissements },
  );
}

/* ------------------------------------------------------------------------ GitHub */

interface PieceGitHub {
  id: number;
  name: string;
  size: number;
  created_at: string;
  state?: string;
}

export interface OptionsDepotGitHub {
  /** `proprietaire/depot`. */
  depot: string;
  exec?: RunCommand;
}

export class DepotGitHub implements DepotSauvegardes {
  private readonly depot: string;
  private readonly exec: RunCommand;

  constructor(options: OptionsDepotGitHub) {
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(options.depot)) {
      refus(`Nom de dépôt invalide : « ${options.depot} ».`);
    }
    this.depot = options.depot;
    this.exec = options.exec ?? executer;
  }

  private async gh(args: string[], opt: { stdoutFile?: string } = {}): Promise<string> {
    const r = await this.exec("gh", args, opt);
    if (!r.ok) refus(`gh a échoué : ${r.stderr.trim().slice(-300)}`, { args: args.slice(0, 4) });
    return r.stdout;
  }

  /** Visibilité lue À CHAQUE écriture ; illisible = refus. */
  private async exigerPrive(): Promise<void> {
    const r = await this.exec("gh", ["api", `repos/${this.depot}`], {});
    let prive: unknown;
    try {
      prive = (JSON.parse(r.stdout) as { private?: unknown }).private;
    } catch {
      prive = undefined;
    }
    if (!r.ok || prive === undefined) {
      refus("La visibilité du dépôt est illisible : la sauvegarde du livre n'est pas envoyée.");
    }
    if (prive !== true) refus(MESSAGE_DEPOT_PUBLIC);
  }

  private async exigerDepotLisible(): Promise<void> {
    const r = await this.exec("gh", ["api", `repos/${this.depot}`], {});
    if (!r.ok) {
      refus(
        `Le dépôt de sauvegardes ${this.depot} est illisible (${r.stderr.trim().slice(-200)}) : impossible de dire s'il existe une sauvegarde.`,
      );
    }
  }

  private tag(livre: string): string {
    verifierLivre(livre);
    return `livre-${livre}`;
  }

  /** Identifiant de la Release du livre ; la crée si `creer`. */
  private async release(livre: string, creer: boolean): Promise<number | undefined> {
    const tag = this.tag(livre);
    const lu = await this.exec("gh", ["api", `repos/${this.depot}/releases/tags/${tag}`], {});
    if (lu.ok) return (JSON.parse(lu.stdout) as { id: number }).id;
    if (!/404|Not Found/i.test(lu.stderr))
      refus(`Lecture de la Release impossible : ${lu.stderr.trim().slice(-300)}`);
    // 404 : soit la Release n'existe pas, soit le dépôt est introuvable ou inaccessible.
    // Dans le second cas « aucune sauvegarde » serait un mensonge : on vérifie le dépôt.
    await this.exigerDepotLisible();
    if (!creer) return undefined;
    const cree = await this.gh([
      "api",
      "-X",
      "POST",
      `repos/${this.depot}/releases`,
      "-f",
      `tag_name=${tag}`,
      "-f",
      `name=Sauvegardes du livre ${livre}`,
      "-f",
      "body=Sauvegardes automatiques. Ne pas publier.",
      "-F",
      "prerelease=true",
      "-F",
      "draft=false",
    ]);
    return (JSON.parse(cree) as { id: number }).id;
  }

  private async assets(id: number): Promise<PieceGitHub[]> {
    const tout: PieceGitHub[] = [];
    for (let page = 1; page < 50; page += 1) {
      const lot = JSON.parse(
        await this.gh([
          "api",
          `repos/${this.depot}/releases/${id}/assets?per_page=100&page=${page}`,
        ]),
      ) as typeof tout;
      tout.push(...lot);
      if (lot.length < 100) break;
    }
    // Une pièce encore en cours d'envoi (ou abandonnée) n'est pas une sauvegarde.
    return tout.filter((a) => a.state === "uploaded");
  }

  private async televerser(livre: string, fichier: string, nom: string): Promise<void> {
    const id = await this.release(livre, true);
    await this.gh([
      "api",
      "-X",
      "POST",
      `https://uploads.github.com/repos/${this.depot}/releases/${id}/assets?name=${encodeURIComponent(nom)}`,
      "-H",
      "Content-Type: application/octet-stream",
      "--input",
      fichier,
    ]);
  }

  async deposer(params: {
    livre: string;
    fichier: string;
    nom?: string;
  }): Promise<SauvegardeDeposee> {
    const nom = params.nom ?? basename(params.fichier);
    verifierNom(nom);
    const tailleOctets = await verifierTaille(params.fichier);
    await this.exigerPrive();
    await this.televerser(params.livre, params.fichier, nom);
    return { nom, tailleOctets, sha256: await sha256Fichier(params.fichier) };
  }

  async lister(livre: string): Promise<SauvegardeListee[]> {
    const id = await this.release(livre, false);
    if (id === undefined) return [];
    return (await this.assets(id))
      .filter((a) => NOM_SAUVEGARDE.test(a.name))
      .map((a) => ({
        nom: a.name,
        tailleOctets: a.size,
        creeLe: new Date(a.created_at),
        finale: a.name.startsWith("finale-"),
      }))
      .sort(plusRecentD);
  }

  private async retrouver(livre: string, nom: string): Promise<number> {
    const id = await this.release(livre, false);
    const asset =
      id === undefined ? undefined : (await this.assets(id)).find((a) => a.name === nom);
    if (!asset) refus(`Sauvegarde introuvable : ${nom}.`);
    return asset.id;
  }

  async telecharger(livre: string, nom: string, destination: string): Promise<void> {
    verifierNom(nom);
    const assetId = await this.retrouver(livre, nom);
    try {
      await this.gh(
        [
          "api",
          "-H",
          "Accept: application/octet-stream",
          `repos/${this.depot}/releases/assets/${assetId}`,
        ],
        { stdoutFile: destination },
      );
    } catch (erreur) {
      await rm(destination, { force: true });
      throw erreur;
    }
  }

  async supprimer(livre: string, nom: string): Promise<void> {
    verifierNom(nom);
    refuserSuppressionFinale(nom);
    await this.exigerPrive();
    const assetId = await this.retrouver(livre, nom);
    await this.gh(["api", "-X", "DELETE", `repos/${this.depot}/releases/assets/${assetId}`]);
  }

  /** Relecture fraîche : la pièce `nom` est-elle sur la Release du livre ? */
  private async pieceExiste(livre: string, nom: string): Promise<boolean> {
    const id = await this.release(livre, false);
    return id !== undefined && (await this.assets(id)).some((a) => a.name === nom);
  }

  async marquerOuverture(livre: string, sauvegarde: string, passage: number): Promise<void> {
    const nom = marqueOuverture(sauvegarde, passage);
    await this.exigerPrive();
    const scratch = await mkdtemp(join(tmpdir(), "bookforge-ouverture-"));
    try {
      const fichier = join(scratch, nom);
      await writeFile(fichier, `${JSON.stringify({ version: 1, livre, sauvegarde, passage })}\n`);
      try {
        await this.televerser(livre, fichier, nom);
      } catch (erreur) {
        // Commande rejouée après un arrêt brutal : si la marque est déjà là, c'est un succès.
        if (!(await this.pieceExiste(livre, nom))) throw erreur;
      }
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  async listerOuvertures(livre: string): Promise<Ouverture[]> {
    const id = await this.release(livre, false);
    if (id === undefined) return [];
    const pieces = await this.assets(id);
    const fermees = new Set<string>();
    const ouvertes: { sauvegarde: string; passage: number }[] = [];
    for (const piece of pieces) {
      const m = MARQUE.exec(piece.name);
      if (m === null) continue;
      const sauvegarde = `${m[3]}.tar.gz`;
      const passage = Number(m[2]);
      if (m[1] === "fermeture") fermees.add(`${passage}|${sauvegarde}`);
      else ouvertes.push({ sauvegarde, passage });
    }
    return ouvertes.map((o) => ({ ...o, fermee: fermees.has(`${o.passage}|${o.sauvegarde}`) }));
  }

  async fermerOuverture(livre: string, sauvegarde: string, passage: number): Promise<void> {
    const nom = marqueFermeture(sauvegarde, passage);
    const ouverture = marqueOuverture(sauvegarde, passage);
    await this.exigerPrive();
    if (!(await this.pieceExiste(livre, ouverture))) {
      refus(`Aucune ouverture du passage ${passage} sur ${sauvegarde} à fermer.`);
    }
    const scratch = await mkdtemp(join(tmpdir(), "bookforge-fermeture-"));
    try {
      const fichier = join(scratch, nom);
      await writeFile(fichier, `${JSON.stringify({ version: 1, livre, sauvegarde, passage })}\n`);
      try {
        await this.televerser(livre, fichier, nom);
      } catch (erreur) {
        // Fermeture rejouée après un arrêt brutal : si la marque est déjà là, c'est un succès.
        if (!(await this.pieceExiste(livre, nom))) throw erreur;
      }
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }
}
