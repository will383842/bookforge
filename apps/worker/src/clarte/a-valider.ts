/**
 * Une correction est-elle posée toute seule, ou proposée à l'auteur ? (5.5-A1, PR 56 septième
 * passage, D-190.)
 *
 * LISTE FERMÉE. Une correction n'est automatique que si elle entre dans l'un des cas sûrs
 * ci-dessous ; tout le reste est « à valider ». Aucun lexique ne peut rendre une correction
 * automatique : le lexique du temps ne sert qu'à envoyer en plus vers « à valider ».
 *
 * 1. Typographie : après `normaliserLigne` (une seule fonction), l'avant et l'après sont
 *    identiques caractère par caractère, et aucun caractère modifié ne touche un chiffre.
 * 2. Orthographe d'un nom propre : un seul mot remplacé par un seul mot, voir `nomPropreCorrige`.
 * 3. Suppression d'une phrase entière : traitée par `corrections-faits.ts`, sans passer ici.
 *
 * Fonction pure : ni base, ni réseau, ni horloge.
 */

export interface FaitCite {
  claim: string;
}

/** Conditions des cas 1 et 2 : le test peut en retirer une pour prouver qu'elle sert. */
export type Condition =
  | "typo-identique"
  | "typo-chiffre"
  | "nom-un-mot"
  | "nom-majuscule"
  | "nom-sans-chiffre"
  | "nom-longueur"
  | "nom-une-lettre"
  | "nom-dans-fait"
  | "nom-ancien-absent"
  | "nom-pas-debut"
  | "nom-pas-temps"
  | "nom-langue";

export interface OptionsAValider {
  /** Texte du chapitre : sert à retrouver l'ancien mot ailleurs avec sa majuscule. */
  chapitre?: string;
  /** Pour les tests seulement : conditions mises de côté. */
  sans?: ReadonlySet<Condition>;
}

export const MOTIF_A_VALIDER = "à valider par l'auteur";

const raison = (detail: string): string => `${MOTIF_A_VALIDER} : ${detail}`;

/* --------------------------------------------------------------- cas 1 */

const ESP = "[ \\u00a0\\u202f\\u2009]";

/**
 * LA normalisation typographique. Touche seulement : guillemets droits, courbes et français ;
 * apostrophe droite et courbe ; espaces insécables, fines ou répétées ; espace avant `; : ! ? »`
 * et après `«` ; « ... » et « … » ; « oe » et « œ ». Jamais la casse, les accents, les tirets,
 * la virgule ni le point.
 */
export function normaliserLigne(ligne: string): string {
  return ligne
    .normalize("NFC")
    .replace(new RegExp(`${ESP}+`, "g"), " ")
    .replace(/ ([;:!?»])/g, "$1")
    .replace(/« /g, "«")
    .replace(/[«»“”„]/g, '"')
    .replace(/’/g, "'")
    .replace(/\.\.\./g, "…")
    .replace(/oe/g, "œ");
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
    return new RegExp(ESP).test(c) ? texte.charAt(i + pas) : c;
  };
  return (
    CHIFFRE.test(texte.slice(debut, fin)) ||
    CHIFFRE.test(lim(debut - 1, -1)) ||
    CHIFFRE.test(lim(fin, 1))
  );
}

/* --------------------------------------------------------------- cas 2 */

const LETTRES = /[\p{L}\p{M}\p{N}]/u;
const MOT = /[\p{L}\p{M}\p{N}]+/gu;

/** Lexique du temps : il n'envoie que vers « à valider ». Sans accent, minuscules. */
const TEMPS = new Set(
  (
    "janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre " +
    "january february march april may june july august september october december " +
    "lundi mardi mercredi jeudi vendredi samedi dimanche monday tuesday wednesday thursday " +
    "friday saturday sunday printemps ete automne hiver spring summer autumn fall winter " +
    "noel paques toussaint pentecote carnaval ramadan christmas easter " +
    "siecle siecles an ans annee annees mois semaine jour jours heure heures nuit nuits " +
    "century centuries year years month week day days hour hours night nights " +
    "avant apres depuis vers hier demain before after since until yesterday tomorrow"
  ).split(" "),
);

const sansAccent = (s: string): string => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const sansS = (s: string): string => (s.endsWith("s") ? s.slice(0, -1) : s);
const estTemps = (mot: string): boolean => {
  const n = sansAccent(mot);
  return TEMPS.has(n) || TEMPS.has(sansS(n));
};

/** Distance d'édition d'au plus une lettre (ajout, retrait ou remplacement). */
function uneLettre(a: string, b: string): boolean {
  const x = [...a];
  const y = [...b];
  if (Math.abs(x.length - y.length) > 1) return false;
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i += 1;
  const reste = (l: string[], k: number): string => l.slice(k).join("");
  if (x.length === y.length) return reste(x, i + 1) === reste(y, i + 1);
  return x.length > y.length ? reste(x, i + 1) === reste(y, i) : reste(y, i + 1) === reste(x, i);
}

