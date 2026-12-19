/**
 * TARIFS de l'API Anthropic, en NANO-DOLLARS (`bigint`), jamais un flottant.
 *
 * Prix officiels au 19/12/2026, par million de jetons. 1 $ le million = 1 000 nano-dollars le
 * jeton : le calcul est un produit d'entiers, exact. Un modèle sans prix est REFUSÉ
 * (`modele_sans_prix`), jamais compté à 0 : un appel dont on ignore le prix ne part pas.
 */

import { erreurMotif } from "./garde";
import { arrondirMontantUsd } from "./journal";
import type { LlmTokens } from "./types";

export const NANO_PAR_DOLLAR = 1_000_000_000n;
/** Une recherche web : 0,01 $. */
export const PRIX_RECHERCHE_WEB_NANO = 10_000_000n;
/** Jetons comptés par image jointe dans la réserve. */
export const JETONS_PAR_IMAGE = 5_000n;
/**
 * Recherche web : 5 usages au plus par appel (`max_uses`).
 * À MESURER AU PREMIER ESSAI RÉEL : cette valeur est un choix prudent, pas une mesure.
 */
export const RECHERCHES_MAX = 5;
/**
 * Jetons comptés pour UN résultat de recherche relu au passage suivant.
 * À MESURER AU PREMIER ESSAI RÉEL : estimation haute, à resserrer avec les `usage` observés.
 */
export const JETONS_PAR_RESULTAT_RECHERCHE = 15_000n;

/** Nano-dollars PAR JETON. */
export interface PrixModele {
  entree: bigint;
  ecriture5min: bigint;
  ecriture1h: bigint;
  lecture: bigint;
  sortie: bigint;
}

/** Prix en dollars par million de jetons → nano-dollars par jeton (×1 000), en centièmes. */
function prix(
  entree: number,
  e5: number,
  e1h: number,
  lecture: number,
  sortie: number,
): PrixModele {
  // Les centièmes de dollar évitent tout flottant : 6,25 $ = 625 centièmes = 6 250 nano/jeton.
  const n = (centiemes: number): bigint => BigInt(Math.round(centiemes * 100)) * 10n;
  return {
    entree: n(entree),
    ecriture5min: n(e5),
    ecriture1h: n(e1h),
    lecture: n(lecture),
    sortie: n(sortie),
  };
}

const OPUS_ANCIEN = prix(5, 6.25, 10, 0.5, 25);
const SONNET_45_46 = prix(3, 3.75, 6, 0.3, 15);

export const TARIFS: Readonly<Record<string, PrixModele>> = Object.freeze({
  "claude-opus-5-5": prix(4, 5, 8, 0.2, 20),
  "claude-sonnet-5-5": prix(2, 2.5, 4, 0.1, 10),
  "claude-opus-5": OPUS_ANCIEN,
  "claude-opus-4-5": OPUS_ANCIEN,
  "claude-opus-4-6": OPUS_ANCIEN,
  "claude-opus-4-7": OPUS_ANCIEN,
  "claude-opus-4-8": OPUS_ANCIEN,
  "claude-sonnet-5": prix(2, 2.5, 4, 0.2, 10),
  "claude-sonnet-4-5": SONNET_45_46,
  "claude-sonnet-4-6": SONNET_45_46,
});

export function prixDuModele(model: string): PrixModele | undefined {
  return Object.hasOwn(TARIFS, model) ? TARIFS[model] : undefined;
}

function prixOuRefus(model: string): PrixModele {
  const p = prixDuModele(model);
  if (p === undefined) throw erreurMotif("modele_sans_prix");
  return p;
}

export type UsageFacturable = Pick<
  LlmTokens,
  "inputTokens" | "outputTokens" | "cacheCreationTokens" | "cacheReadTokens"
> & { recherchesWeb?: number };

/**
 * Coût RÉEL d'un appel. L'écriture de cache dont la durée est inconnue est comptée au tarif
 * 1 h (le plus cher) : mieux vaut compter un peu trop qu'oublier de l'argent.
 */
