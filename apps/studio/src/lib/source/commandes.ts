/**
 * LES COMMANDES (règles 24 à 27). Une seule voie d'écriture, dans un ordre imposé :
 * `lireCommande` ; plafond et débit ; état relu EN LIGNE ; `commande.livre === etat.id` ;
 * `empreintePerimee` faux ; état général compatible ; journal ; envoi. Hors ligne : refus,
 * aucune file différée. Délai dépassé ou 5xx après l'envoi : « incertaine », jamais de
 * renvoi automatique.
 */
import { createHash, randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  empreintePerimee,
  identifiantSchema,
  lireCommande,
  type Commande,
  type EtatLivre,
} from "@bookforge/shared";
import type { ClientGithub } from "./client-github";
import { MAX_COMMANDE_CARACTERES, MAX_ETAT, REF_WORKFLOW, WORKFLOW } from "./constantes";
import { livreValide } from "./chemins";
import type { CodeErreur, Dependances, ResultatEnvoi } from "./types";

const DOUBLON_MS = 10 * 60_000;
const PAR_MINUTE = 10;
const PAR_HEURE = 30;

interface Trace {
  id: string;
  livre: string;
  type: string;
  contenu: string;
  creeLe: number;
  statut: "en_cours" | "envoyee" | "incertaine";
  passage?: number;
}

export interface DepsCommandes {
  d: Dependances;
  client: ClientGithub;
  iso(): string;
  lireLivre(
    livre: string,
    frais: boolean,
  ): Promise<
    | { ok: true; etat: EtatLivre; enLigne: boolean }
    | { ok: false; code: CodeErreur; message: string }
  >;
  refsFrais(): Promise<
    | { ok: true; enLigne: boolean; livres: string[] }
    | { ok: false; code: CodeErreur; message: string }
  >;
}

/** Identifiant créé par le SERVEUR à l'affichage du formulaire (règle 25). */
export function identifiantCommande(): string {
  return `cmd-${randomUUID()}`;
}

const refus = (raison: string): ResultatEnvoi => ({ statut: "refusee", raison });

