/**
 * Le chargement d'un chapitre : tout passe par `SourceLivres` (règle 4), côté serveur. Chaque
 * issue a son état : texte lu, chapitre pas encore écrit, livre illisible, hors ligne.
 * Les messages viennent de la source (phrases françaises fermées), jamais d'une erreur brute.
 */
import type { EtatLivre } from "@bookforge/shared";
import type { SourceLivres } from "../source/types";
import { construireBlocs, type Bloc } from "./blocs";
import { analyserSource, type AnalyseSource } from "./correspondance";
import { navigationLecture, type NavigationLecture } from "./chapitres";
import { issueCommande, type Issue } from "./issue";

export type ChapitreCharge =
  | {
      statut: "ok";
      etat: EtatLivre;
      navigation: NavigationLecture;
      blocs: Bloc[];
      simplifie: boolean;
      /** Texte SOURCE du chapitre (celui que le moteur relira). */
      texte: string;
      analyse: AnalyseSource;
      empreinte: string;
      lueLe: string;
      depuisCache: boolean;
    }
  | {
      statut: "non_ecrit";
      etat: EtatLivre;
      navigation: NavigationLecture;
      lueLe: string;
      depuisCache: boolean;
    }
  | {
      statut: "sans_chapitre";
      etat: EtatLivre;
      navigation: NavigationLecture;
      lueLe: string;
      depuisCache: boolean;
    }
  | { statut: "hors_ligne"; message: string }
  | { statut: "illisible"; message: string };

export async function chargerChapitre(
  source: SourceLivres,
  livre: string,
  numero: number | null,
): Promise<ChapitreCharge> {
  const r = await source.lireLivre(livre);
  if (!r.ok) {
    return r.code === "hors_ligne"
      ? { statut: "hors_ligne", message: r.message }
      : { statut: "illisible", message: r.message };
  }
  const etat = r.valeur;
  const navigation = navigationLecture(etat, numero);
  const commun = { etat, navigation, lueLe: r.lueLe, depuisCache: r.depuisCache };
  const courant = navigation.courant;
  if (courant === null) return { statut: "sans_chapitre", ...commun };
  if (!courant.lisible) return { statut: "non_ecrit", ...commun };

  const t = await source.lireTexte(livre, { nature: "chapitre", cle: String(courant.numero) });
  if (!t.ok) {
    return t.code === "hors_ligne"
      ? { statut: "hors_ligne", message: t.message }
      : { statut: "illisible", message: t.message };
  }
  const { blocs, simplifie } = construireBlocs(t.valeur.texte);
  return {
    statut: "ok",
    ...commun,
    blocs,
    simplifie,
    texte: t.valeur.texte,
    analyse: analyserSource(t.valeur.texte),
    empreinte: t.valeur.empreinte,
    // La date la plus ancienne des deux lectures : la page ne ment pas sur la fraîcheur.
    lueLe: t.lueLe < r.lueLe ? t.lueLe : r.lueLe,
    depuisCache: r.depuisCache || t.depuisCache,
  };
}

export type IssueLue =
  | (Issue & { lueLe: string })
  | { statut: "illisible"; message: string }
  | { statut: "hors_ligne"; message: string; lueLe?: string };

/** Relit l'état du livre et dit ce qu'est devenue la commande. Jamais un « c'est fait » deviné. */
export async function lireIssueDepuis(
  source: SourceLivres,
  livre: string,
  id: string,
): Promise<IssueLue> {
  const r = await source.lireLivre(livre);
  if (!r.ok) {
    return r.code === "hors_ligne"
      ? { statut: "hors_ligne", message: r.message }
      : { statut: "illisible", message: r.message };
  }
  const issue = issueCommande(r.valeur, id);
  // Une copie ancienne qui ne mentionne pas la commande ne prouve rien : on le dit.
  if (r.depuisCache && issue.statut === "en_attente") {
    return { statut: "hors_ligne", message: "Lecture ancienne.", lueLe: r.lueLe };
  }
  return { ...issue, lueLe: r.lueLe };
}
