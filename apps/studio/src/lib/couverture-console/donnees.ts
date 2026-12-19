import "server-only";
import { identifiantSchema, type EtatLivre } from "@bookforge/shared";
import { source } from "../source";
import { sourceConsole } from "../livres/serveur";
import { fusionnerIssuesDeTest } from "./issues-test";
import type { CodeErreur } from "../source/types";
import { lireCotesDemande } from "./cotes-demande";
import type { Cotes } from "./controle-image";
import { DEMANDE_EXEMPLE } from "./exemples-ecran";
import { modeExemples } from "./mode-exemples";
import { estAncienLivre } from "./origine";

/**
 * Lecture des données des écrans Schémas et Couverture. Les données GitHub ne passent que
 * par `SourceLivres` (`lib/source/`), côté serveur. Aucune erreur brute n'en sort : seulement
 * un code fermé et une phrase française de la source.
 */
export type LectureLivre =
  | {
      statut: "ok";
      etat: EtatLivre;
      lueLe: string | null;
      depuisCache: boolean;
      horsLigne: boolean;
    }
  | { statut: "ancien" }
  | { statut: "erreur"; code: CodeErreur | "identifiant"; message: string };

export async function chargerEtat(id: string): Promise<LectureLivre> {
  if (estAncienLivre(id)) return { statut: "ancien" };
  if (!identifiantSchema.safeParse(id).success) {
    return { statut: "erreur", code: "identifiant", message: "Ce livre n'existe pas." };
  }
  // Mode exemples : l'UNIQUE source factice de la console (`lib/source-exemples/`, 3.8e), pour
  // que les commandes reçues soient celles que le test relit. Aucune seconde source.
  const lue = modeExemples() ? await sourceConsole().lireLivre(id) : await source().lireLivre(id);
  if (!lue.ok) return { statut: "erreur", code: lue.code, message: lue.message };
  return {
    statut: "ok",
    etat: modeExemples() ? fusionnerIssuesDeTest(lue.valeur) : lue.valeur,
    lueLe: modeExemples() ? null : lue.lueLe,
    depuisCache: lue.depuisCache,
    horsLigne: lue.alerte === "hors_ligne",
  };
}

export type LectureDemande =
  | { statut: "ok"; texte: string; cotes: Cotes | null }
  | { statut: "absente" }
  | { statut: "erreur"; message: string };

/** Le texte de la demande d'image, tel que le moteur l'a écrit (copié sans modification). */
export async function chargerDemande(etat: EtatLivre): Promise<LectureDemande> {
  if (etat.demandeImage === null) return { statut: "absente" };
  if (modeExemples()) {
    return { statut: "ok", texte: DEMANDE_EXEMPLE, cotes: lireCotesDemande(DEMANDE_EXEMPLE) };
  }
  const r = await source().lireTexte(etat.id, { nature: "demande_image", cle: "demande" });
  if (!r.ok) return { statut: "erreur", message: r.message };
  return { statut: "ok", texte: r.valeur.texte, cotes: lireCotesDemande(r.valeur.texte) };
}

/** L'adresse d'une image du livre : `/lecture` (3.8b) en vrai, une route d'exemple en test. */
export function urlSchema(livre: string, schema: string): string {
  return modeExemples()
    ? `/livre/${encodeURIComponent(livre)}/schemas/exemple/${encodeURIComponent(schema)}`
    : `/lecture?livre=${encodeURIComponent(livre)}&nature=schema&cle=${encodeURIComponent(schema)}`;
}

export function urlCouverture(livre: string): string {
  return modeExemples()
    ? `/livre/${encodeURIComponent(livre)}/schemas/exemple/couverture`
    : `/lecture?livre=${encodeURIComponent(livre)}&nature=couverture&cle=face`;
}
