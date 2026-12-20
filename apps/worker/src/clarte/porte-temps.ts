/**
 * La porte du temps (5.5-A1, PR 56 quatrième passage, D-190).
 *
 * On n'allonge plus aucune liste d'exceptions : une correction qui touche au temps n'est acceptée
 * que sous UNE forme exacte ; tout le reste est refusé et signalé. Une correction refusée se voit,
 * une date fausse non.
 *
 * Fonction pure : ni base, ni réseau, ni horloge. Elle compare la ligne avant et la ligne après
 * mot à mot (préfixe et suffixe communs, puis plus longue suite commune), ce qui donne des blocs
 * remplacés (mots retirés, mots ajoutés), puis applique les règles ci-dessous.
 *
 * 1. Un bloc contient un « mot du temps » ou un nombre, et l'une des deux lignes contient un mot
 *    du temps : la correction n'est acceptée que si
 *    - il n'y a qu'un seul bloc dans la ligne ;
 *    - élargi à la date entière, le bloc remplace UNE date canonique par UNE date canonique de la
 *      MÊME forme (« jour mois année », « mois année », « en année », « month day, year ») ;
 *    - les deux mots avant et les deux mots après la date sont identiques et ne sont ni un mot du
 *      temps ni un nombre (hors « le », « en », « in », « on ») ;
 *    - la nouvelle date est ENTIÈREMENT celle d'un fait, et ce fait ne contient qu'une seule
 *      date, lisible d'une seule façon (« 03/04/2021 » ne prouve rien).
 * 2. Aucun bloc ne contient de mot du temps ni de nombre : les dates de la ligne restent
 *    identiques, au même rang, et leurs deux mots voisins de chaque côté sont inchangés.
 * 3. Aucune des deux lignes ne contient de mot du temps : un nombre ajouté doit se trouver dans un
 *    fait, suivi du MÊME mot (« 1950 élèves » prouve « 1950 élèves », jamais « ouvert en 1950 »).
 *
 * Choix de lecture : un nombre de 1000 à 2100 est un nombre pour déclencher la règle 1 (il est
 * dans le bloc), mais il ne rend la ligne « temporelle » que dans une date canonique (« en 2021 »,
 * « mars 2021 »…). Sans cela « 1500 élèves » vers « 1950 élèves » serait refusé.
 */

export const MOTIF_TEMPS = "date ou durée à vérifier à la main";

export interface FaitTemps {
  claim: string;
  /** Champ `date` du fait : `2021-04-03`, `2021-04` ou `2021`. */
  date?: string;
}

/* ------------------------------------------------------------------ mots */

interface Tok {
  t: string;
  deb: number;
  fin: number;
}

const ESP = " \u00a0\u202f\u2009";
const RE_TOKEN = new RegExp(
  [
    "J\\.-C\\.?",
    "\\d{1,4}[/.-]\\d{1,2}[/.-]\\d{1,4}",
    "\\d{1,2}/\\d{4}",
    "\\d+(?:er|ère|re|e|ème|ᵉ|st|nd|rd|th)(?![\\p{L}\\d])",
    `\\d{1,3}(?:[${ESP},]\\d{3}(?!\\d))+(?:[.,]\\d+)?`,
    "\\d+(?:[.,]\\d+)?",
    "[\\p{L}\\p{M}]+",
  ].join("|"),
  "gu",
);

function jetons(ligne: string): Tok[] {
  const texte = ligne.normalize("NFC");
  return [...texte.matchAll(RE_TOKEN)].map((m) => ({
    t: m[0].replace(/\.$/, ""),
    deb: m.index ?? 0,
    fin: (m.index ?? 0) + m[0].length,
  }));
}

const sansAccent = (s: string): string => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/* ------------------------------------------------------------------ mois */