/** JSON à clés triées : même commande = même empreinte, quel que soit l'ordre des champs. */
function canonique(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonique).join(",")}]`;
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonique(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

/** Les états généraux dans lesquels chaque type de commande a un sens (règle 24). */
function compatible(c: Commande, etat: EtatLivre): string | null {
  const g = etat.etat;
  switch (c.type) {
    case "accord":
      return g === "a_toi_de_jouer" ? null : "Le livre n'attend aucun accord pour le moment.";
    case "arreter":
      return g === "en_cours" || g === "a_toi_de_jouer" ? null : "Le livre n'est pas en cours.";
    case "reprendre":
      return ["arrete", "credits_epuises", "plafond_atteint", "en_panne"].includes(g)
        ? null
        : "Le livre n'est pas arrêté.";
    case "ajouter_langues":
    case "mettre_langue_a_jour":
    case "declarer_publication":
      return g === "termine" ? null : "Le livre français n'est pas terminé.";
    default:
      return g === "ancien" || g === "brouillon"
        ? "Le livre n'est dans aucun état qui accepte cette demande."
        : null;
  }
}

export function creerCommandes(o: DepsCommandes) {
  const dossier = join(o.d.dossier, "commandes");
  const enCours = new Set<string>();
  let envois: number[] = [];

  const fichier = (id: string) => join(dossier, `${id}.json`);
  async function lireTrace(id: string): Promise<Trace | null> {
    try {
      const t = JSON.parse(await readFile(fichier(id), "utf8")) as Trace;
      return typeof t.id === "string" && typeof t.livre === "string" ? t : null;
    } catch {
      return null;
    }
  }
  async function toutesTraces(): Promise<Trace[]> {
    try {
      const noms = (await readdir(dossier)).filter((n) => n.endsWith(".json"));
      const l = await Promise.all(noms.map((n) => lireTrace(n.slice(0, -5))));
      return l.filter((t): t is Trace => t !== null);
    } catch {
      return [];
    }
  }
  /** Journal : date, identifiant, type, livre, résultat. Jamais le contenu ni un secret. */
  async function journal(ligne: Record<string, string>): Promise<void> {
    try {
      await mkdir(o.d.dossier, { recursive: true });
      await appendFile(join(o.d.dossier, "journal.log"), `${JSON.stringify(ligne)}\n`);
    } catch {
      // Le journal ne bloque jamais.
    }
  }
  const connu = (t: Trace): ResultatEnvoi =>
    t.statut === "incertaine"
      ? { statut: "incertaine", id: t.id }
      : {
          statut: "deja_envoyee",
          id: t.id,
          ...(t.passage === undefined ? {} : { passage: t.passage }),
        };

  function estLancerTropLong(brut: unknown): boolean {
    try {
      return (
        typeof brut === "object" &&
        brut !== null &&
        (brut as { type?: unknown }).type === "lancer" &&
        JSON.stringify(brut).length > MAX_COMMANDE_CARACTERES
      );
    } catch {
      return false;
    }
  }

  async function envoyer(brut: unknown): Promise<ResultatEnvoi> {
    // 1. lireCommande
    const commande = lireCommande(brut);
    if (commande === null) {
      // Le schéma partagé refuse aussi une commande « lancer » trop longue : on garde la phrase précise.
      return refus(
        estLancerTropLong(brut)
          ? "Commande trop longue : raccourcis tes histoires."
          : "Commande invalide.",
      );
    }
    if (commande.type === "changer_reglages") {
      return refus("Les réglages ne passent pas par GitHub.");
    }
    const id = commande.id;
    const livre = commande.livre;
    if (!livreValide(livre)) return refus("Commande invalide.");

    // Déjà connue : on rend le résultat connu, sans rien renvoyer (règle 25).
    const dejaId = await lireTrace(id);
    if (dejaId !== null) return connu(dejaId);

    // 2. plafond et débit
    const texte = JSON.stringify(commande);
    if (texte.length > MAX_COMMANDE_CARACTERES) {
      return refus("Commande trop longue : raccourcis tes histoires.");
    }
    const t0 = o.d.maintenant();
    envois = envois.filter((x) => t0 - x < 3_600_000);
    if (envois.filter((x) => t0 - x < 60_000).length >= PAR_MINUTE || envois.length >= PAR_HEURE) {
      return refus("Trop de commandes envoyées : attends un peu.");
    }
    if (enCours.has(livre)) return refus("Un envoi est déjà en cours pour ce livre.");
    enCours.add(livre);
    try {
      // 3. état relu EN LIGNE, jamais le cache
      let etat: EtatLivre | null = null;
      if (commande.type === "lancer") {
        const refs = await o.refsFrais();
        if (!refs.ok) return refus(refs.message);
        if (!refs.enLigne) return refus("GitHub est injoignable : la commande n'est pas envoyée.");
        if (refs.livres.includes(livre)) return refus("Ce livre existe déjà : lancement refusé.");
      } else {
        const l = await o.lireLivre(livre, true);
        if (!l.ok) return refus(l.message);
        if (!l.enLigne) return refus("GitHub est injoignable : la commande n'est pas envoyée.");
        etat = l.etat;
      }
      // 4. même livre, texte lu encore actuel, état général compatible
      if (etat !== null) {
        if (commande.livre !== etat.id) return refus("Cette commande vise un autre livre.");
        if (empreintePerimee(commande, etat)) {
          return refus("Le texte a changé depuis ta lecture : relis-le puis recommence.");
        }
        const incompat = compatible(commande, etat);
        if (incompat !== null) return refus(incompat);
      }
      const contenu = createHash("sha256")
        .update(canonique({ ...commande, id: undefined }))
        .digest("hex");
      const anciennes = await toutesTraces();
      if (
        commande.type === "lancer" &&
        anciennes.some((t) => t.livre === livre && t.type === "lancer")
      ) {
        return refus("Ce livre a déjà été lancé.");
      }
      const doublon = anciennes.find(
        (t) => t.livre === livre && t.contenu === contenu && t.creeLe > t0 - DOUBLON_MS,
      );
      if (doublon !== undefined)
        return connu(doublon.statut === "incertaine" ? doublon : { ...doublon, statut: "envoyee" });

      // 5. journal, puis réservation atomique de l'identifiant (`wx`) AVANT l'envoi
      await journal({ le: o.iso(), id, type: commande.type, livre, etape: "envoi" });
      const trace: Trace = {
        id,
        livre,
        type: commande.type,
        contenu,
        creeLe: t0,
        statut: "en_cours",
      };
      try {
        await mkdir(dossier, { recursive: true });
        await writeFile(fichier(id), JSON.stringify(trace), { flag: "wx" });
      } catch {
        const l = await lireTrace(id);
        return l !== null ? connu(l) : refus("Envoi impossible pour le moment.");
      }
      envois.push(t0);

      // 6. envoi — corps `{ref, inputs:{commande}}` ; 204 attendu
      const r = await o.client.envoyerEcriture({
        chemin: `/actions/workflows/${WORKFLOW}/dispatches`,
        corps: JSON.stringify({ ref: REF_WORKFLOW, inputs: { commande: texte } }),
        max: MAX_ETAT,
        aussi: [204],
      });
      if (r.ok) {
        const fin: Trace = { ...trace, statut: "envoyee" };
        await writeFile(fichier(id), JSON.stringify(fin)).catch(() => undefined);
        await journal({ le: o.iso(), id, type: commande.type, livre, etape: "envoyee" });
        return { statut: "envoyee", id };
      }
      if (r.code === "hors_ligne") {
        // Délai dépassé ou 5xx : on ne sait pas si GitHub l'a reçue. Jamais de renvoi.
        const fin: Trace = { ...trace, statut: "incertaine" };
        await writeFile(fichier(id), JSON.stringify(fin)).catch(() => undefined);
        await journal({ le: o.iso(), id, type: commande.type, livre, etape: "incertaine" });
        return { statut: "incertaine", id };
      }
      // Refus net de GitHub : rien n'est parti, l'identifiant redevient utilisable.
      await rm(fichier(id), { force: true });
      await journal({ le: o.iso(), id, type: commande.type, livre, etape: `refus_${r.code}` });
      return refus(r.message);
    } finally {
      enCours.delete(livre);
    }
  }

  /** « Vérifier » : cherche l'identifiant dans le nom des passages (règle 26). */
  async function verifierEnvoi(id: string): Promise<ResultatEnvoi> {
    if (!identifiantSchema.safeParse(id).success) return refus("Identifiant invalide.");
    const trace = await lireTrace(id);
    if (trace === null) return refus("Commande inconnue.");
    const r = await o.client.lire({
      chemin: `/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&per_page=50`,
      max: MAX_ETAT,
    });
    if (!r.ok) {
      return trace.statut === "incertaine" ? { statut: "incertaine", id } : connu(trace);
    }
    let passages: Array<{ run_number?: unknown; name?: unknown; display_title?: unknown }> = [];
    try {
      const j = JSON.parse(new TextDecoder().decode(r.reponse.octets)) as {
        workflow_runs?: unknown;
      };
      if (Array.isArray(j.workflow_runs)) passages = j.workflow_runs as typeof passages;
    } catch {
      return trace.statut === "incertaine" ? { statut: "incertaine", id } : connu(trace);
    }
    const trouve = passages.find(
      (p) =>
        (typeof p.display_title === "string" && p.display_title.includes(id)) ||
        (typeof p.name === "string" && p.name.includes(id)),
    );
    if (trouve === undefined)
      return trace.statut === "incertaine" ? { statut: "incertaine", id } : connu(trace);
    const passage = typeof trouve.run_number === "number" ? trouve.run_number : undefined;
    await writeFile(
      fichier(id),
      JSON.stringify({
        ...trace,
        statut: "envoyee",
        ...(passage === undefined ? {} : { passage }),
      }),
    ).catch(() => undefined);
    return { statut: "envoyee", id, ...(passage === undefined ? {} : { passage }) };
  }

  return { envoyer, verifierEnvoi };
}
