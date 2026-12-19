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
import { empreintePerimee, lireCommande, type Commande, type EtatLivre } from "@bookforge/shared";
import type { ClientGithub } from "./client-github";
import {
  MAX_COMMANDE_CARACTERES,
  MAX_ETAT,
  REF_WORKFLOW,
  RESERVE_ARRETS_HEURE,
  WORKFLOW,
} from "./constantes";
import { livreValide } from "./chemins";
import type { CodeErreur, Dependances, ResultatEnvoi } from "./types";

const DOUBLON_MS = 10 * 60_000;
const PAR_MINUTE = 10;
const PAR_HEURE = 30;

/** Seule forme d'identifiant de commande acceptée : `cmd-<uuid>` (point 10). */
const ID_COMMANDE = /^cmd-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const idCommandeValide = (id: unknown): id is string =>
  typeof id === "string" && ID_COMMANDE.test(id);

const SUFFIXE_ARRET =
  " Si rien ne marche, arrête le passage depuis GitHub (onglet Actions, « Cancel workflow »).";

type StatutTrace = "en_cours" | "envoyee" | "incertaine";
interface Trace {
  id: string;
  livre: string;
  type: string;
  contenu: string;
  creeLe: number;
  /** Rang d'écriture : départage deux traces de la même milliseconde. */
  seq?: number;
  statut: StatutTrace;
  passage?: number;
}

export interface DepsCommandes {
  d: Dependances;
  client: ClientGithub;
  iso(): string;
  lireLivre(
    livre: string,
    frais: boolean,
    reserve?: boolean,
  ): Promise<
    | { ok: true; etat: EtatLivre; enLigne: boolean; alerte?: CodeErreur }
    | { ok: false; code: CodeErreur; message: string }
  >;
  refsFrais(
    reserve?: boolean,
  ): Promise<
    | { ok: true; enLigne: boolean; alerte?: CodeErreur; livres: string[] }
    | { ok: false; code: CodeErreur; message: string }
  >;
  /** La branche EXACTE du livre (en plus de la liste) : la liste peut être tronquée. */
  brancheExiste(
    livre: string,
  ): Promise<{ ok: true; existe: boolean } | { ok: false; code: CodeErreur; message: string }>;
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
  /** Envois en vol : un second clic avec le même identifiant reçoit le résultat du premier. */
  const enVol = new Map<string, Promise<ResultatEnvoi>>();