const MOIS_PAR_LANGUE: readonly (readonly string[])[] = [
  "janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre".split(" "),
  "january february march april may june july august september october november december".split(
    " ",
  ),
  "januar februar marz april mai juni juli august september oktober november dezember".split(" "),
  "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(
    " ",
  ),
  "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre".split(
    " ",
  ),
  "januari februari maart april mei juni juli augustus september oktober november december".split(
    " ",
  ),
  "janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro".split(
    " ",
  ),
  "januar februar mars april mai juni juli august september oktober november desember".split(" "),
];
/** Mots courants qui sont le début d'un nom de mois : jamais lus comme un mois. */
const PAS_UN_MOIS = new Set(["des", "set", "mar."]);

/** Mot (sans accent, minuscule) → numéro du mois ; 0 quand l'abréviation est ambiguë. */
const MOIS: ReadonlyMap<string, number> = (() => {
  const vus = new Map<string, Set<number>>();
  const ajouter = (mot: string, n: number): void => {
    const s = vus.get(mot) ?? new Set<number>();
    s.add(n);
    vus.set(mot, s);
  };
  for (const liste of MOIS_PAR_LANGUE) {
    liste.forEach((nom, i) => {
      for (let l = 3; l <= nom.length; l += 1) {
        const prefixe = nom.slice(0, l);
        if (!PAS_UN_MOIS.has(prefixe)) ajouter(prefixe, i + 1);
      }
    });
  }
  ajouter("mrt", 3);
  ajouter("maerz", 3);
  ajouter("janner", 1);
  ajouter("setiembre", 9);
  const sortie = new Map<string, number>();
  for (const [mot, s] of vus) sortie.set(mot, s.size === 1 ? ([...s][0] ?? 0) : 0);
  return sortie;
})();

const estMois = (t: string): boolean => MOIS.has(sansAccent(t));
/**
 * Mois des dates canoniques : français et anglais seulement. Un mois d'une autre langue est un
 * mot du temps, mais jamais une date canonique : une correction qui le touche est refusée.
 */
const MOIS_CANON: ReadonlyMap<string, number> = (() => {
  const sortie = new Map<string, Set<number>>();
  for (const liste of MOIS_PAR_LANGUE.slice(0, 2)) {
    liste.forEach((nom, i) => {
      for (let l = 3; l <= nom.length; l += 1) {
        const prefixe = nom.slice(0, l);
        if (PAS_UN_MOIS.has(prefixe)) continue;
        const s = sortie.get(prefixe) ?? new Set<number>();
        s.add(i + 1);
        sortie.set(prefixe, s);
      }
    });
  }
  return new Map([...sortie].map(([k, v]) => [k, v.size === 1 ? ([...v][0] ?? 0) : 0]));
})();
const estMoisCanon = (t: string): boolean => MOIS_CANON.has(sansAccent(t));
const numeroMois = (t: string): number => MOIS_CANON.get(sansAccent(t)) ?? 0;

/* --------------------------------------------------------------- lexique */

const LEXIQUE_FR = new Set(
  (
    "siecle decennie annee an trimestre semestre mois semaine jour saison debut fin mi avant apres " +
    "vers depuis jusque jusqu veille lendemain hier demain dernier derniere prochain prochaine " +
    "av apr j.-c matin soir midi minuit recemment jadis heure minute seconde"
  ).split(" "),
);
const LEXIQUE_EN = new Set(
  (
    "century decade year ago late early before after since until last next bc ad week month day " +
    "season quarter mid yesterday tomorrow morning evening noon midnight recently hour minute " +
    "second"
  ).split(" "),
);

const NOMBRES_LETTRES = new Set(
  (
    "deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize vingt " +
    "trente quarante cinquante soixante cent mille million milliard premier premiere second " +
    "seconde two three four five six seven eight nine ten eleven twelve thirteen fourteen " +
    "fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty " +
    "ninety hundred thousand first third fourth fifth sixth seventh eighth ninth tenth " +
    "eleventh twelfth twentieth thirtieth hundredth thousandth"
  ).split(" "),
);

/** Mots courants qui s'écrivent comme un chiffre romain suivi de « e » : jamais un ordinal. */
const MOTS_COURANTS_ROMAINS = new Set(["vie", "lie", "mie", "die", "xie", "mime", "dime"]);

const RE_ROMAIN = /^m{0,3}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/;

