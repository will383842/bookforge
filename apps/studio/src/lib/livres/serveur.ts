import "server-only";
import type { EtatLivre } from "@bookforge/shared";
import { choisirSource, creerSourceExemples, type SourceExemples } from "../source-exemples";
import { identifiantCommande, source as sourceGithub } from "../source";
import type { CodeErreur, SourceLivres } from "../source/types";

/**
 * Le choix de la source de la console, côté serveur seulement (cadre commun, point 4).
 * `BOOKFORGE_CONSOLE_SOURCE=exemples` : la source d'exemples, refusée en production sauf
 * `BOOKFORGE_E2E=1`. Sinon : la source GitHub de 3.8b. Aucune lecture ni écriture ailleurs.
 */

type Global = typeof globalThis & { __bookforgeExemples?: SourceExemples };

/** Un livre dont la lecture échoue, pour montrer la carte d'erreur à côté des autres. */
const ILLISIBLES = [{ id: "ex-illisible", titre: "Un livre dont le fichier est abîmé" }];

export function modeSource(): "exemples" | "github" {
  return choisirSource(process.env);
}

export function sourceConsole(): SourceLivres {
  if (modeSource() === "github") return sourceGithub();
  // Un seul exemplaire par processus : Next peut charger ce module dans plusieurs bundles.
  const g = globalThis as Global;
  g.__bookforgeExemples ??= creerSourceExemples({ illisibles: ILLISIBLES });
  return g.__bookforgeExemples;
}

/** Identifiant de commande, créé une seule fois par intention, par le serveur (règle 9). */
export function nouvelIdentifiant(): string {
  return identifiantCommande();
}

export type LectureLivres =
  | {
      ok: true;
      livres: EtatLivre[];
      illisibles: { id: string; titre?: string }[];
      lueLe: string;
      depuisCache: boolean;
      horsLigne: boolean;
    }
  | { ok: false; code: CodeErreur; message: string };

/**
 * Tous les livres, ou une raison lisible. Un livre illisible n'empêche pas les autres ; la
 * vraie source ignore pour l'instant un état invalide sans le signaler (voir DECISIONS.md).
 */
export async function lireLivres(): Promise<LectureLivres> {
  const s = sourceConsole();
  const r = await s.listerLivres();
  if (!r.ok) return { ok: false, code: r.code, message: r.message };
  const illisibles = "listerIllisibles" in s ? (s as SourceExemples).listerIllisibles() : [];
  return {
    ok: true,
    livres: r.valeur,
    illisibles: [...illisibles],
    lueLe: r.lueLe,
    depuisCache: r.depuisCache,
    horsLigne: r.alerte === "hors_ligne",
  };
}

export type LectureLivre =
  | { ok: true; etat: EtatLivre; lueLe: string; depuisCache: boolean; horsLigne: boolean }
  | { ok: false; code: CodeErreur; message: string };

export async function lireUnLivre(id: string): Promise<LectureLivre> {
  const r = await sourceConsole().lireLivre(id);
  if (!r.ok) return { ok: false, code: r.code, message: r.message };
  return {
    ok: true,
    etat: r.valeur,
    lueLe: r.lueLe,
    depuisCache: r.depuisCache,
    horsLigne: r.alerte === "hors_ligne",
  };
}

/** Texte d'une partie ou d'un chapitre ; `null` si illisible (l'écran le dit sans détail). */
export async function lireTexte(
  id: string,
  nature: "chapitre" | "partie",
  cle: string,
): Promise<string | null> {
  const r = await sourceConsole().lireTexte(id, { nature, cle });
  return r.ok ? r.valeur.texte : null;
}
