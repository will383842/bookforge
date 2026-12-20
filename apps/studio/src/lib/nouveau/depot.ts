/**
 * LES BROUILLONS DE « NOUVEAU LIVRE », gardés par `depot-local` (tâche 3.8d, point 7).
 * SERVEUR SEULEMENT. Un fichier JSON par brouillon, écriture atomique, copie précédente,
 * fichier illisible mis de côté sans jamais être écrasé : tout cela vient de `depot-local`.
 *
 * Contrôle de version : comme les fiches auteur, un enregistrement venu d'un onglet qui
 * connaît une version plus ancienne est REFUSÉ, et l'appelant garde ce que tu as tapé.
 */
import { randomBytes } from "node:crypto";
import type { z } from "zod";
import {
  ecrireJson,
  identifiantValide,
  lireJson,
  listerAbimes,
  listerIdentifiants,
  sousVerrou,
  supprimerOctets,
} from "../depot-local";
import { lireReglages } from "../reglages-console/reglages";
import {
  brouillonSchema,
  brouillonVide,
  migrerBrouillon,
  type Brouillon,
  type DefautsBrouillon,
} from "./brouillon";

const DOSSIER = "brouillons";

const reponsesSchema = brouillonSchema
  .omit({ schema: true, id: true, idCommande: true, version: true, creeLe: true, modifieLe: true })
  .partial()
  .strict();
export type Reponses = ReturnType<typeof reponsesSchema.parse>;

/** Réponses refusées : nom du champ → phrase qui dit pourquoi. Les autres sont enregistrées. */
export type Refus = Record<string, string>;

export type ResultatEnregistrement =
  | { ok: true; brouillon: Brouillon; refus: Refus }
  | { ok: false; conflit: true; versionActuelle: number }
  | { ok: false; conflit: false; erreur: string; refus?: Refus };

const NOMS_CHAMPS: Record<string, string> = {
  etape: "Question en cours",
  titre: "Titre",
  sousTitre: "Sous-titre",
  auteurId: "Fiche auteur",
  auteurNom: "Nom de l'auteur",
  sujet: "Sujet",
  lecteur: "Lecteur",
  promesse: "Promesse",
  typeCle: "Type de livre",
  styleCle: "Style",
  styleModele: "Livre modèle",
  histoires: "Histoires",
  axion: "Axion-IA.com",
  longueur: "Longueur",
  formatPapier: "Taille du papier",
  paiement: "Paiement",
  plafondCentimes: "Plafond",
};

/** Sépare les réponses acceptées de celles qui sont refusées, champ par champ. */
function trierReponses(reponses: unknown): { bonnes: Record<string, unknown>; refus: Refus } {
  const bonnes: Record<string, unknown> = {};
  const refus: Refus = {};
  if (typeof reponses !== "object" || reponses === null || Array.isArray(reponses)) {
    return { bonnes, refus: { reponses: "Les réponses envoyées n'ont pas le bon format." } };
  }
  const champs = reponsesSchema.shape as Record<string, z.ZodType>;
  for (const [cle, valeur] of Object.entries(reponses)) {
    const schema = Object.hasOwn(champs, cle) ? champs[cle] : undefined;
    const nom = NOMS_CHAMPS[cle] ?? cle;
    if (schema === undefined) {
      refus[cle] = `${nom} : ce champ n'existe pas, il n'a pas été enregistré.`;
    } else if (!schema.safeParse(valeur).success) {
      refus[cle] =
        `${nom} : cette valeur n'a pas été enregistrée (trop longue ou hors limites). ` +
        "Corrige-la ; tes autres réponses, elles, sont enregistrées.";
    } else {
      bonnes[cle] = valeur;
    }
  }
  return { bonnes, refus };
}

const aleatoire = (prefixe: string): string => `${prefixe}-${randomBytes(6).toString("hex")}`;

export const AVIS_REGLAGES_ILLISIBLES =
  "Tes réglages n'ont pas pu être lus. Ce livre commence avec les valeurs habituelles : vérifie le plafond, le papier et l'auteur.";

/**
 * Les valeurs de départ lues dans les Réglages, côté serveur. Réglages absents : les valeurs
 * actuelles. Illisibles : idem, et `lisibles: false` pour que l'écran le dise.
 * Il n'existe pas de réglage « nombre de mots » : la longueur reste celle par défaut.
 */
async function defautsDesReglages(): Promise<{ defauts: DefautsBrouillon; lisibles: boolean }> {
  try {
    const r = await lireReglages();
    if (r.etat === "abime") return { defauts: {}, lisibles: false };
    if (r.etat === "defaut") return { defauts: {}, lisibles: true };
    const v = r.valeur;
    const defauts: DefautsBrouillon = {
      formatPapier: v.papier,
      paiement: v.paiement,
      plafondCentimes: v.plafondCentimes,
    };
    if (v.auteurId !== null) defauts.auteurId = v.auteurId;
    if (v.auteurNom !== "") defauts.auteurNom = v.auteurNom;
    return { defauts, lisibles: true };
  } catch {
    return { defauts: {}, lisibles: false };
  }
}