const sansS = (s: string): string => (s.endsWith("s") ? s.slice(0, -1) : s);

const estChiffre = (t: string): boolean => /^\d/.test(t);
const estDateChiffres = (t: string): boolean =>
  /^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}$|^\d{1,2}\/\d{4}$/.test(t);

function estNombreEnLettres(t: string): boolean {
  const n = sansAccent(t);
  if (NOMBRES_LETTRES.has(n) || NOMBRES_LETTRES.has(sansS(n))) return true;
  return /ieme$/.test(n) && n.length > 5;
}

/** Un nombre : en chiffres (ordinal compris) ou en lettres. */
const estNombre = (t: string): boolean => estChiffre(t) || estNombreEnLettres(t);

/** Indices des jetons qui sont des mots du temps (la règle « il y a » couvre trois jetons). */
function indicesTemps(toks: readonly Tok[], langue: string): Set<number> {
  const anglais = /^en/i.test(langue);
  const lex = anglais ? LEXIQUE_EN : LEXIQUE_FR;
  const sortie = new Set<number>();
  toks.forEach((k, i) => {
    const n = sansAccent(k.t);
    const brut = k.t.toLowerCase();
    if (
      lex.has(n) ||
      lex.has(sansS(n)) ||
      (!anglais && brut === "dès") ||
      estMois(k.t) ||
      estDateChiffres(k.t) ||
      (/^\d+(?:er|ère|re|e|ème|ᵉ|st|nd|rd|th)$/.test(brut) && estChiffre(brut))
    ) {
      sortie.add(i);
      return;
    }
    const suite = toks[i + 1] === undefined ? "" : sansAccent(toks[i + 1]?.t ?? "");
    const racine = n.replace(/(?:eme|ere|er|e)$/, "");
    const romainOrdinal =
      racine !== n &&
      racine.length >= 2 &&
      !MOTS_COURANTS_ROMAINS.has(n) &&
      /^[ivxlcdm]+$/.test(racine) &&
      RE_ROMAIN.test(racine);
    const romainSiecle =
      RE_ROMAIN.test(n) && n !== "" && /^(?:siecles?|centur(?:y|ies))$/.test(suite);
    if (romainOrdinal || romainSiecle) sortie.add(i);
  });
  const mots = toks.map((k) => sansAccent(k.t));
  for (let i = 0; i + 2 < mots.length; i += 1) {
    if (mots[i] === "il" && mots[i + 1] === "y" && mots[i + 2] === "a") {
      sortie.add(i);
      sortie.add(i + 1);
      sortie.add(i + 2);
    }
  }
  return sortie;
}

/* ------------------------------------------------------------ dates */

type Forme = "jma" | "ma" | "ea" | "mja";

interface DateCanon {
  forme: Forme;
  /** Jetons [deb, fin[. */
  deb: number;
  fin: number;
  j?: number;
  m: number;
  a: number;
}

const estAnnee = (t: string): boolean => /^\d{4}$/.test(t);
/** Un nombre de 1000 à 2100 écrit sans séparateur de milliers est TOUJOURS une année. */
const estAnneeProbable = (t: string): boolean =>
  estAnnee(t) && Number(t) >= 1000 && Number(t) <= 2100;
const estJour = (t: string): boolean => /^(?:\d{1,2}|1er)$/.test(t);
const jourDe = (t: string): number => (t === "1er" ? 1 : Number(t));
const jourValide = (t: string): boolean => estJour(t) && jourDe(t) >= 1 && jourDe(t) <= 31;

