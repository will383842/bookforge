/**
 * Une correction est-elle posée toute seule, ou proposée à l'auteur ? (5.5-A1, PR 56 sixième
 * passage, D-190.)
 *
 * On ne tente plus de PROUVER une date ou une durée à partir d'une phrase libre : cinq passages
 * l'ont essayé, chacun laissait un trou. Aucune correction qui touche un nombre ou le temps n'est
 * posée automatiquement ; elle devient une proposition (« à valider »).
 *
 * Fonction pure : ni base, ni réseau, ni horloge. La ligne avant et la ligne après sont comparées
 * mot à mot (préfixe et suffixe communs, puis plus longue suite commune) : on obtient des blocs
 * (mots retirés, mots ajoutés). Elle rend la raison d'envoyer la correction à l'auteur, ou `null`
 * si elle peut être posée seule. Dans le doute : « à valider ». Cinq conditions, une seule suffit :
 *
 * 1. un mot retiré, ajouté ou remplacé contient un chiffre, est un nombre en lettres, un nombre
 *    romain, un symbole de quantité (% € ° …) ou un mot du temps ;
 * 2. la même PHRASE (avant ou après) contient un mot du temps et le changement porte sur autre
 *    chose qu'un nom propre ou la typographie ;
 * 3. un mot ajouté qui n'est pas un mot-outil n'est pas présent dans le fait cité ;
 * 4. un mot d'ordre, de temps ou de négation change (avant, après, depuis, ne, pas, plus, sans,
 *    jamais, before, after, since, not, never…) : ces mots ne sont pas des mots-outils libres ;
 * 5. aucun fait n'est cité, ou la langue du livre n'est ni le français ni l'anglais.
 *
 * Le lexique du temps et des nombres est l'union de toutes les langues servies, quelle que soit la
 * langue du livre : il ne sert qu'à envoyer vers « à valider », un oubli y est donc moins grave,
 * car la condition 3 reste derrière.
 */

export interface FaitCite {
  claim: string;
}

interface Tok {
  t: string;
  deb: number;
  fin: number;
}

const RE_TOKEN = /[\p{L}\p{M}]+|\d+/gu;

/** « B.C. » → « BC », « J.-C. » → « jc » : les sigles se comparent d'un seul bloc. */
function normaliser(ligne: string): string {
  return ligne
    .normalize("NFC")
    .replace(/J\.?\s?-\s?C\.?/g, "jc ")
    .replace(/\b(\p{Lu})\.(\p{Lu})\.(?:(\p{Lu})\.)?/gu, (_m, a: string, b: string, c?: string) => {
      return `${a}${b}${c ?? ""} `;
    });
}

function jetons(texte: string): Tok[] {
  return [...texte.matchAll(RE_TOKEN)].map((m) => ({
    t: m[0],
    deb: m.index ?? 0,
    fin: (m.index ?? 0) + m[0].length,
  }));
}

const sansAccent = (s: string): string => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const sansS = (s: string): string => (s.endsWith("s") ? s.slice(0, -1) : s);
const liste = (mots: string): string[] => mots.split(" ");

/* ------------------------------------------------------------------ lexique */

const MOIS = liste(
  "janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre " +
    "january february march april may june july august september october november december " +
    "januar februar marz juni juli oktober dezember enero febrero marzo abril mayo junio julio " +
    "agosto septiembre octubre noviembre diciembre gennaio febbraio aprile maggio giugno luglio " +
    "settembre ottobre dicembre januari februari maart mei augustus janeiro fevereiro marco maio " +
    "junho julho setembro outubro novembro dezembro desember " +
    "janv fevr avr juil sept oct nov dec jan feb mar apr jun jul aug sep",
);

const JOURS_SAISONS = liste(
  "lundi mardi mercredi jeudi vendredi samedi dimanche monday tuesday wednesday thursday friday " +
    "saturday sunday montag dienstag mittwoch donnerstag freitag samstag sonntag lunes martes " +
    "miercoles jueves viernes sabado domingo lunedi martedi mercoledi giovedi venerdi sabato " +
    "domenica maandag dinsdag woensdag donderdag vrijdag zaterdag zondag segunda terca quarta " +
    "quinta sexta " +
    "printemps automne hiver spring summer autumn fall winter fruhling sommer herbst primavera " +
    "verano otono invierno estate inverno lente zomer herfst winter primavera outono",
);

