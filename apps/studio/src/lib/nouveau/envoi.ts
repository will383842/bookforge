/**
 * L'ENVOI DES RÉPONSES de l'assistant « Nouveau livre » : les petites règles pures (tâche
 * 3.8d, corrections PR 36). Importable par le navigateur et par le serveur.
 */
import type { Brouillon } from "./brouillon";

/** Les réponses d'un brouillon : tout, sauf ce qui identifie le brouillon lui-même. */
export type LotReponses = Partial<
  Omit<Brouillon, "schema" | "id" | "idCommande" | "version" | "creeLe" | "modifieLe">
>;

/** TOUTES les réponses affichées à l'écran (pour « Garder mon texte »). */
export function reponsesDe(b: Brouillon): LotReponses {
  const {
    schema: _s,
    id: _i,
    idCommande: _c,
    version: _v,
    creeLe: _a,
    modifieLe: _m,
    ...reste
  } = b;
  void [_s, _i, _c, _v, _a, _m];
  return reste;
}

/** Le lot sans les réponses que le serveur a refusées (elles sont signalées, pas renvoyées). */
export function sansRefuses(lot: LotReponses, refus: Record<string, string>): LotReponses {
  const copie: Record<string, unknown> = { ...lot };
  for (const cle of Object.keys(refus)) delete copie[cle];
  return copie as LotReponses;
}

/** Un envoi « keepalive » est limité à 64 Ko par les navigateurs : on garde de la marge. */
export const TAILLE_MAX_KEEPALIVE = 60_000;

/** Le corps envoyé quand la page se ferme, ou nul s'il est trop gros pour partir ainsi. */
export function corpsDepart(id: string, version: number, reponses: LotReponses): string | null {
  const corps = JSON.stringify({ id, version, reponses });
  return new TextEncoder().encode(corps).length > TAILLE_MAX_KEEPALIVE ? null : corps;
}

/**
 * La demande vient-elle de cette même console ? Refus d'un autre site : le navigateur le dit
 * (`sec-fetch-site`) et l'origine annoncée doit être celle de l'hôte.
 */
export function demandeLocale(entetes: Headers): boolean {
  const site = entetes.get("sec-fetch-site");
  if (site !== null && site !== "same-origin" && site !== "none") return false;
  const origine = entetes.get("origin");
  if (origine === null) return true;
  const hote = entetes.get("host");
  try {
    return hote !== null && new URL(origine).host === hote;
  } catch {
    return false;
  }
}