/** Les dates canoniques d'une ligne : une des quatre formes, rien d'autre. */
function datesCanoniques(texte: string, toks: readonly Tok[]): DateCanon[] {
  const sortie: DateCanon[] = [];
  const t = (i: number): string => toks[i]?.t ?? "";
  for (let i = 0; i < toks.length;) {
    if (jourValide(t(i)) && estMoisCanon(t(i + 1)) && estAnnee(t(i + 2))) {
      sortie.push({
        forme: "jma",
        deb: i,
        fin: i + 3,
        j: jourDe(t(i)),
        m: numeroMois(t(i + 1)),
        a: Number(t(i + 2)),
      });
      i += 3;
    } else if (
      estMoisCanon(t(i)) &&
      /^\d{1,2}$/.test(t(i + 1)) &&
      jourValide(t(i + 1)) &&
      estAnnee(t(i + 2)) &&
      texte.slice(toks[i + 1]?.fin ?? 0, toks[i + 2]?.deb ?? 0).trim() === ","
    ) {
      sortie.push({
        forme: "mja",
        deb: i,
        fin: i + 3,
        j: Number(t(i + 1)),
        m: numeroMois(t(i)),
        a: Number(t(i + 2)),
      });
      i += 3;
    } else if (estMoisCanon(t(i)) && estAnnee(t(i + 1))) {
      sortie.push({ forme: "ma", deb: i, fin: i + 2, m: numeroMois(t(i)), a: Number(t(i + 1)) });
      i += 2;
    } else if (/^(?:en|in)$/i.test(t(i)) && estAnnee(t(i + 1))) {
      sortie.push({ forme: "ea", deb: i, fin: i + 2, m: 0, a: Number(t(i + 1)) });
      i += 2;
    } else i += 1;
  }
  return sortie;
}

/** Clé d'une date : jour, mois et année, sans la forme. */
const cleDate = (d: { j?: number | undefined; m: number; a: number }): string =>
  `${d.j ?? "-"}/${d.m === 0 && d.j === undefined ? "-" : d.m}/${d.a}`;

/** « 2021-04-03 », « 2021-04 », « 2021 » : la date portée par le champ d'un fait. */
function cleDuChamp(date: string): string | null {
  const m = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2})(?:T.*)?)?)?$/.exec(date.trim());
  if (m === null) return null;
  const mois = m[2] === undefined ? 0 : Number(m[2]);
  const jour = m[3] === undefined ? undefined : Number(m[3]);
  if (mois > 12 || (jour !== undefined && (jour < 1 || jour > 31))) return null;
  return cleDate({ j: jour, m: mois, a: Number(m[1]) });
}

/**
 * Les dates d'un fait, en clés. Une date en chiffres (« 03/04/2021 ») vaut un marqueur qui ne
 * correspond à rien : elle ne prouve rien et rend le fait illisible.
 */
function datesDuFait(fait: FaitTemps): string[] {
  const toks = jetons(fait.claim);
  const cles = datesCanoniques(fait.claim.normalize("NFC"), toks).map((d) => cleDate(d));
  toks.forEach((k, i) => {
    if (!estDateChiffres(k.t)) return;
    // Seule la date ISO (« 2021-03-04 ») se lit d'une seule façon ; « 03/04/2021 » ne prouve rien.
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(k.t);
    const cle = iso === null ? null : cleDuChamp(k.t);
    cles.push(cle ?? `chiffres#${i}`);
  });
  if (fait.date !== undefined) cles.push(cleDuChamp(fait.date) ?? "champ#illisible");
  return [...new Set(cles)];
}

/**
 * Le fait subit la même rigueur que le livre : il ne prouve une date que si, cette date ôtée, il
 * ne contient AUCUN mot du temps, AUCUN autre nombre de 1000 à 2100, et si `voisinFautif`
 * appliqué à la date rend null (« du 3 au 5 mai 2021 », « avant mars 2021 » ne prouvent rien).
 */
function faitNet(fait: FaitTemps, cle: string, langue: string): boolean {
  const texte = fait.claim.normalize("NFC");
  const toks = jetons(texte);
  const temps = indicesTemps(toks, langue);
  const iso = toks.findIndex((k) => /^\d{4}-\d{1,2}-\d{1,2}$/.test(k.t) && cleDuChamp(k.t) === cle);
  const date: { deb: number; fin: number } | undefined =
    datesCanoniques(texte, toks).find((d) => cleDate(d) === cle) ??
    (iso >= 0 ? { deb: iso, fin: iso + 1 } : undefined);
  const dedans = (i: number): boolean => date !== undefined && i >= date.deb && i < date.fin;
  for (const i of temps) if (!dedans(i)) return false;
  for (let i = 0; i < toks.length; i += 1) {
    const t = toks[i]?.t ?? "";
    if (dedans(i) || !estAnneeProbable(t)) continue;
    return false;
  }
  // Une date ISO (avec ou sans heure) se lit d'un seul bloc : ses voisins sont l'heure.
  if (date === undefined || iso >= 0) return true;
  return voisinFautif(toks, temps, date.deb, date.fin) === null;
}

