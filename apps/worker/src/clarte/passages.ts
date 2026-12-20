/**
 * Les passages entre chapitres : les coutures qu'un groupe de chapitres doit contrôler, et
 * à qui revient un reproche formulé sur une couture. Module PUR : ni base, ni réseau, ni
 * horloge, ni IA ; mêmes entrées, mêmes sorties ; les entrées ne sont jamais modifiées.
 *
 * Tout est numéroté par POSITION. `buildSeams` (tribunal.ts) numérote par rang : s'il manque
 * un chapitre, les numéros se décalent et un mauvais passage est jugé. Ici, une paire dont
 * un chapitre manque est rendue dans `manquantes`, jamais devinée.
 */
import { normaliserTypographie } from "@bookforge/shared";

export interface ChapitreLu {
  position: number;
  titre: string;
  texte: string;
}

export interface Couture {
  de: number;
  vers: number;
  fin: string;
  debut: string;
}

export const MOTS_PAR_BORD = 300;

/** Les bords sont comparés dans la langue du livre ; la typographie française suffit ici : seule
 * l'équivalence des apostrophes et des espaces compte, et elle est appliquée aux deux côtés. */
const LANGUE_COMPARAISON = "fr";

/** Les `n` derniers mots, en gardant tels quels les retours à la ligne entre eux. */
function derniersMots(texte: string, n: number): string {
  const mots = [...texte.matchAll(/\S+/g)];
  if (mots.length <= n) return texte.trim();
  return texte.slice(mots[mots.length - n]?.index ?? 0).trim();
}

/** Les `n` premiers mots, en gardant tels quels les retours à la ligne entre eux. */
function premiersMots(texte: string, n: number): string {
  const mots = [...texte.matchAll(/\S+/g)];
  if (mots.length <= n) return texte.trim();
  const dernier = mots[n - 1];
  return texte.slice(0, (dernier?.index ?? 0) + (dernier?.[0].length ?? 0)).trim();
}

export function couturesDuGroupe(
  chapitres: readonly ChapitreLu[],
  groupe: readonly number[],
): { coutures: Couture[]; manquantes: { de: number; vers: number }[] } {
  const parPosition = new Map<number, ChapitreLu>();
  for (const c of chapitres) if (!parPosition.has(c.position)) parPosition.set(c.position, c);

  const coutures: Couture[] = [];
  const manquantes: { de: number; vers: number }[] = [];
  const positions = [...new Set(groupe)].sort((a, b) => a - b);
  for (const vers of positions) {
    const de = vers - 1;
    // Rien avant le chapitre 1 : pas de couture à contrôler.
    if (de < 1) continue;
    const avant = parPosition.get(de);
    const apres = parPosition.get(vers);
    if (avant === undefined || apres === undefined) {
      manquantes.push({ de, vers });
      continue;
    }
    coutures.push({
      de,
      vers,
      fin: derniersMots(avant.texte, MOTS_PAR_BORD),
      debut: premiersMots(apres.texte, MOTS_PAR_BORD),
    });
  }
  return { coutures, manquantes };
}

export function texteDesCoutures(coutures: readonly Couture[]): string {
  return [...coutures]
    .sort((a, b) => a.vers - b.vers)
    .map(
      (c) =>
        `## Couture ${c.de} → ${c.vers}\n### Fin du chapitre ${c.de}\n${c.fin}\n### Début du chapitre ${c.vers}\n${c.debut}`,
    )
    .join("\n\n");
}

/** Forme comparable : typographie normalisée, espaces et retours à la ligne réduits à un. */
function comparable(texte: string): string {
  return normaliserTypographie(texte, LANGUE_COMPARAISON).replace(/\s+/g, " ").trim();
}

/**
 * À qui appartient un reproche : le chapitre du groupe dont le bord contient la citation.
 *
 * - Citation des deux côtés d'une même couture : le chapitre d'ARRIVÉE. Celui d'avant est
 *   déjà accepté ou jugé.
 * - Citation seulement dans un chapitre hors du groupe : `introuvable`. On ne corrige jamais
 *   un groupe fermé.
 * - Citation dans plusieurs chapitres sans être la même couture : `ambigu`.
 */
export function chapitreDuReproche(
  citation: string,
  coutures: readonly Couture[],
  groupe: readonly number[],
): { position: number } | { probleme: "introuvable" | "ambigu" } {
  const cherchee = comparable(citation);
  if (cherchee === "") return { probleme: "introuvable" };

  const dansGroupe = new Set(groupe);
  const trouves = new Set<number>();
  /** Coutures dont les deux bords contiennent la citation. */
  const deuxCotes: Couture[] = [];
  for (const c of coutures) {
    const surFin = comparable(c.fin).includes(cherchee);
    const surDebut = comparable(c.debut).includes(cherchee);
    if (surFin) trouves.add(c.de);
    if (surDebut) trouves.add(c.vers);
    if (surFin && surDebut) deuxCotes.push(c);
  }
  if (trouves.size === 0) return { probleme: "introuvable" };

  const dedans = [...trouves].filter((p) => dansGroupe.has(p));
  if (dedans.length === 0) return { probleme: "introuvable" };
  // Un seul chapitre trouvé, et dans le groupe.
  if (trouves.size === 1) return { position: dedans[0] as number };
  // Exactement les deux côtés d'une même couture : l'arrivée l'emporte.
  if (trouves.size === 2) {
    const couture = deuxCotes.find((c) => trouves.has(c.de) && trouves.has(c.vers));
    if (couture !== undefined && dansGroupe.has(couture.vers)) return { position: couture.vers };
  }
  return { probleme: "ambigu" };
}