const DUREES = liste(
  // français
  "siecle decennie annee an ans trimestre semestre mois semaine jour jours saison debut fin mi " +
    "avant apres vers depuis jusque jusqu veille lendemain hier demain aujourd dernier " +
    "derniere prochain prochaine matin soir midi minuit nuit nuits recemment jadis heure minute " +
    "seconde tot tard autrefois desormais bientot longtemps deja naguere quinquennat septennat " +
    "millenaire lustre pendant durant lors puis ensuite alors h min hrs hr " +
    // anglais
    "century centuries decade year years ago late early earlier later before after since until " +
    "till last next bc bce ad ce week month day days season quarter mid yesterday tomorrow today " +
    "morning evening noon midnight night nights recently hour minute second soon once already " +
    "still yet ever formerly previously subsequently then during while " +
    // allemand, espagnol, italien, néerlandais, portugais, norvégien
    "jahr jahre jahrhundert jahrzehnt monat woche tag tage nacht nachte stunde sekunde fruh " +
    "fruher spater vor nach seit bis gestern heute siglo decada ano anos semana dia dias noche " +
    "antes despues desde hasta ayer hoy temprano secolo decennio anno anni mese settimana giorno " +
    "notte dopo fino ieri oggi eeuw jaar maand dag voor sinds gisteren seculo noite depois " +
    "ontem hoje amanha aar maned uke natt etter siden",
);

const NOMBRES_LETTRES = liste(
  "zero deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize " +
    "vingt trente quarante cinquante soixante septante octante nonante cent cents mil mille " +
    "million milliard premier premiere second demi demie double triple moitie quart tiers " +
    "plusieurs quelques " +
    "one two three four five seven eight nine ten eleven twelve thirteen fourteen fifteen " +
    "sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety " +
    "hundred thousand billion first third fourth fifth sixth seventh eighth ninth tenth half " +
    "dozen few several both " +
    "eins zwei drei funf sechs sieben acht neun zehn elf zwolf zwanzig dreissig hundert tausend " +
    "uno dos cuatro cinco seis siete ocho nueve diez veinte treinta cien due tre quattro " +
    "cinque sei sette otto nove dieci venti trenta cento een twee drie vijf zes zeven negen " +
    "tien twintig honderd duizend um dois quatro cinco sete oito dez vinte cem",
);

const MOTS_TEMPS: ReadonlySet<string> = new Set([...MOIS, ...JOURS_SAISONS, ...DUREES]);
const MOTS_NOMBRES: ReadonlySet<string> = new Set(NOMBRES_LETTRES);

const RE_ROMAIN = /^[IVXLCDM]+(?:e|er|ere|eme|ème|th|st|nd|rd)?$/;
const RE_ORDINAL_LETTRES = /ieme$|^\p{L}+aines?$/u;
const SYMBOLES = /[%€$£¥°‰]/g;

/** Mot du temps : lexique, ou nombre de quatre chiffres lu comme une année. L'oubli est rattrapé par la condition 3. */
function estTemps(mot: string, precedent: string): boolean {
  if (/^\d{4}$/.test(mot) || mot.toLowerCase() === "dès") return true;
  const n = sansAccent(mot);
  if (MOTS_TEMPS.has(n) || MOTS_TEMPS.has(sansS(n))) return true;
  // « été » seul est un participe : saison seulement après « l' », « cet » ou « d' ».
  return n === "ete" && ["l", "cet", "d"].includes(sansAccent(precedent));
}

/** Nombre : chiffre, nombre en lettres, ordinal en lettres, centaine, chiffre romain. */
function estNombre(mot: string): boolean {
  if (/\d/.test(mot) || RE_ROMAIN.test(mot)) return true;
  const n = sansAccent(mot);
  if (MOTS_NOMBRES.has(n) || MOTS_NOMBRES.has(sansS(n))) return true;
  return RE_ORDINAL_LETTRES.test(n) && n.length > 5;
}