/** La date `d` est ENTIÈREMENT celle d'UN fait net qui ne contient qu'une date. */
function preuveDeDate(d: DateCanon, faits: readonly FaitTemps[], langue: string): boolean {
  if (d.m === 0 && d.forme !== "ea") return false;
  const cle = cleDate(d);
  return faits.some((f) => {
    const dates = datesDuFait(f);
    return dates.length === 1 && dates[0] === cle && faitNet(f, cle, langue);
  });
}

/* ------------------------------------------------------------------ diff */

interface Bloc {
  a0: number;
  a1: number;
  b0: number;
  b1: number;
}

/** Blocs remplacés entre deux suites de jetons : préfixe et suffixe communs, puis plus longue suite commune. */
function blocsDe(A: readonly Tok[], B: readonly Tok[]): Bloc[] {
  const egal = (i: number, j: number): boolean => A[i]?.t === B[j]?.t;
  let p = 0;
  while (p < A.length && p < B.length && egal(p, p)) p += 1;
  let s = 0;
  while (s < A.length - p && s < B.length - p && egal(A.length - 1 - s, B.length - 1 - s)) s += 1;
  const n = A.length - p - s;
  const m = B.length - p - s;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      const ligne = lcs[i] as number[];
      ligne[j] = egal(p + i, p + j)
        ? ((lcs[i + 1] as number[])[j + 1] ?? 0) + 1
        : Math.max((lcs[i + 1] as number[])[j] ?? 0, ligne[j + 1] ?? 0);
    }
  }
  const blocs: Bloc[] = [];
  let i = 0;
  let j = 0;
  let a0 = 0;
  let b0 = 0;
  const fermer = (a1: number, b1: number): void => {
    if (a1 > a0 || b1 > b0) blocs.push({ a0: p + a0, a1: p + a1, b0: p + b0, b1: p + b1 });
  };
  while (i < n && j < m) {
    if (egal(p + i, p + j)) {
      fermer(i, j);
      i += 1;
      j += 1;
      a0 = i;
      b0 = j;
    } else if (((lcs[i + 1] as number[])[j] ?? 0) >= ((lcs[i] as number[])[j + 1] ?? 0)) i += 1;
    else j += 1;
  }
  fermer(n, m);
  return blocs;
}

/* ------------------------------------------------------------- la porte */

const refus = (detail: string): string => `${MOTIF_TEMPS} : ${detail}`;
const NEUTRES = new Set(["le", "en", "in", "on"]);

function motTempsOuNombre(
  toks: readonly Tok[],
  temps: ReadonlySet<number>,
  de: number,
  a: number,
): boolean {
  for (let i = de; i < a; i += 1) {
    if (temps.has(i) || estNombre(toks[i]?.t ?? "")) return true;
  }
  return false;
}

/** Mots du temps ou nombres parmi les deux mots avant et les deux mots après `[deb, fin[`. */
function voisinFautif(
  toks: readonly Tok[],
  temps: ReadonlySet<number>,
  deb: number,
  fin: number,
): string | null {
  const indices = [deb - 2, deb - 1, fin, fin + 1].filter((i) => i >= 0 && i < toks.length);
  for (const i of indices) {
    const mot = toks[i]?.t ?? "";
    if (NEUTRES.has(mot.toLowerCase())) continue;
    if (temps.has(i) || estNombre(mot)) return mot;
  }
  return null;
}

function valeurNombre(t: string): string {
  return t.replace(new RegExp(`[${ESP}]`, "g"), "").replace(",", ".");
}