export function coutReel(usage: UsageFacturable, model: string): bigint {
  const p = prixOuRefus(model);
  return (
    BigInt(usage.inputTokens) * p.entree +
    BigInt(usage.outputTokens) * p.sortie +
    BigInt(usage.cacheCreationTokens) * p.ecriture1h +
    BigInt(usage.cacheReadTokens) * p.lecture +
    BigInt(usage.recherchesWeb ?? 0) * PRIX_RECHERCHE_WEB_NANO
  );
}

/** Octets UTF-8 d'un contenu, et nombre d'images (dont les données ne comptent pas en octets). */
function peser(valeur: unknown, acc: { octets: bigint; images: bigint }): void {
  if (typeof valeur === "string") {
    acc.octets += BigInt(Buffer.byteLength(valeur, "utf8"));
    return;
  }
  if (Array.isArray(valeur)) {
    for (const bloc of valeur) peserBloc(bloc, acc);
    return;
  }
  if (valeur !== undefined && valeur !== null) peserBloc(valeur, acc);
}

function peserBloc(bloc: unknown, acc: { octets: bigint; images: bigint }): void {
  if (typeof bloc === "string") return peser(bloc, acc);
  if (typeof bloc !== "object" || bloc === null) return;
  const b = bloc as { type?: unknown; text?: unknown };
  if (b.type === "image") {
    acc.images += 1n;
  } else if (b.type === "text" && typeof b.text === "string") {
    peser(b.text, acc);
  } else {
    // Tour assistant renvoyé (outils, résultats de recherche) : on pèse son JSON.
    acc.octets += BigInt(Buffer.byteLength(JSON.stringify(bloc), "utf8"));
  }
}

/**
 * Le PLUS qu'un appel puisse coûter : entrée estimée à ⌈octets UTF-8 ÷ 2⌉ (système et messages),
 * 5 000 jetons par image, plus `max_tokens` de sortie.
 *
 * Avec `web_search` (R = `RECHERCHES_MAX`), le service peut refaire un passage après chaque
 * résultat : la demande est payée R + 1 fois, et le passage k relit les k résultats déjà reçus
 * (15 000 jetons chacun) : 0 + 1 + … + R = R(R+1)/2 résultats relus au total. S'y ajoutent R
 * recherches à 0,01 $.
 */
export function coutMaximal(body: Record<string, unknown>, model: string): bigint {
  const p = prixOuRefus(model);
  const acc = { octets: 0n, images: 0n };
  peser(body["system"], acc);
  const messages = Array.isArray(body["messages"]) ? body["messages"] : [];
  for (const message of messages) {
    if (typeof message === "object" && message !== null) {
      peser((message as { content?: unknown }).content, acc);
    }
  }
  const entree = (acc.octets + 1n) / 2n + acc.images * JETONS_PAR_IMAGE;
  const sortie = BigInt(typeof body["max_tokens"] === "number" ? body["max_tokens"] : 0);
  const demande = entree * p.entree + sortie * p.sortie;
  const outils = Array.isArray(body["tools"]) ? body["tools"] : [];
  if (!outils.some((o) => (o as { name?: unknown } | null)?.name === "web_search")) return demande;
  const r = BigInt(RECHERCHES_MAX);
  const resultatsRelus = (r * (r + 1n)) / 2n;
  return (
    (r + 1n) * demande +
    resultatsRelus * JETONS_PAR_RESULTAT_RECHERCHE * p.entree +
    r * PRIX_RECHERCHE_WEB_NANO
  );
}

/** Nano-dollars → décimal texte exact à 9 décimales utiles (« 2.9 », « 0.000000001 »). */
export function nanoVersDecimal(nano: bigint): string {
  if (nano < 0n) throw new RangeError("Un montant ne peut pas être négatif.");
  const texte = nano.toString().padStart(10, "0");
  const entier = texte.slice(0, -9);
  const fraction = texte.slice(-9).replace(/0+$/, "");
  return fraction === "" ? entier : `${entier}.${fraction}`;
}

/** Décimal texte (« 60.00 », « 1e-7 ») → nano-dollars, arrondi VERS LE HAUT. `null` si invalide. */
export function decimalVersNano(texte: string): bigint | null {
  const arrondi = arrondirMontantUsd(texte);
  if (arrondi === null) return null;
  const [entier = "0", fraction = ""] = arrondi.split(".");
  return BigInt(entier) * NANO_PAR_DOLLAR + BigInt(fraction.padEnd(9, "0"));
}