/** Mot du temps ou nombre (condition 1). */
const estTempsOuNombre = (mot: string, precedent: string): boolean =>
  estNombre(mot) || estTemps(mot, precedent);

/** Mots d'ordre, de temps ou de négation : jamais des mots-outils libres (condition 4). */
const ORDRE_NEGATION: ReadonlySet<string> = new Set(
  liste(
    "avant apres depuis jusque jusqu vers entre pendant lors durant puis ensuite alors " +
      "ne n pas plus sans jamais non rien aucun aucune ni " +
      "before after since until till not no never nor none neither without during then",
  ),
);

/** Mots-outils : articles, prépositions, conjonctions, auxiliaires. Liste courte et fermée. */
const MOTS_OUTILS: ReadonlySet<string> = new Set(
  liste(
    "le la les l un une des du de d a au aux en et ou mais donc or car ce cet cette ces il elle " +
      "ils elles on y se s sa son ses leur leurs que qu qui dont est sont etait etaient ete " +
      "etre ont avait avaient avoir fut sur sous par avec chez " +
      "the a an and but or of to in on at for with by from is are was were be been has have " +
      "had that this these those as it its their his her",
  ),
);

/* ------------------------------------------------------------------- blocs */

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
  const at = (i: number, j: number): number => lcs[i]?.[j] ?? 0;
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      (lcs[i] as number[])[j] = egal(p + i, p + j)
        ? at(i + 1, j + 1) + 1
        : Math.max(at(i + 1, j), at(i, j + 1));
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
    } else if (at(i + 1, j) >= at(i, j + 1)) i += 1;
    else j += 1;
  }
  fermer(n, m);
  return blocs;
}

/* ------------------------------------------------------------------ phrase */