/** Crée un brouillon avec les réglages en valeurs de départ ; `avis` dit si les réglages sont illisibles. */
export async function creerBrouillonAvecAvis(): Promise<{
  brouillon: Brouillon;
  avis: string | null;
}> {
  const { defauts, lisibles } = await defautsDesReglages();
  const b = brouillonVide(aleatoire("b"), new Date().toISOString(), aleatoire("c"), defauts);
  await ecrireJson(DOSSIER, b.id, brouillonSchema, b);
  return { brouillon: b, avis: lisibles ? null : AVIS_REGLAGES_ILLISIBLES };
}

export async function creerBrouillon(): Promise<Brouillon> {
  return (await creerBrouillonAvecAvis()).brouillon;
}

/**
 * « absent » : le fichier n'existe pas. « abime » : il existe mais son contenu est faux (mis
 * de côté). « indisponible » : le disque n'a pas répondu pour l'instant, ce qui ne dit RIEN
 * du brouillon : il faut réessayer, jamais annoncer qu'il a disparu.
 */
export async function lireBrouillon(
  id: string,
): Promise<Brouillon | "absent" | "abime" | "indisponible"> {
  if (!identifiantValide(id)) return "absent";
  try {
    const r = await lireJson(DOSSIER, id, brouillonSchema);
    if (r.etat === "ok") return migrerBrouillon(r.valeur);
    if (r.etat === "absent") return "absent";
    return r.etat === "illisible" ? "indisponible" : "abime";
  } catch {
    return "indisponible";
  }
}

export interface ListeBrouillons {
  brouillons: Brouillon[];
  /** Fichiers illisibles : mis de côté, jamais écrasés, à signaler. */
  abimes: { id: string; misDeCote: string | null }[];
  /** Lecture impossible pour le moment : rien n'est perdu, il faut réessayer. À signaler aussi. */
  indisponibles: string[];
}

export async function listerBrouillons(): Promise<ListeBrouillons> {
  const brouillons: Brouillon[] = [];
  const abimes: ListeBrouillons["abimes"] = [];
  const indisponibles: string[] = [];
  for (const id of await listerIdentifiants(DOSSIER)) {
    const r = await lireJson(DOSSIER, id, brouillonSchema);
    if (r.etat === "ok") brouillons.push(migrerBrouillon(r.valeur));
    else if (r.etat === "illisible") indisponibles.push(id);
    else if (r.etat === "abime" && r.misDeCote === null) abimes.push({ id, misDeCote: null });
  }
  // Ceux mis de côté (à l'instant ou plus tôt) restent signalés à chaque chargement.
  abimes.push(...(await listerAbimes(DOSSIER)));
  brouillons.sort((a, b) => b.modifieLe.localeCompare(a.modifieLe));
  return { brouillons, abimes, indisponibles };
}

/**
 * Enregistre quelques réponses. `reponses` est validé : champ inconnu ou valeur du mauvais
 * type = refus. L'identifiant de la commande, la date de création et la version ne peuvent
 * PAS être changés d'ici.
 */
export function enregistrerReponses(
  id: string,
  versionConnue: number,
  reponses: unknown,
): Promise<ResultatEnregistrement> {
  if (!identifiantValide(id)) {
    return Promise.resolve({ ok: false, conflit: false, erreur: "Brouillon introuvable." });
  }
  return sousVerrou(`${DOSSIER}/${id}`, async (): Promise<ResultatEnregistrement> => {
    const { bonnes, refus } = trierReponses(reponses);
    const actuel = await lireBrouillon(id);
    if (actuel === "indisponible") {
      return {
        ok: false,
        conflit: false,
        erreur: "Le disque ne répond pas pour l'instant. Ton texte est gardé à l'écran : réessaie.",
      };
    }
    if (actuel === "absent") {
      return { ok: false, conflit: false, erreur: "Ce brouillon n'existe plus." };
    }
    if (actuel === "abime") {
      return { ok: false, conflit: false, erreur: "Ce brouillon est illisible." };
    }
    if (actuel.version !== versionConnue) {
      return { ok: false, conflit: true, versionActuelle: actuel.version };
    }
    const nomsRefus = Object.values(refus);
    if (Object.keys(bonnes).length === 0 && nomsRefus.length > 0) {
      return { ok: false, conflit: false, erreur: nomsRefus.join(" "), refus };
    }
    const suivant: Brouillon = {
      ...actuel,
      ...(bonnes as Partial<Brouillon>),
      version: actuel.version + 1,
      modifieLe: new Date().toISOString(),
    };
    await ecrireJson(DOSSIER, id, brouillonSchema, suivant);
    return { ok: true, brouillon: suivant, refus };
  });
}

/** Supprime un brouillon (et sa copie précédente). Vrai s'il existait. */
export async function supprimerBrouillon(id: string): Promise<boolean> {
  if (!identifiantValide(id)) return false;
  return sousVerrou(`${DOSSIER}/${id}`, async () => {
    if ((await lireBrouillon(id)) === "absent") return false;
    await supprimerOctets(DOSSIER, id, ".json");
    await supprimerOctets(DOSSIER, id, ".bak");
    return true;
  });
}
