/**
 * Une correction est-elle posée toute seule, ou proposée à l'auteur ? (5.5-A1, PR 56 huitième
 * passage, D-190.)
 *
 * LISTE FERMÉE de deux cas automatiques ; tout le reste est « à valider » :
 *
 * 1. Typographie : après `normaliserLigne` (une seule fonction), l'avant et l'après sont
 *    identiques caractère par caractère, et aucun caractère modifié ne touche un chiffre.
 * 2. Suppression d'une phrase entière : traitée par `corrections-faits.ts`, sans passer ici.
 *
 * Plus aucun lexique, aucune liste de mots : un nom propre, un mot commun, un nombre ou un signe
 * corrigé est toujours proposé à l'auteur. Fonction pure : ni base, ni réseau, ni horloge.
 */

/** Conditions du cas 1 : le test peut en retirer une pour prouver qu'elle sert. */
export type Condition = "typo-identique" | "typo-chiffre";

export interface OptionsAValider {
  /** Pour les tests seulement : conditions mises de côté. */
  sans?: ReadonlySet<Condition>;
}

export const MOTIF_A_VALIDER = "à valider par l'auteur";

const raison = (detail: string): string => `${MOTIF_A_VALIDER} : ${detail}`;

const ESP = "[ \\u00a0\\u202f\\u2009]";
const RE_ESP = new RegExp(ESP);

/**
 * LA normalisation typographique. Touche seulement : guillemets droits, courbes et français ;
 * apostrophe droite et courbe ; espaces insécables, fines ou répétées ; espace avant `; : ! ? »`
 * et après `«` ; « ... » et « … ». Jamais la casse, les accents, les tirets, la virgule, le point,
 * ni « oe » / « œ » (« coefficient », « poem »).
 */
export function normaliserLigne(ligne: string): string {
  return ligne
    .normalize("NFC")
    .replace(new RegExp(`${ESP}+`, "g"), " ")
    .replace(/ ([;:!?»])/g, "$1")
    .replace(/« /g, "«")
    .replace(/[«»“”„]/g, '"')
    .replace(/’/g, "'")
    .replace(/\.\.\./g, "…");
}

/** Région modifiée entre deux lignes : préfixe et suffixe communs retirés. */
function region(a: string, b: string): { p: number; ea: number; eb: number } {
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p += 1;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) {
    s += 1;
  }
  return { p, ea: a.length - s, eb: b.length - s };
}

const CHIFFRE = /\p{N}/u;

/** Un caractère modifié touche un chiffre : dedans, voisin immédiat, ou séparé par une espace. */
function toucheUnChiffre(texte: string, debut: number, fin: number): boolean {
  const lim = (i: number, pas: number): string => {
    const c = texte.charAt(i);
    return RE_ESP.test(c) ? texte.charAt(i + pas) : c;
  };
  return (
    CHIFFRE.test(texte.slice(debut, fin)) ||
    CHIFFRE.test(lim(debut - 1, -1)) ||
    CHIFFRE.test(lim(fin, 1))
  );
}

/**
 * Rend la raison pour laquelle la correction `avant` → `apres` (deux lignes entières) doit être
 * proposée à l'auteur, ou `null` si c'est de la typographie pure, loin de tout chiffre.
 */
export function aValider(
  avant: string,
  apres: string,
  options: OptionsAValider = {},
): string | null {
  const actif = (c: Condition): boolean => !(options.sans?.has(c) ?? false);
  const a = avant.normalize("NFC");
  const b = apres.normalize("NFC");

  if (!actif("typo-identique") || normaliserLigne(a) === normaliserLigne(b)) {
    const { p, ea, eb } = region(a, b);
    if (!actif("typo-chiffre") || (!toucheUnChiffre(a, p, ea) && !toucheUnChiffre(b, p, eb))) {
      return null;
    }
    return raison("la typographie change à côté d'un chiffre");
  }
  return raison("la correction n'est pas de la typographie");
}