/**
 * Le mot qui suit le jeton `i` dans la même proposition : « % » s'il suit le nombre, rien si une
 * ponctuation (point, virgule, parenthèse, guillemet…) les sépare ou si le texte s'arrête.
 */
function motSuivant(texte: string, toks: readonly Tok[], i: number): string {
  const fin = toks[i]?.fin ?? 0;
  const suite = toks[i + 1];
  const entre = texte.slice(fin, suite === undefined ? texte.length : suite.deb);
  if (/^[\s\u00a0\u202f\u2009]*%/.test(entre)) return "%";
  if (/[.!?…;:,()«»"“”\n]/.test(entre) || suite === undefined) return "";
  return sansAccent(suite.t);
}

/** Règle 3 : un nombre ajouté se trouve dans un fait, suivi du MÊME mot (non vide). */
function nombresProuves(
  apres: string,
  B: readonly Tok[],
  blocs: readonly Bloc[],
  faits: readonly FaitTemps[],
): string | null {
  const texteB = apres.normalize("NFC");
  const lus = faits.map((f) => ({ texte: f.claim.normalize("NFC"), toks: jetons(f.claim) }));
  const valeur = (t: string): string => (estChiffre(t) ? valeurNombre(t) : sansAccent(t));
  for (const b of blocs) {
    for (let i = b.b0; i < b.b1; i += 1) {
      const t = B[i]?.t ?? "";
      if (!estNombre(t)) continue;
      const suivant = motSuivant(texteB, B, i);
      // Un mot vide (ponctuation, fin de texte) n'est jamais une preuve.
      if (suivant === "") return refus(`le nombre « ${t} » n'est suivi d'aucun mot`);
      const trouve = lus.some(({ texte, toks }) =>
        toks.some((k, j) => valeur(k.t) === valeur(t) && motSuivant(texte, toks, j) === suivant),
      );
      if (!trouve) return refus(`le nombre « ${t} » ne figure dans aucun fait suivi du même mot`);
    }
  }
  return null;
}

/** Règle 2 : les dates de la ligne et leurs deux mots voisins ne bougent pas. */
function datesInchangees(
  avant: string,
  apres: string,
  A: readonly Tok[],
  B: readonly Tok[],
  blocs: readonly Bloc[],
  tempsA: ReadonlySet<number>,
  tempsB: ReadonlySet<number>,
): string | null {
  const liste = (
    texte: string,
    toks: readonly Tok[],
  ): { deb: number; fin: number; cle: string }[] => {
    const canon = datesCanoniques(texte, toks).map((d) => ({
      deb: d.deb,
      fin: d.fin,
      cle: toks
        .slice(d.deb, d.fin)
        .map((k) => k.t)
        .join(" "),
    }));
    const chiffres = toks
      .map((k, i) => ({ k, i }))
      .filter((x) => estDateChiffres(x.k.t))
      .map((x) => ({ deb: x.i, fin: x.i + 1, cle: x.k.t }));
    return [...canon, ...chiffres].sort((x, y) => x.deb - y.deb);
  };
  // Tout mot du temps gèle ses deux mots voisins de chaque côté, comme une date.
  const gels = (temps: ReadonlySet<number>): { deb: number; fin: number }[] =>
    [...temps].map((i) => ({ deb: i, fin: i + 1 }));
  const dA = liste(avant.normalize("NFC"), A);
  const dB = liste(apres.normalize("NFC"), B);
  if (dA.length !== dB.length || dA.some((d, i) => d.cle !== dB[i]?.cle)) {
    return refus("les dates de la ligne ne sont pas restées identiques");
  }
  const touche = (
    dates: readonly { deb: number; fin: number }[],
    bornes: readonly [number, number][],
  ): boolean =>
    dates.some((d) =>
      bornes.some(([x, y]) =>
        x === y ? x > d.deb - 2 && x < d.fin + 2 : x < d.fin + 2 && y > d.deb - 2,
      ),
    );
  if (
    touche(
      [...dA, ...gels(tempsA)],
      blocs.map((b) => [b.a0, b.a1]),
    ) ||
    touche(
      [...dB, ...gels(tempsB)],
      blocs.map((b) => [b.b0, b.b1]),
    )
  ) {
    return refus("un mot voisin d'une date ou d'un mot du temps a changé");
  }
  return null;
}

/**
 * La porte. Rend `null` si la correction du temps est acceptée sous la forme exacte, sinon le
 * motif de refus (toujours « date ou durée à vérifier à la main », suivi du détail).
 */
export function porteDuTemps(
  avant: string,
  apres: string,
  langue: string,
  faits: readonly FaitTemps[],
): string | null {
  const A = jetons(avant);
  const B = jetons(apres);
  const blocs = blocsDe(A, B);
  if (blocs.length === 0) return null;

  const tempsA = indicesTemps(A, langue);
  const tempsB = indicesTemps(B, langue);
  const textesA = avant.normalize("NFC");
  const textesB = apres.normalize("NFC");
  const datesA = datesCanoniques(textesA, A);
  const datesB = datesCanoniques(textesB, B);

  // Un nombre de 1000 à 2100 sans séparateur de milliers est TOUJOURS une année : s'il change, il
  // doit être dans une date canonique prouvée, sinon la correction est refusée.
  const anneeDansBloc = blocs.some(
    (b) =>
      A.slice(b.a0, b.a1).some((k) => estAnneeProbable(k.t)) ||
      B.slice(b.b0, b.b1).some((k) => estAnneeProbable(k.t)),
  );
  const ligneTemporelle =
    anneeDansBloc || tempsA.size > 0 || tempsB.size > 0 || datesA.length > 0 || datesB.length > 0;
  const touche = blocs.some(
    (b) => motTempsOuNombre(A, tempsA, b.a0, b.a1) || motTempsOuNombre(B, tempsB, b.b0, b.b1),
  );

  if (!touche) {
    if (!ligneTemporelle) return null;
    return datesInchangees(avant, apres, A, B, blocs, tempsA, tempsB);
  }
  if (!ligneTemporelle) return nombresProuves(apres, B, blocs, faits);

  if (blocs.length !== 1) return refus("plus d'un bloc remplacé dans la ligne");
  const b = blocs[0] as Bloc;
  const contient = (d: DateCanon, x: number, y: number): boolean =>
    x === y ? d.deb < x && x < d.fin : d.deb <= x && y <= d.fin;
  const dA = datesA.find((d) => contient(d, b.a0, b.a1));
  const dB = datesB.find((d) => contient(d, b.b0, b.b1));
  if (dA === undefined || dB === undefined) {
    return refus("le changement ne remplace pas une date entière par une date entière");
  }
  if (dA.forme !== dB.forme || dA.deb !== dB.deb) {
    return refus("les deux dates n'ont pas la même forme");
  }
  const fautif = voisinFautif(B, tempsB, dB.deb, dB.fin) ?? voisinFautif(A, tempsA, dA.deb, dA.fin);
  if (fautif !== null) {
    return refus(`le mot « ${fautif} » voisin de la date est un mot du temps ou un nombre`);
  }
  if (!preuveDeDate(dB, faits, langue)) {
    return refus(
      "la nouvelle date n'est pas entièrement celle d'un fait qui ne contient qu'une date",
    );
  }
  return null;
}

/**
 * Le texte (NFC) où les dates canoniques et les dates en chiffres sont blanchies (même longueur).
 * Les nombres qui restent ne sont pas des dates : « 1950 élèves » reste, « en 2021 » disparaît.
 */
export function retirerDatesCanoniques(texte: string): string {
  const nfc = texte.normalize("NFC");
  const toks = jetons(nfc);
  const zones: [number, number][] = datesCanoniques(nfc, toks).map((d) => [
    toks[d.deb]?.deb ?? 0,
    toks[d.fin - 1]?.fin ?? 0,
  ]);
  for (const k of toks) if (estDateChiffres(k.t)) zones.push([k.deb, k.fin]);
  let reste = nfc;
  for (const [x, y] of zones) reste = reste.slice(0, x) + " ".repeat(y - x) + reste.slice(y);
  return reste;
}
