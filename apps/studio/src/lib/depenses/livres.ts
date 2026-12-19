import "server-only";
import type { EtatLivre } from "@bookforge/shared";
import { EXEMPLES } from "../../../../../packages/shared/src/console/exemples";
import { source } from "../source";
import { exemplesAutorises } from "./mode";

export type ChargementLivres =
  | {
      ok: true;
      livres: readonly EtatLivre[];
      lueLe: string;
      depuisCache: boolean;
      horsLigne: boolean;
    }
  | { ok: false; message: string };

/** Lit les livres par `SourceLivres` (jamais GitHub en direct) ; exemples en test. */
export async function chargerLivres(): Promise<ChargementLivres> {
  if (exemplesAutorises(process.env)) {
    return {
      ok: true,
      livres: EXEMPLES,
      lueLe: new Date().toISOString(),
      depuisCache: false,
      horsLigne: false,
    };
  }
  try {
    const r = await source().listerLivres();
    if (!r.ok) return { ok: false, message: r.message };
    return {
      ok: true,
      livres: r.valeur,
      lueLe: r.lueLe,
      depuisCache: r.depuisCache,
      horsLigne: r.alerte === "hors_ligne" || r.alerte === "limite_atteinte",
    };
  } catch {
    return { ok: false, message: "La lecture des livres a échoué. Réessaie dans un instant." };
  }
}
