/**
 * LES BROUILLONS DE « NOUVEAU LIVRE », gardés par `depot-local` (tâche 3.8d, point 7).
 * SERVEUR SEULEMENT. Un fichier JSON par brouillon, écriture atomique, copie précédente,
 * fichier illisible mis de côté sans jamais être écrasé : tout cela vient de `depot-local`.
 *
 * Contrôle de version : comme les fiches auteur, un enregistrement venu d'un onglet qui
 * connaît une version plus ancienne est REFUSÉ, et l'appelant garde ce que tu as tapé.
 */
import { randomBytes } from "node:crypto";
import {
  ecrireJson,
  identifiantValide,
  lireJson,
  listerIdentifiants,
  sousVerrou,
  supprimerOctets,
} from "../depot-local";
import { brouillonSchema, brouillonVide, type Brouillon } from "./brouillon";

const DOSSIER = "brouillons";

const reponsesSchema = brouillonSchema
  .omit({ schema: true, id: true, idCommande: true, version: true, creeLe: true, modifieLe: true })
  .partial()
  .strict();
export type Reponses = ReturnType<typeof reponsesSchema.parse>;

export type ResultatEnregistrement =
  | { ok: true; brouillon: Brouillon }
  | { ok: false; conflit: true; versionActuelle: number }
  | { ok: false; conflit: false; erreur: string };

const aleatoire = (prefixe: string): string => `${prefixe}-${randomBytes(6).toString("hex")}`;

export async function creerBrouillon(): Promise<Brouillon> {
  const b = brouillonVide(aleatoire("b"), new Date().toISOString(), aleatoire("c"));
  await ecrireJson(DOSSIER, b.id, brouillonSchema, b);
  return b;
}

export async function lireBrouillon(id: string): Promise<Brouillon | "absent" | "abime"> {
  if (!identifiantValide(id)) return "absent";
  try {
    const r = await lireJson(DOSSIER, id, brouillonSchema);
    if (r.etat === "ok") return r.valeur;
    return r.etat === "absent" ? "absent" : "abime";
  } catch {
    return "absent";
  }
}

export interface ListeBrouillons {
  brouillons: Brouillon[];
  /** Fichiers illisibles : mis de côté, jamais écrasés, à signaler. */
  abimes: { id: string; misDeCote: string | null }[];
}

export async function listerBrouillons(): Promise<ListeBrouillons> {
  const brouillons: Brouillon[] = [];
  const abimes: ListeBrouillons["abimes"] = [];
  for (const id of await listerIdentifiants(DOSSIER)) {
    const r = await lireJson(DOSSIER, id, brouillonSchema);
    if (r.etat === "ok") brouillons.push(r.valeur);
    else if (r.etat === "abime") abimes.push({ id, misDeCote: r.misDeCote });
  }
  brouillons.sort((a, b) => b.modifieLe.localeCompare(a.modifieLe));
  return { brouillons, abimes };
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
    const analyse = reponsesSchema.safeParse(reponses);
    if (!analyse.success) {
      return { ok: false, conflit: false, erreur: "Une réponse n'a pas le bon format." };
    }
    const actuel = await lireBrouillon(id);
    if (actuel === "absent") {
      return { ok: false, conflit: false, erreur: "Ce brouillon n'existe plus." };
    }
    if (actuel === "abime") {
      return { ok: false, conflit: false, erreur: "Ce brouillon est illisible." };
    }
    if (actuel.version !== versionConnue) {
      return { ok: false, conflit: true, versionActuelle: actuel.version };
    }
    const suivant: Brouillon = {
      ...actuel,
      ...analyse.data,
      version: actuel.version + 1,
      modifieLe: new Date().toISOString(),
    };
    await ecrireJson(DOSSIER, id, brouillonSchema, suivant);
    return { ok: true, brouillon: suivant };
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
