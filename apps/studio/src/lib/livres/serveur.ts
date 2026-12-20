import "server-only";
import type { EtatLivre } from "@bookforge/shared";
import { creerSourceE2E } from "../lecture/source-e2e";
import { choisirSource, creerSourceDeTest, type SourceExemples } from "../source-exemples";
import { identifiantCommande, source as sourceGithub } from "../source";
import type { CodeErreur, SourceLivres } from "../source/types";
import { listerIllisibles } from "./illisibles";
import { origineLivre, type OrigineLivre } from "./origine";

/**
 * Le choix de la source de la console, côté serveur seulement (cadre commun, point 4).
 * `BOOKFORGE_CONSOLE_SOURCE=exemples` : la source d'exemples, refusée en production sauf
 * `BOOKFORGE_E2E=1`. Sinon : la source GitHub de 3.8b. Aucune lecture ni écriture ailleurs.
 */

type Global = typeof globalThis & { __bookforgeExemples?: SourceLivres };

export function modeSource(): "exemples" | "github" {
  return choisirSource(process.env);
}

export function sourceConsole(): SourceLivres {
  if (modeSource() === "github") return sourceGithub();
  // Un seul exemplaire par processus : Next peut charger ce module dans plusieurs bundles.
  const g = globalThis as Global;
  // Les essais de l'écran Lire ont leurs propres textes (accents, texte hostile) ; la garde de
  // `modeSource()` ci-dessus vaut aussi pour eux.
  g.__bookforgeExemples ??=
    process.env.BOOKFORGE_CONSOLE_EXEMPLES === "lire" ? creerSourceE2E() : creerSourceDeTest();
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
 * Tous les livres, ou une raison lisible. Un livre illisible n'empêche pas les autres et est
 * toujours signalé (`problemes` de la vraie source, rapport de la source d'exemples).
 */
export async function lireLivres(): Promise<LectureLivres> {
  const s = sourceConsole();
  const r = await s.listerLivres();
  if (!r.ok) return { ok: false, code: r.code, message: r.message };
  const illisibles = listerIllisibles(r, s as Partial<SourceExemples>);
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

/**
 * L'origine EFFECTIVE d'un livre : un identifiant au format du contrat est un livre GitHub,
 * sauf si aucune clé GitHub n'est enregistrée (la console n'est pas encore reliée) : la page
 * reste alors celle des livres locaux, comme avant 3.8e. Voir DECISIONS.md.
 */
export async function origineEffective(id: string): Promise<OrigineLivre> {
  const o = origineLivre(id);
  if (o !== "github") return o;
  const r = await sourceConsole().lireLivre(id);
  return !r.ok && r.code === "jeton_absent" ? "ancien" : "github";
}