/** Début et fin de la phrase qui contient la position `pos` du texte. */
function phraseA(texte: string, pos: number): string {
  const FIN = /[.!?…](?=[\s"»”’')\]]|$)/g;
  let debut = 0;
  let fin = texte.length;
  for (const m of texte.matchAll(FIN)) {
    const i = m.index ?? 0;
    if (i < pos) debut = i + 1;
    else {
      fin = i + 1;
      break;
    }
  }
  return texte.slice(debut, fin);
}

/** Vrai si le jeton `i` est à la place d'un début de phrase (la majuscule n'y prouve rien). */
function debutDePhrase(texte: string, toks: readonly Tok[], i: number): boolean {
  const avant = texte.slice(0, toks[i]?.deb ?? 0).replace(/[\s"«“‘'(\[]+$/u, "");
  if (/(?:^|[^\p{L}])(?:\p{L}|mme|mlle|dr|pr|st|ste|mr|mrs|ms|prof)\.$/iu.test(avant)) return false;
  return avant === "" || /[.!?…:\n]$/.test(avant);
}

/**
 * Nom propre : majuscule hors début de phrase ; en début de phrase, la majuscule ne prouve rien,
 * sauf si le fait cité écrit ce mot avec une majuscule ailleurs qu'en début de phrase.
 */
const estNomPropre = (
  toks: readonly Tok[],
  texte: string,
  i: number,
  majusculesFaits: ReadonlySet<string>,
): boolean => {
  const mot = toks[i]?.t ?? "";
  const premier = mot.charAt(0);
  if (premier === premier.toLowerCase() || /\d/.test(mot)) return false;
  return !debutDePhrase(texte, toks, i) || majusculesFaits.has(sansAccent(mot));
};

/* -------------------------------------------------------------- la décision */

export const MOTIF_A_VALIDER = "à valider par l'auteur";

const raison = (detail: string): string => `${MOTIF_A_VALIDER} : ${detail}`;

/**
 * Rend la raison pour laquelle la correction `avant` → `apres` (deux lignes entières) doit être
 * proposée à l'auteur, ou `null` si elle peut être posée seule. `faits` : les faits CITÉS par le
 * constat (liste vide = aucun fait cité).
 */
export function aValider(
  avant: string,
  apres: string,
  langue: string,
  faits: readonly FaitCite[],
  /** Pour les tests seulement : conditions (1 à 5) mises de côté, afin de prouver que chacune sert. */
  sans: ReadonlySet<number> = new Set(),
): string | null {
  const actif = (n: number): boolean => !sans.has(n);
  if (actif(5) && !/^(fr|en)/i.test(langue)) {
    return raison(`la langue « ${langue} » n'est lue ni en français ni en anglais`);
  }
  if (actif(5) && faits.length === 0) return raison("aucun fait n'est cité");

  const tA = normaliser(avant);
  const tB = normaliser(apres);
  const A = jetons(tA);
  const B = jetons(tB);

  // Symboles de quantité : leur suite doit être la même avant et après.
  const sym = (t: string): string => (t.match(SYMBOLES) ?? []).join("");
  if (actif(1) && sym(tA) !== sym(tB)) return raison("un symbole de quantité change");

  const motsFaits = new Set<string>();
  const majusculesFaits = new Set<string>();
  for (const f of faits) {
    const texteFait = f.claim.normalize("NFC");
    const toksFait = jetons(texteFait);
    toksFait.forEach((t, k) => {
      motsFaits.add(sansAccent(t.t));
      if (estNomPropre(toksFait, texteFait, k, new Set())) majusculesFaits.add(sansAccent(t.t));
    });
  }

  for (const b of blocsDe(A, B)) {
    const retires = A.slice(b.a0, b.a1);
    const ajoutes = B.slice(b.b0, b.b1);
    // Accents et majuscules seuls : typographie.
    const cle = (l: readonly Tok[]): string => l.map((k) => sansAccent(k.t)).join(" ");
    if (cle(retires) === cle(ajoutes)) continue;

    let tempsDansBloc = false;
    const examiner = (toks: readonly Tok[], debut: number, fin: number): string | null => {
      for (let i = debut; i < fin; i += 1) {
        const mot = toks[i]?.t ?? "";
        const n = sansAccent(mot);
        const precedent = toks[i - 1]?.t ?? "";
        if (actif(4) && ORDRE_NEGATION.has(n)) {
          return raison(`le mot d'ordre, de temps ou de négation « ${mot} » change`);
        }
        if (estTempsOuNombre(mot, precedent)) {
          tempsDansBloc = true;
          if (actif(1)) return raison(`le mot « ${mot} » est un nombre ou un mot du temps`);
        }
      }
      return null;
    };
    const r1 = examiner(A, b.a0, b.a1) ?? examiner(B, b.b0, b.b1);
    if (r1 !== null) return r1;

    // Condition 3 : un mot ajouté, hors mots-outils, doit être dans le fait cité.
    for (const k of actif(3) ? ajoutes : []) {
      const n = sansAccent(k.t);
      if (MOTS_OUTILS.has(n)) continue;
      if (!motsFaits.has(n)) return raison(`le mot ajouté « ${k.t} » n'est pas dans le fait cité`);
    }

    // Condition 2 : une phrase qui parle du temps ne change que par un nom propre.
    if (actif(2) && !tempsDansBloc) {
      const posA = A[b.a0]?.deb ?? A[b.a0 - 1]?.fin ?? 0;
      const posB = B[b.b0]?.deb ?? B[b.b0 - 1]?.fin ?? 0;
      const phrases: [string, number][] = [
        [phraseA(tA, posA), posA],
        [phraseA(tB, posB), posB],
      ];
      const parleDuTemps = phrases.some(([p]) =>
        jetons(p).some((k, i, l) => estTemps(k.t, l[i - 1]?.t ?? "")),
      );
      if (parleDuTemps) {
        const proprePartout =
          retires.every((k) => k.t.charAt(0) !== k.t.charAt(0).toLowerCase() && !/\d/.test(k.t)) &&
          ajoutes.every((_k, i) => estNomPropre(B, tB, b.b0 + i, majusculesFaits)) &&
          retires.length + ajoutes.length > 0;
        if (!proprePartout) {
          return raison("la phrase parle du temps et le changement n'est pas un nom propre");
        }
      }
    }
  }
  return null;
}
