/**
 * Dernier envoi « C'est publié » d'une langue, gardé dans le navigateur de Will (par livre et
 * par langue). Le moteur n'écrit pas le type des commandes traitées : sans cette trace,
 * un rechargement fait perdre l'identifiant, donc le résultat. Ne lève jamais.
 */
import type { Stockage } from "./declarations";

export interface EnvoiLocal {
  id: string;
  lien: string;
  le: string;
}

export type StockageEnvoi = Stockage & { removeItem?(cle: string): void };

export function cleEnvoi(livre: string, langue: string): string {
  return `bookforge.amazon.envoi.${livre}.${langue}`;
}

export function lireEnvoi(
  stockage: StockageEnvoi | null,
  livre: string,
  langue: string,
): EnvoiLocal | null {
  if (stockage === null) return null;
  try {
    const brut = stockage.getItem(cleEnvoi(livre, langue));
    if (brut === null) return null;
    const v: unknown = JSON.parse(brut);
    if (typeof v !== "object" || v === null) return null;
    const o = v as Record<string, unknown>;
    if (typeof o.id !== "string" || typeof o.lien !== "string" || typeof o.le !== "string") {
      return null;
    }
    return { id: o.id, lien: o.lien, le: o.le };
  } catch {
    return null;
  }
}

export function ecrireEnvoi(
  stockage: StockageEnvoi | null,
  livre: string,
  langue: string,
  envoi: EnvoiLocal,
): void {
  if (stockage === null) return;
  try {
    stockage.setItem(
      cleEnvoi(livre, langue),
      JSON.stringify({ id: envoi.id, lien: envoi.lien, le: envoi.le }),
    );
  } catch {
    /* stockage bloqué : l'envoi vaut pour cette page seulement */
  }
}

export function oublierEnvoi(stockage: StockageEnvoi | null, livre: string, langue: string): void {
  if (stockage === null) return;
  try {
    if (typeof stockage.removeItem === "function") stockage.removeItem(cleEnvoi(livre, langue));
    else stockage.setItem(cleEnvoi(livre, langue), "null");
  } catch {
    /* rien à faire */
  }
}