/** Vrai si le mot qui commence en `pos` est à la place d'un début de phrase. */
function debutDePhrase(texte: string, pos: number): boolean {
  const avant = texte.slice(0, pos).replace(/[\s"«“‘'(\[]+$/u, "");
  if (/(?:^|[^\p{L}])(?:\p{L}|mme|mlle|dr|pr|st|ste|mr|mrs|ms|prof)\.$/iu.test(avant)) return false;
  return avant === "" || /[.!?…:\n]$/.test(avant);
}

const mots = (t: string): string[] => t.match(MOT) ?? [];

function nomPropreCorrige(
  avant: string,
  apres: string,
  langue: string,
  faits: readonly FaitCite[],
  chapitre: string,
  actif: (c: Condition) => boolean,
): boolean {
  if (actif("nom-langue") && !/^(fr|en)/i.test(langue)) return false;
  const { p, ea, eb } = region(avant, apres);
  // Le bloc modifié, élargi aux mots entiers : un seul mot de chaque côté.
  let d = p;
  while (d > 0 && LETTRES.test(avant.charAt(d - 1))) d -= 1;
  let fa = ea;
  while (fa < avant.length && LETTRES.test(avant.charAt(fa))) fa += 1;
  const fb = eb + (fa - ea);
  const vieux = avant.slice(d, fa);
  const neuf = apres.slice(d, fb);
  if (actif("nom-un-mot") && (vieux === "" || neuf === "" || vieux === neuf)) return false;
  if (actif("nom-un-mot") && (mots(vieux).length !== 1 || mots(neuf).length !== 1)) return false;
  if (actif("nom-un-mot") && (vieux !== mots(vieux)[0] || neuf !== mots(neuf)[0])) return false;
  const maj = (m: string): boolean => /^\p{Lu}/u.test(m);
  if (actif("nom-majuscule") && !(maj(vieux) && maj(neuf))) return false;
  if (actif("nom-sans-chiffre") && (CHIFFRE.test(vieux) || CHIFFRE.test(neuf))) return false;
  const nbLettres = (m: string): number => [...m.replace(/[^\p{L}]/gu, "")].length;
  if (actif("nom-longueur") && (nbLettres(vieux) < 4 || nbLettres(neuf) < 4)) return false;
  const memeAccents = (a: string, b: string): boolean =>
    a.normalize("NFD").replace(/\p{M}/gu, "") === b.normalize("NFD").replace(/\p{M}/gu, "");
  if (actif("nom-une-lettre") && !(uneLettre(vieux, neuf) || memeAccents(vieux, neuf)))
    return false;
  const motsFait = new Set(faits.flatMap((f) => mots(f.claim.normalize("NFC"))));
  if (actif("nom-dans-fait") && !motsFait.has(neuf)) return false;
  if (actif("nom-ancien-absent") && motsFait.has(vieux)) return false;
  if (actif("nom-pas-temps") && (estTemps(vieux) || estTemps(neuf))) return false;
  if (actif("nom-pas-debut") && debutDePhrase(avant, d)) {
    const ailleurs = [...chapitre.normalize("NFC").matchAll(MOT)].some(
      (m) => m[0] === vieux && !debutDePhrase(chapitre.normalize("NFC"), m.index ?? 0),
    );
    if (!ailleurs) return false;
  }
  return true;
}

/* ---------------------------------------------------------- la décision */

/**
 * Rend la raison pour laquelle la correction `avant` → `apres` (deux lignes entières) doit être
 * proposée à l'auteur, ou `null` si elle entre dans l'un des deux cas automatiques traités ici.
 * `faits` : les faits CITÉS par le constat (liste vide = aucun fait cité).
 */
export function aValider(
  avant: string,
  apres: string,
  langue: string,
  faits: readonly FaitCite[],
  options: OptionsAValider = {},
): string | null {
  const sans = options.sans ?? new Set<Condition>();
  const actif = (c: Condition): boolean => !sans.has(c);
  const a = avant.normalize("NFC");
  const b = apres.normalize("NFC");

  // Cas 1 : typographie.
  if (!actif("typo-identique") || normaliserLigne(a) === normaliserLigne(b)) {
    const { p, ea, eb } = region(a, b);
    if (!actif("typo-chiffre") || (!toucheUnChiffre(a, p, ea) && !toucheUnChiffre(b, p, eb))) {
      return null;
    }
    return raison("la typographie change à côté d'un chiffre");
  }

  // Cas 2 : orthographe d'un nom propre.
  if (nomPropreCorrige(a, b, langue, faits, options.chapitre ?? "", actif)) return null;

  return raison("la correction n'est pas de la typographie ni l'orthographe d'un nom propre");
}