  const fichier = (id: string) => join(dossier, `${id}.json`);
  const estTrace = (t: unknown): t is Trace => {
    const x = t as Record<string, unknown> | null;
    return (
      typeof x === "object" &&
      x !== null &&
      idCommandeValide(x.id) &&
      typeof x.livre === "string" &&
      typeof x.type === "string" &&
      typeof x.contenu === "string" &&
      typeof x.creeLe === "number" &&
      Number.isFinite(x.creeLe) &&
      (x.statut === "en_cours" || x.statut === "envoyee" || x.statut === "incertaine")
    );
  };
  /** Une trace « en_cours » que personne ne mène dans CE processus : arrêt brutal → incertaine. */
  async function lireTrace(id: string): Promise<Trace | null> {
    try {
      const t: unknown = JSON.parse(await readFile(fichier(id), "utf8"));
      if (!estTrace(t)) return null;
      return t.statut === "en_cours" && !enVol.has(t.id) ? { ...t, statut: "incertaine" } : t;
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
  const ecrireTrace = (t: Trace) =>
    writeFile(fichier(t.id), JSON.stringify(t)).catch(() => undefined);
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
    t.statut === "envoyee"
      ? {
          statut: "deja_envoyee",
          id: t.id,
          ...(t.passage === undefined ? {} : { passage: t.passage }),
        }
      : { statut: "incertaine", id: t.id };

  /** Phrase juste selon la cause : limite atteinte ou vraiment injoignable. */
  const injoignable = (alerte: CodeErreur | undefined): string =>
    alerte === "limite_atteinte"
      ? "Limite GitHub atteinte : la commande n'est pas envoyée, réessaie plus tard."
      : "GitHub est injoignable : la commande n'est pas envoyée.";

  /** Cherche l'identifiant dans les passages : titre égal à l'identifiant, mot pour mot. */
  async function chercherPassage(
    id: string,
    reserve = false,
  ): Promise<{ ok: false } | { ok: true; passage: number | null; trouve: boolean }> {
    const r = await o.client.lire({
      chemin: `/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&per_page=50`,
      max: MAX_ETAT,
      reserve,
    });
    if (!r.ok) return { ok: false };
    let passages: unknown[] = [];
    try {
      const j = JSON.parse(new TextDecoder().decode(r.reponse.octets)) as {
        workflow_runs?: unknown;
      } | null;
      if (Array.isArray(j?.workflow_runs)) passages = j.workflow_runs as unknown[];
    } catch {
      return { ok: false };
    }
    for (const brut of passages) {
      const p = brut as { run_number?: unknown; name?: unknown; display_title?: unknown } | null;
      if (typeof p !== "object" || p === null) continue;
      const titres = [p.display_title, p.name].filter((x): x is string => typeof x === "string");
      if (titres.some((t) => t.split(/\s+/).includes(id))) {
        return {
          ok: true,
          trouve: true,
          passage: typeof p.run_number === "number" ? p.run_number : null,
        };
      }
    }
    return { ok: true, trouve: false, passage: null };
  }

  function envoyer(brut: unknown, renvoi = false): Promise<ResultatEnvoi> {
    // Un lancement trop long reçoit sa phrase précise (le contrat le refuse sans dire pourquoi).
    if ((brut as { type?: unknown } | null)?.type === "lancer") {
      let n = 0;
      try {
        n = JSON.stringify(brut).length;
      } catch {
        n = 0;
      }
      if (n > MAX_COMMANDE_CARACTERES) {
        return Promise.resolve(refus("Commande trop longue : raccourcis tes histoires."));
      }
    }
    // 1. lireCommande
    const commande = lireCommande(brut);
    if (commande === null) return Promise.resolve(refus("Commande invalide."));
    if (commande.type === "changer_reglages") {
      return Promise.resolve(refus("Les réglages ne passent pas par GitHub."));
    }
    if (!idCommandeValide(commande.id)) {
      return Promise.resolve(refus("Identifiant de commande invalide."));
    }
    const deja = enVol.get(commande.id);
    if (deja !== undefined) return deja;
    const p = envoyerInterne(commande, renvoi).finally(() => enVol.delete(commande.id));
    enVol.set(commande.id, p);
    return p;
  }

  async function envoyerInterne(
    commande: Exclude<Commande, { type: "changer_reglages" }>,
    renvoi: boolean,
  ): Promise<ResultatEnvoi> {
    const id = commande.id;
    const livre = commande.livre;
    const arret = commande.type === "arreter";
    /** Refus « panne » : pour un arrêt, on dit comment arrêter à la main. */
    const panne = (raison: string): ResultatEnvoi => refus(arret ? raison + SUFFIXE_ARRET : raison);
    if (!livreValide(livre)) return refus("Commande invalide.");

    // Déjà connue : on rend le résultat connu, sans rien renvoyer (règle 25).
    const dejaId = await lireTrace(id);
    if (renvoi) {
      if (dejaId === null || dejaId.statut !== "incertaine" || dejaId.livre !== livre) {
        return refus("Cette commande n'est pas « incertaine » : il n'y a rien à renvoyer.");
      }
    } else if (dejaId !== null) {
      return connu(dejaId);
    }

    // 2. plafond et débit — comptés sur les traces du DISQUE (survit à un redémarrage)
    const texte = JSON.stringify(commande);
    if (texte.length > MAX_COMMANDE_CARACTERES) {
      return refus("Commande trop longue : raccourcis tes histoires.");
    }
    const t0 = o.d.maintenant();
    const anciennes = (await toutesTraces()).filter((t) => t.id !== id);
    if (arret) {
      // Marge réservée : hors plafond de commandes, avec son propre petit plafond.
      const recents = anciennes.filter((t) => t.type === "arreter" && t0 - t.creeLe < 3_600_000);
      if (recents.length >= RESERVE_ARRETS_HEURE) {
        return panne("Trop d'arrêts envoyés en une heure.");
      }
    } else {
      const heure = anciennes.filter((t) => t.type !== "arreter" && t0 - t.creeLe < 3_600_000);
      const minute = heure.filter((t) => t0 - t.creeLe < 60_000);
      if (minute.length >= PAR_MINUTE || heure.length >= PAR_HEURE) {
        return refus("Trop de commandes envoyées : attends un peu.");
      }
    }
    if (enCours.has(livre)) return refus("Un envoi est déjà en cours pour ce livre.");
    enCours.add(livre);
    try {
      // 3. état relu EN LIGNE, jamais le cache
      let etat: EtatLivre | null = null;
      if (commande.type === "lancer") {
        const refs = await o.refsFrais(arret);
        if (!refs.ok) return refus(refs.message);
        if (!refs.enLigne) return refus(injoignable(refs.alerte));
        if (refs.livres.includes(livre)) return refus("Ce livre existe déjà : lancement refusé.");
        // La liste a pu être tronquée : on interroge aussi la branche exacte du livre.
        const b = await o.brancheExiste(livre);
        if (!b.ok) return refus(b.message);
        if (b.existe) return refus("Ce livre existe déjà : lancement refusé.");
      } else {
        const l = await o.lireLivre(livre, true, arret);
        if (!l.ok) return panne(l.message);
        if (!l.enLigne) return panne(injoignable(l.alerte));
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
      const duLivre = anciennes
        .filter((t) => t.livre === livre)
        .sort((a, b) => b.creeLe - a.creeLe || (b.seq ?? 0) - (a.seq ?? 0));
      if (commande.type === "lancer") {
        const lance = duLivre.find((t) => t.type === "lancer");
        if (lance?.statut === "envoyee") return refus("Ce livre a déjà été lancé.");
        if (lance !== undefined && !renvoi) {
          return refus(
            "Un lancement de ce livre est « incertain » : vérifie, puis utilise « renvoyer » si rien n'est parti.",
          );
        }
      }
      // Une commande identique « incertaine » bloque tout NOUVEL identifiant, sans limite de temps.
      if (!renvoi && duLivre.some((t) => t.statut === "incertaine" && t.contenu === contenu)) {
        return refus(
          "Une commande identique est « incertaine » : vérifie son envoi, ou utilise « renvoyer ».",
        );
      }
      // Doublon : seule la DERNIÈRE commande envoyée compte (arrêter, reprendre, arrêter = 3 envois).
      const derniere = duLivre[0];
      if (
        !renvoi &&
        derniere !== undefined &&
        derniere.statut === "envoyee" &&
        derniere.contenu === contenu &&
        derniere.creeLe > t0 - DOUBLON_MS
      ) {
        return connu(derniere);
      }

      // « Renvoyer » : seulement après une vérification FRAÎCHE qui ne trouve aucun passage.
      if (renvoi) {
        const v = await chercherPassage(id, arret);
        if (!v.ok) {
          return panne("Impossible de vérifier l'envoi pour le moment : rien n'est renvoyé.");
        }
        if (v.trouve) {
          const ancienne = dejaId as Trace;
          await ecrireTrace({
            ...ancienne,
            statut: "envoyee",
            ...(v.passage === null ? {} : { passage: v.passage }),
          });
          return { statut: "envoyee", id, ...(v.passage === null ? {} : { passage: v.passage }) };
        }
      }

      // 5. journal, puis réservation atomique de l'identifiant (`wx`) AVANT l'envoi
      await journal({
        le: o.iso(),
        id,
        type: commande.type,
        livre,
        etape: renvoi ? "renvoi" : "envoi",
      });
      const trace: Trace = {
        id,
        livre,
        type: commande.type,
        contenu,
        creeLe: t0,
        seq: Math.max(0, ...anciennes.map((t) => t.seq ?? 0)) + 1,
        statut: "en_cours",
      };
      try {
        await mkdir(dossier, { recursive: true });
        await writeFile(fichier(id), JSON.stringify(trace), { flag: renvoi ? "w" : "wx" });
      } catch {
        const l = await lireTrace(id);
        return l !== null ? connu(l) : refus("Envoi impossible pour le moment.");
      }

      // 6. envoi — corps `{ref, inputs:{commande}}` ; 204 attendu
      const r = await o.client.envoyerEcriture({
        chemin: `/actions/workflows/${WORKFLOW}/dispatches`,
        corps: JSON.stringify({ ref: REF_WORKFLOW, inputs: { commande: texte } }),
        max: MAX_ETAT,
        aussi: [204],
        reserve: arret,
      });
      if (r.ok) {
        await ecrireTrace({ ...trace, statut: "envoyee" });
        await journal({ le: o.iso(), id, type: commande.type, livre, etape: "envoyee" });
        return { statut: "envoyee", id };
      }
      if (r.code === "hors_ligne") {
        // Délai dépassé ou 5xx : on ne sait pas si GitHub l'a reçue. Jamais de renvoi automatique.
        await ecrireTrace({ ...trace, statut: "incertaine" });
        await journal({ le: o.iso(), id, type: commande.type, livre, etape: "incertaine" });
        return { statut: "incertaine", id };
      }
      // Refus net de GitHub : rien n'est parti. Un renvoi garde sa trace « incertaine ».
      if (renvoi) await ecrireTrace({ ...trace, statut: "incertaine" });
      else await rm(fichier(id), { force: true });
      await journal({ le: o.iso(), id, type: commande.type, livre, etape: `refus_${r.code}` });
      return panne(r.message);
    } finally {
      enCours.delete(livre);
    }
  }

  /** « Vérifier » : cherche l'identifiant dans le titre des passages (règle 26). */
  async function verifierEnvoi(id: string): Promise<ResultatEnvoi> {
    if (!idCommandeValide(id)) return refus("Identifiant invalide.");
    const trace = await lireTrace(id);
    if (trace === null) return refus("Commande inconnue.");
    const v = await chercherPassage(id, trace.type === "arreter");
    if (!v.ok || !v.trouve) return connu(trace);
    await ecrireTrace({
      ...trace,
      statut: "envoyee",
      ...(v.passage === null ? {} : { passage: v.passage }),
    });
    return { statut: "envoyee", id, ...(v.passage === null ? {} : { passage: v.passage }) };
  }

  return {
    envoyer: (c: unknown) => envoyer(c),
    renvoyer: (c: unknown) => envoyer(c, true),
    verifierEnvoi,
  };
}
