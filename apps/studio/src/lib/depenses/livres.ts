import "server-only";
import type { EtatLivre } from "@bookforge/shared";
import { source } from "../source";
import { exemplesAutorises, livresExemples, type LivreNonLu } from "../source/exemples";

export type ChargementLivres =
  | {
      ok: true;
      livres: readonly EtatLivre[];
      /** Les livres dont l'état n'a pas pu être lu : jamais retirés en silence. */
      nonLus: readonly LivreNonLu[];
      lueLe: string;
      depuisCache: boolean;
      /** GitHub injoignable. */
      horsLigne: boolean;
      /** La limite d'appels de GitHub est atteinte : ce n'est PAS une coupure d'internet. */
      limiteAtteinte: boolean;
    }
  | { ok: false; message: string };

/** Lit les livres par `SourceLivres` (jamais GitHub en direct) ; exemples en test. */
export async function chargerLivres(): Promise<ChargementLivres> {
  if (exemplesAutorises(process.env)) {
    const e = livresExemples(process.env);
    return {
      ok: true,
      livres: e.livres,
      nonLus: e.nonLus,
      lueLe: new Date().toISOString(),
      depuisCache: false,
      horsLigne: false,
      limiteAtteinte: false,
    };
  }
  try {
    const r = await source().listerLivres();
    if (!r.ok) return { ok: false, message: r.message };
    return {
      ok: true,
      livres: r.valeur,
      nonLus: (r.problemes ?? []).map((p) => ({ livre: p.livre, raison: p.message })),
      lueLe: r.lueLe,
      depuisCache: r.depuisCache,
      horsLigne: r.alerte === "hors_ligne",
      limiteAtteinte: r.alerte === "limite_atteinte",
    };
  } catch {
    return { ok: false, message: "La lecture des livres a échoué. Réessaie dans un instant." };
  }
}
