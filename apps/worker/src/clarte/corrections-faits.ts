/**
 * Corrections de faits (5.5-A1) : les constats de W5 deviennent des éditions ancrées.
 *
 * Avant ce module, `extraireEditions` ignorait ces constats (ni `chapterId`, ni `before`, ni
 * `after`) : rien n'était corrigé et rien ne le disait. Ici, chaque constat devient soit une
 * correction, soit une entrée `nonCorriges` avec son motif. Rien n'est jamais perdu en silence.
 *
 * Module pur : ni base, ni réseau, ni horloge, ni appel IA. Les entrées ne sont pas modifiées.
 * Principe : en cas de doute, ne pas corriger et le dire. Une correction fausse abîme un livre.
 *
 * Dates : une seule règle. Les dates de la ligne avant et après le remplacement sont comparées
 * (`datesDe`) ; chaque date nouvelle doit être celle d'UN fait, lue d'un seul bloc (jour + mois +
 * année, mois + année, ou année seule). Tout le reste est refusé et signalé.
 *
 * Corrections voisines : deux corrections dont les zones élargies (le passage et le texte voisin
 * ajouté pour que `before` soit unique) se touchent ou se recouvrent ne sont jamais posées
 * ensemble. La plus grave, à égalité la première du rapport, est posée ; l'autre reste signalée
 * dans `nonCorriges` (motif `chevauchement`), au lieu d'être posée puis de faire échouer
 * `verifierCorrections`.
 *
 * Limites :
 * - Langue du livre autre que le français ou l'anglais : les mois ne sont pas lus. Aucun constat
 *   de type date ; aucune correction dont le passage, la proposition ou les mots voisins
 *   contiennent un nom de mois (table de, es, it, nl, pt, nb) ou dans laquelle une année apparaît
 *   ou disparaît ; langue hors table : tout mot nouveau à côté d'un nombre est aussi refusé.
 * - Un nombre écrit en toutes lettres (« deux cents ») n'est pas contrôlé.
 * - Supprimer une phrase peut laisser « Ce chiffre… » orphelin dans la suivante : d'où
 *   `positionsARelire`.
 * - Un mot à majuscule est comparé mot à mot, sans lemmatisation ni accords.
 * - Une espace entre deux nombres est lue comme un seul nombre (« 1 200 ») : deux nombres
 *   écrits de suite à trois chiffres passent pour un seul.
 * - Les variantes typographiques ailleurs dans le livre ne sont pas signalées : seul le passage
 *   cité est corrigé.
 */

import type { FactCheckReport, FactFinding } from "@bookforge/shared";
import { normaliserTypographie } from "@bookforge/shared";
import type { PieceEcrite } from "../context.js";
import { resoudrePiece, type AnchoredEdit } from "../edits.js";
import type { FaitPourPrompt } from "./faits.js";
import type { EtatControle } from "./inspiration.js";

export type PieceACorriger = Pick<PieceEcrite, "position" | "kind" | "title" | "content">;

export type MotifNonCorrige =
  | "passage-introuvable"
  | "passage-ambigu"
  | "phrase-incomplete"
  | "zone-protegee"
  | "valeur-absente-des-faits"
  | "sans-proposition"
  | "constat-contradictoire"
  | "chevauchement"
  | "non-tranche"
  | "sans-effet";

export interface CorrectionFait {
  position: number;
  edition: AnchoredEdit;
  constat: FactFinding;
}

export interface ConstatNonCorrige {
  claim: string;
  location: string;
  motif: MotifNonCorrige;
  detail: string;
}

export interface PlanCorrections {
  corrections: CorrectionFait[];
  nonCorriges: ConstatNonCorrige[];
  avertissements: string[];
}

export interface ResultatCorrections {
  etat: EtatControle;
  restants: ConstatNonCorrige[];
  positionsARelire: number[];
}

/* ------------------------------------------------------------------ outils */

/** Espaces d'une phrase ou entre milliers : ordinaire, insécable, fine insécable, fine. */
const ESP = " \u00a0\u202f\u2009";
const ESPACES_MILLIERS = /[ \u00a0\u202f\u2009]/g;
/** Français et autres langues : milliers par espace, décimale « , » ou « . ». */
const NOMBRE = /\d+(?:[ \u00a0\u202f\u2009]\d{3}(?!\d))*(?:[.,]\d+)?/g;
/** Anglais : milliers par virgule (ou espace), décimale « . » seulement. */
const NOMBRE_EN = /\d{1,3}(?:[,\u00a0\u202f\u2009 ]\d{3}(?!\d))+(?:\.\d+)?|\d+(?:\.\d+)?/g;
const MOT = /[\p{L}\p{M}]+/gu;
const GRAVITE: Record<FactFinding["severity"], number> = { mineur: 0, important: 1, majeur: 2 };
const FIN_PHRASE = /[.!?…]/;
const FERMANTS = /[»”"’')\]]/;
const OUVRANTS = /[«“"‘'(\[\s]/;
const ABREVIATIONS = new Set([
  "m",
  "mm",
  "mme",
  "mlle",
  "dr",
  "pr",
  "st",
  "ste",
  "cf",
  "etc",
  "vs",
  "p",
  "n",
]);

function compter(source: string, aiguille: string): number {
  if (aiguille.length === 0) return 0;
  let total = 0;
  let index = source.indexOf(aiguille);
  while (index !== -1) {
    total += 1;
    index = source.indexOf(aiguille, index + aiguille.length);
  }
  return total;
}

const LETTRE_OU_CHIFFRE = /[\p{L}\p{N}]/u;

/**
 * Occurrences de `forme` qui ne sont pas un morceau d'un mot ou d'un nombre plus long : aucune
 * lettre ni chiffre ne touche le passage, et un nombre ne fait pas partie d'un nombre plus long
 * (« 200 euros » dans « 1 200 euros », « 5 » dans « 2,5 »).
 *
 * Limite : une espace entre deux nombres est lue comme un seul nombre (« 1 200 »), même si le
 * livre écrit deux nombres de suite.
 */
function occurrences(source: string, forme: string): number[] {
  const trouvees: number[] = [];
  if (forme.length === 0) return trouvees;
  let i = source.indexOf(forme);
  while (i !== -1) {
    const avant = source.slice(0, i);
    const apres = source.slice(i + forme.length);
    // Le trait d'union compte comme une lettre ou un chiffre aux bords : « Dupont » n'est pas
    // dans « Dupont-Martin », ni « 1939 » dans « 1939-1945 ».
    const touche =
      LETTRE_OU_CHIFFRE.test(avant.slice(-1)) ||
      LETTRE_OU_CHIFFRE.test(apres.slice(0, 1)) ||
      /[\p{L}\p{N}]-$/u.test(avant) ||
      /^-[\p{L}\p{N}]/u.test(apres);
    const debutNombre = /^\d/.test(forme);
    const finNombre = /\d$/.test(forme);
    const plusLong =
      (debutNombre &&
        (new RegExp(`\\d[${ESP}]$`).test(avant) && /^\d{3}(?!\d)/.test(forme)
          ? true
          : /\d[.,]$/.test(avant))) ||
      (finNombre && (new RegExp(`^[${ESP}]\\d{3}(?!\\d)`).test(apres) || /^[.,]\d/.test(apres)));
    if (!touche && !plusLong) trouvees.push(i);
    i = source.indexOf(forme, i + 1);
  }
  return trouvees;
}

/**
 * Les nombres d'un texte, lus d'un seul bloc selon la langue (« 1,200,000 » est un nombre en
 * anglais), avec leur signe et leur « % ». La clé porte les trois : « 5 », « -5 » et « 5 % » sont
 * trois nombres différents. `deb` et `fin` situent le nombre dans le texte.
 */
function nombresDe(texte: string, langue: string): { cle: string; deb: number; fin: number }[] {
  const anglais = /^en/i.test(langue);
  const sortie: { cle: string; deb: number; fin: number }[] = [];
  const re = new RegExp(anglais ? NOMBRE_EN : NOMBRE);
  for (const m of texte.matchAll(re)) {
    const deb = m.index ?? 0;
    const fin = deb + m[0].length;
    const valeur = anglais
      ? m[0].replace(/[,\u00a0\u202f\u2009 ]/g, "")
      : m[0].replace(ESPACES_MILLIERS, "").replace(",", ".");
    const signe =
      /[-\u2212]$/.test(texte.slice(0, deb)) &&
      !/[\p{L}\p{N}][-\u2212]$/u.test(texte.slice(0, deb));
    const pct = new RegExp(`^[${ESP}]*%`).test(texte.slice(fin));
    sortie.push({ cle: `${signe ? "-" : ""}${valeur}${pct ? " %" : ""}`, deb, fin });
  }
  return sortie;
}

const COURANTS = new Set(
  (
    "le la les l c s j m t qu un une des du de d à au aux en et ou mais donc or ni car ce cet cette ces il elle ils " +
    "elles on nous vous je tu y se sa son ses mon ma mes ton ta tes notre nos votre vos leur leurs " +
    "dans sur sous par pour avec sans chez vers entre selon si comme quand lorsque puis ensuite alors " +
    "aussi cependant pourtant ainsi enfin cela ceci ça qui que dont où tout tous toute toutes plus " +
    "moins très pas ne n peu chaque plusieurs après avant depuis pendant lors " +
    "the a an and but or so yet he she it they we you i in on at of to for with by from this that " +
    "these those his her their its our your my there then when while as if because however although " +
    "after before during since until about each every some many most all no not also still just only"
  ).split(" "),
);

/**
 * Vrai si la position `i` de `texte` commence une phrase. Les espaces, guillemets ouvrants et
 * fermants avant elle sont ignorés ; un point d'abréviation (« M. », « Dr. ») ne termine pas
 * la phrase. `parDefaut` vaut pour le début du texte : il se juge à la place réelle du livre.
 */
function debutDePhraseA(texte: string, i: number, parDefaut: boolean): boolean {
  let j = i - 1;
  while (j >= 0) {
    const c = texte.charAt(j);
    if (c === "\n") return true;
    if (OUVRANTS.test(c) || FERMANTS.test(c)) j -= 1;
    else break;
  }
  if (j < 0) return parDefaut;
  const c = texte.charAt(j);
  if (!FIN_PHRASE.test(c)) return false;
  if (c === ".") {
    const mot = /(\p{L}+)$/u.exec(texte.slice(0, j))?.[1]?.toLowerCase();
    if (mot !== undefined && (mot.length === 1 || ABREVIATIONS.has(mot))) return false;
  }
  return true;
}

/** Mots à majuscule (minuscules pour la comparaison), avec leur rang de début de phrase. */
function motsAMajuscule(
  texte: string,
  debutEstPhrase: boolean,
): { mot: string; initial: boolean }[] {
  const sortie: { mot: string; initial: boolean }[] = [];
  for (const m of texte.matchAll(MOT)) {
    const mot = m[0];
    const debut = m.index ?? 0;
    const premier = mot.charAt(0);
    if (premier === premier.toLowerCase()) continue;
    sortie.push({ mot: mot.toLowerCase(), initial: debutDePhraseA(texte, debut, debutEstPhrase) });
  }
  return sortie;
}

function motsDe(texte: string): Set<string> {
  return new Set((texte.match(MOT) ?? []).map((m) => m.toLowerCase()));
}

/* ------------------------------------------------------------------ dates */

/** Une façon de lire une date : chaque partie peut manquer. */
export interface LectureDate {
  j?: number;
  m?: number;
  a?: number;
}

/** Une expression de date entière, avec sa place dans le texte (début inclus, fin exclue). */
export interface ExprDate {
  texte: string;
  /** Vide : date impossible. Deux lectures ou plus : date en chiffres ambiguë. */
  lectures: LectureDate[];
  deb: number;
  fin: number;
}

const MOIS: Record<string, number> = {
  janvier: 1,
  février: 2,
  fevrier: 2,
  mars: 3,
  avril: 4,
  mai: 5,
  juin: 6,
  juillet: 7,
  août: 8,
  aout: 8,
  septembre: 9,
  octobre: 10,
  novembre: 11,
  décembre: 12,
  decembre: 12,
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
  janv: 1,
  févr: 2,
  fevr: 2,
  avr: 4,
  juil: 7,
  sept: 9,
  déc: 12,
  dec: 12,
  jan: 1,
  feb: 2,
  apr: 4,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
};
const MOIS_RE = Object.keys(MOIS)
  .sort((x, y) => y.length - x.length)
  .join("|");
const SANS_LETTRE_AVANT = "(?<![\\p{L}\\d])";
const SANS_LETTRE_APRES = "(?![\\p{L}\\d])";
const RE_ISO = new RegExp(
  `${SANS_LETTRE_AVANT}(\\d{4})-(\\d{1,2})-(\\d{1,2})(?:T\\d{1,2}:\\d{2}(?::\\d{2}(?:[.,]\\d+)?)?(?:Z|[+-]\\d{2}(?::?\\d{2})?)?)?${SANS_LETTRE_APRES}`,
  "gu",
);
const RE_NUM = new RegExp(
  `${SANS_LETTRE_AVANT}(\\d{1,2})[/.-](\\d{1,2})[/.-](\\d{4})${SANS_LETTRE_APRES}`,
  "gu",
);
const RE_JOUR_MOIS = new RegExp(
  `${SANS_LETTRE_AVANT}(\\d{1,2})(?:er|st|nd|rd|th)?\\s+(?:of\\s+)?(${MOIS_RE})(\\.?)(?:,?\\s+(\\d{4})(?!\\d))?${SANS_LETTRE_APRES}`,
  "giu",
);
const RE_MOIS_ANNEE = new RegExp(
  `${SANS_LETTRE_AVANT}(${MOIS_RE})(\\.?),?\\s+(\\d{4})${SANS_LETTRE_APRES}`,
  "giu",
);
const RE_MOIS_JOUR = new RegExp(
  `${SANS_LETTRE_AVANT}(${MOIS_RE})(\\.?)\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)(?:,?\\s+(\\d{4})(?!\\d))?${SANS_LETTRE_APRES}`,
  "giu",
);
const RE_MOIS_SEUL = new RegExp(
  `${SANS_LETTRE_AVANT}(${MOIS_RE})(\\.?)${SANS_LETTRE_APRES}`,
  "giu",
);
/**
 * Un nom de mois est-il un mois ? « mars » et « mai » minuscules, oui, toujours. « Mars » et
 * « Mai » avec majuscule seulement voisins d'un nombre de date (jour avant, année après), ce que
 * les motifs à jour ou à année garantissent : seul le mois isolé les écarte. « sept » sans point
 * seulement suivi d'une année. En anglais « march » et « may » minuscules sont des mots.
 */
function moisReconnu(brut: string, point: string, annee: boolean, isole: boolean): boolean {
  const nom = brut.toLowerCase();
  const majuscule = brut !== nom;
  if (nom === "march" || nom === "may") return majuscule;
  if ((nom === "mars" || nom === "mai") && majuscule) return !isole;
  if (nom === "sept") return point === "." || annee;
  return true;
}
/** Année écrite d'un bloc (1000 à 2100), sans séparateur ni décimale à côté. */
const RE_ANNEE = new RegExp(
  `(?<![\\d\\p{L}])(?<!\\d[${ESP}.,])(?:1\\d{3}|20\\d{2}|2100)(?!\\d)(?![.,]\\d)(?![${ESP}]\\d{3}(?!\\d))`,
  "gu",
);

const blanchir = (texte: string, debut: number, longueur: number): string =>
  texte.slice(0, debut) + " ".repeat(longueur) + texte.slice(debut + longueur);

function lireDates(
  brut: string,
  langue: string,
): { dates: ExprDate[]; reste: string; texte: string } {
  const texte = brut.normalize("NFC");
  const dates: ExprDate[] = [];
  let reste = texte;
  const francais = langue.toLowerCase().startsWith("fr");
  const valide = (j: number, m: number): boolean => m >= 1 && m <= 12 && j >= 1 && j <= 31;
  const consommer = (re: RegExp, lire: (m: RegExpExecArray) => LectureDate[] | null): void => {
    for (const m of [...reste.matchAll(re)] as RegExpExecArray[]) {
      const lectures = lire(m);
      if (lectures === null) continue;
      const deb = m.index ?? 0;
      dates.push({ texte: m[0], lectures, deb, fin: deb + m[0].length });
      reste = blanchir(reste, deb, m[0].length);
    }
  };
  const avecAnnee = (j: number | undefined, mo: number, a: string | undefined): LectureDate =>
    ({
      ...(j === undefined ? {} : { j }),
      m: mo,
      ...(a === undefined ? {} : { a: Number(a) }),
    }) as LectureDate;

  consommer(RE_ISO, (m) => {
    const [a, mo, j] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return valide(j, mo) ? [{ j, m: mo, a }] : [];
  });
  consommer(RE_NUM, (m) => {
    const [x, y, a] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const lectures: LectureDate[] = [];
    if (valide(x, y)) lectures.push({ j: x, m: y, a });
    if (!francais && valide(y, x) && x !== y) lectures.push({ j: y, m: x, a });
    return lectures;
  });
  consommer(RE_JOUR_MOIS, (m) => {
    if (!moisReconnu(m[2] ?? "", m[3] ?? "", m[4] !== undefined, false)) return null;
    const j = Number(m[1]);
    const mo = MOIS[(m[2] ?? "").toLowerCase()] ?? 0;
    return valide(j, mo) ? [avecAnnee(j, mo, m[4])] : [];
  });
  consommer(RE_MOIS_ANNEE, (m) =>
    moisReconnu(m[1] ?? "", m[2] ?? "", true, false)
      ? [avecAnnee(undefined, MOIS[(m[1] ?? "").toLowerCase()] ?? 0, m[3])]
      : null,
  );
  if (!francais) {
    consommer(RE_MOIS_JOUR, (m) => {
      if (!moisReconnu(m[1] ?? "", m[2] ?? "", m[4] !== undefined, false)) return null;
      const j = Number(m[3]);
      const mo = MOIS[(m[1] ?? "").toLowerCase()] ?? 0;
      return valide(j, mo) ? [avecAnnee(j, mo, m[4])] : [];
    });
  }
  // Mois seul (« en juin », « avr. ») : date partielle, refusée comme toute date incomplète.
  consommer(RE_MOIS_SEUL, (m) =>
    moisReconnu(m[1] ?? "", m[2] ?? "", false, true)
      ? [{ m: MOIS[(m[1] ?? "").toLowerCase()] ?? 0 }]
      : null,
  );
  consommer(RE_ANNEE, (m) => [{ a: Number(m[0]) }]);
  dates.sort((x, y) => x.deb - y.deb);
  return { dates, reste, texte };
}

/**
 * Les expressions de date entières d'un texte (jour, mois, année, chaque partie pouvant
 * manquer). Une date en chiffres ambiguë hors français a deux lectures ; impossible, aucune.
 */
export function datesDe(texte: string, langue: string): ExprDate[] {
  return lireDates(texte, langue).dates;
}

/** Date portée par le champ `date` d'un fait : `2021-04-03`, `2021-04` ou `2021`. */
function dateDuChamp(texte: string, langue: string): LectureDate[] {
  const t = texte.trim();
  const mois = /^(\d{4})-(\d{1,2})$/.exec(t);
  if (mois !== null) return [{ a: Number(mois[1]), m: Number(mois[2]) }];
  return datesDe(t, langue).flatMap((d) => d.lectures);
}

const cleLectures = (d: ExprDate): string => JSON.stringify(d.lectures);

/** Dates de `a` qui ne sont pas dans `b` (chaque date de `b` n'en retire qu'une). */
function datesEnPlus(a: readonly ExprDate[], b: readonly ExprDate[]): ExprDate[] {
  const restantes = b.map(cleLectures);
  return a.filter((d) => {
    const i = restantes.indexOf(cleLectures(d));
    if (i === -1) return true;
    restantes.splice(i, 1);
    return false;
  });
}

/**
 * Une date nouvelle doit être celle d'UN fait, lue d'un seul bloc : jour + mois + année, mois +
 * année, ou année seule, identique au fait. Un mois seul, un jour sans année ou une date mêlant
 * deux faits est refusé.
 */
function refusDate(d: ExprDate, connues: readonly LectureDate[]): string | null {
  if (d.lectures.length === 0) return `date impossible « ${d.texte} »`;
  if (d.lectures.length > 1) {
    return `date en chiffres ambiguë « ${d.texte} » : jour/mois ou mois/jour`;
  }
  const l = d.lectures[0] ?? {};
  const forme = l.a !== undefined && (l.j === undefined || l.m !== undefined);
  if (!forme) {
    return `la date « ${d.texte} » est incomplète : seuls jour + mois + année, mois + année ou l'année seule d'un fait sont admis`;
  }
  const connue = connues.some(
    (f) =>
      (l.j === undefined || l.j === f.j) &&
      (l.m === undefined || l.m === f.m) &&
      (l.a === undefined || l.a === f.a),
  );
  return connue
    ? null
    : `la date « ${d.texte} » ne figure dans aucun fait retenu (jour, mois et année doivent venir de la même date)`;
}

const MOIS_AUTRES_LANGUES: Record<string, readonly string[]> = {
  de: "januar jänner februar märz maerz april mai juni juli august september oktober november dezember".split(
    " ",
  ),
  es: "enero febrero marzo abril mayo junio julio agosto septiembre setiembre octubre noviembre diciembre".split(
    " ",
  ),
  it: "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre".split(
    " ",
  ),
  nl: "januari februari maart april mei juni juli augustus september oktober november december".split(
    " ",
  ),
  pt: "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split(
    " ",
  ),
  nb: "januar februar mars april mai juni juli august september oktober november desember".split(
    " ",
  ),
};

const sansAccent = (mot: string): string =>
  mot.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** Mots proches de la zone remplacée : trois mots avant et trois mots après, sur la ligne. */
function motsVoisins(ligne: LigneRemplacee): string[] {
  const avant = ligne.texte.slice(0, ligne.deb).match(MOT) ?? [];
  const apres = ligne.texte.slice(ligne.fin).match(MOT) ?? [];
  return [...avant.slice(-3), ...apres.slice(0, 3)];
}

const anneesDe = (texte: string): string[] => (texte.match(RE_ANNEE) ?? []).sort();

/**
 * Langue du livre autre que le français ou l'anglais : les mois ne sont pas lus, donc on refuse
 * au lieu de deviner. Pas de constat `date` ; pas de nom de mois (table de, es, it, nl, pt, nb)
 * dans le passage, la proposition ou les mots voisins ; pas d'année qui apparaît ou disparaît.
 * Langue hors de la table : en plus, tout mot nouveau voisin d'un nombre est refusé.
 */
function refusLangueNonLue(
  constat: FactFinding,
  passage: string,
  proposition: string,
  ligne: LigneRemplacee,
  langue: string,
): string | null {
  if (constat.kind === "date") {
    return `constat de type date refusé : la langue « ${langue} » n'est pas lue`;
  }
  const code = langue.toLowerCase().split(/[-_]/)[0] ?? "";
  const mois = MOIS_AUTRES_LANGUES[code === "no" || code === "nn" ? "nb" : code];
  if (mois !== undefined) {
    const lus = [
      ...(passage.match(MOT) ?? []),
      ...(proposition.match(MOT) ?? []),
      ...motsVoisins(ligne),
    ];
    const trouve = lus.find((m) => mois.includes(sansAccent(m)) || mois.includes(m.toLowerCase()));
    if (trouve !== undefined) {
      return `le mot « ${trouve} » est un nom de mois : la langue « ${langue} » n'est pas lue`;
    }
  }
  if (anneesDe(passage).join() !== anneesDe(proposition).join()) {
    return `une année apparaît ou disparaît : la langue « ${langue} » n'est pas lue`;
  }
  if (mois === undefined) {
    const dansPassage = motsDe(passage);
    const APRES = /(?<![\p{L}\d])\d+\.?\s*(\p{L}+)/gu;
    const AVANT = /(\p{L}+)\.?\s*\d+(?![\p{L}\d])/gu;
    for (const re of [APRES, AVANT]) {
      for (const m of proposition.matchAll(re)) {
        const mot = (m[1] ?? "").toLowerCase();
        if (!dansPassage.has(mot)) {
          return `le mot « ${mot} » à côté d'un nombre ne figure pas dans le passage d'origine (langue « ${langue} » non lue)`;
        }
      }
    }
  }
  return null;
}

/** Saisons et jours en lettres : jamais nouveaux dans une proposition, même nommés par un fait. */
const TEMPS_EN_LETTRES = new Set(
  (
    "printemps été automne hiver spring summer autumn fall winter " +
    "lundi mardi mercredi jeudi vendredi samedi dimanche " +
    "monday tuesday wednesday thursday friday saturday sunday"
  ).split(" "),
);

/** Contrôle des valeurs d'une proposition. Rend le motif de refus, ou null. */
function controlerValeurs(
  constat: FactFinding,
  proposition: string,
  passage: string,
  faits: readonly FaitPourPrompt[],
  debutEstPhrase: boolean,
  langue: string,
  lignes: { avant: LigneRemplacee; apres: LigneRemplacee },
): string | null {
  const pertinents =
    constat.factId === undefined ? faits : faits.filter((f) => f.id === constat.factId);
  if (constat.factId !== undefined && pertinents.length === 0) {
    return `le fait « ${constat.factId} » n'existe pas dans les faits fournis`;
  }
  const datesConnues: LectureDate[] = [];
  let texteFaits = "";
  for (const f of pertinents) {
    // Les nombres d'une date ne prouvent pas un nombre qui n'est pas une date : on lit les
    // faits sans leurs dates.
    const lue = lireDates(f.claim, langue);
    datesConnues.push(...lue.dates.flatMap((d) => d.lectures));
    texteFaits += ` \n ${lue.reste}`;
    if (f.date !== undefined) datesConnues.push(...dateDuChamp(f.date, langue));
  }
  const motsFaits = motsDe(pertinents.map((f) => f.claim).join(" \n "));

  // Une seule règle : les dates de la ligne avant et après le remplacement. Chaque date nouvelle
  // doit être celle d'un fait, lue d'un seul bloc.
  const ligneApres = lireDates(lignes.apres.texte, langue);
  const avantDates = datesDe(lignes.avant.texte, langue);
  const nouvelles = datesEnPlus(ligneApres.dates, avantDates);
  // Une année n'est pas une quantité : une année seule ne remplace qu'une année de date.
  const anneeRemplacee = datesEnPlus(avantDates, ligneApres.dates).some((d) =>
    d.lectures.some((l) => l.a !== undefined),
  );
  for (const d of nouvelles) {
    const refus = refusDate(d, datesConnues);
    if (refus !== null) return refus;
    const l = d.lectures[0] ?? {};
    if (l.j === undefined && l.m === undefined && !anneeRemplacee) {
      return `l'année « ${d.texte} » ne remplace pas une année de date : une année n'est pas une quantité`;
    }
  }
  const dansPassage = motsDe(passage);
  for (const mot of motsDe(proposition)) {
    if (TEMPS_EN_LETTRES.has(mot) && !dansPassage.has(mot)) {
      return `le mot « ${mot} » (saison ou jour en lettres) est nouveau dans la proposition`;
    }
  }
  if (!/^(fr|en)/i.test(langue)) {
    const refus = refusLangueNonLue(constat, passage, proposition, lignes.apres, langue);
    if (refus !== null) return refus;
  }
  // Les nombres de la zone remplacée, une fois les dates de la ligne retirées : chacun doit être
  // dans les faits tel quel, signe et « % » compris.
  const nombresFaits = new Set(nombresDe(texteFaits, langue).map((n) => n.cle));
  for (const n of nombresDe(ligneApres.reste, langue)) {
    if (n.fin <= lignes.apres.deb || n.deb >= lignes.apres.fin) continue;
    if (!nombresFaits.has(n.cle)) return `le nombre « ${n.cle} » ne figure dans aucun fait retenu`;
  }
  const motsPassage = motsDe(passage);
  const resteZone = ligneApres.reste.slice(lignes.apres.deb, lignes.apres.fin);
  // Un mot déjà présent dans le passage, ou dans les faits, n'est jamais nouveau (majuscule
  // ignorée). Un mot courant en début de phrase non plus. Tout autre mot à majuscule est refusé.
  for (const { mot, initial } of motsAMajuscule(resteZone, debutEstPhrase)) {
    if (motsFaits.has(mot) || motsPassage.has(mot)) continue;
    if (initial && COURANTS.has(mot)) continue;
    return `le mot « ${mot} » ne figure ni dans les faits retenus ni dans le passage d'origine`;
  }
  return null;
}

/** Retrouve l'unique passage visé : au caractère près, puis après normalisation. */
function localiser(
  constat: FactFinding,
  pieces: readonly PieceACorriger[],
  langue: string,
):
  | { ok: true; piece: PieceACorriger; texte: string; debut: number }
  | { ok: false; motif: MotifNonCorrige; detail: string } {
  // Les espaces au début et à la fin du passage cité sont ignorés.
  const claim = constat.claim.trim();
  const formes = [claim, normaliserTypographie(claim, langue)];
  for (const forme of formes) {
    const parPiece = pieces.map((p) => ({ p, n: occurrences(p.content, forme).length }));
    const total = parPiece.reduce((s, x) => s + x.n, 0);
    if (total === 0) continue;
    let cible: PieceACorriger | undefined;
    if (total === 1) {
      cible = parPiece.find((x) => x.n === 1)?.p;
    } else {
      const tete = constat.location.split(",")[0] ?? "";
      const complete = pieces.map((p) => ({ ...p, wordCount: 0, summary: null }));
      const resolue = resoudrePiece(complete, tete);
      cible =
        resolue === undefined ? undefined : pieces.find((p) => p.position === resolue.position);
      if (cible === undefined || occurrences(cible.content, forme).length !== 1) {
        return {
          ok: false,
          motif: "passage-ambigu",
          detail: `le passage figure ${total} fois dans le livre et « ${constat.location} » ne désigne pas une occurrence unique`,
        };
      }
    }
    if (cible === undefined) break;
    return {
      ok: true,
      piece: cible,
      texte: forme,
      debut: occurrences(cible.content, forme)[0] ?? 0,
    };
  }
  return {
    ok: false,
    motif: "passage-introuvable",
    detail: "le passage cité ne figure dans aucune pièce",
  };
}

function ligneProtegee(ligne: string): boolean {
  return (
    /^\s{0,3}#{1,6}(\s|$)/.test(ligne) ||
    /^\s*\|/.test(ligne) ||
    /^\s*>/.test(ligne) ||
    /^\s*(?:[-*+]|\d+[.)])\s/.test(ligne) ||
    /^\s*(?:```|~~~)/.test(ligne)
  );
}

function zoneProtegee(contenu: string, debut: number, fin: number): boolean {
  const l0 = contenu.lastIndexOf("\n", debut - 1) + 1;
  const l1 = contenu.indexOf("\n", fin);
  const lignes = contenu.slice(l0, l1 === -1 ? undefined : l1).split("\n");
  if (lignes.some(ligneProtegee)) return true;
  for (const m of contenu.matchAll(/\{\{[^}]*\}\}/g)) {
    const a = m.index ?? 0;
    if (a < fin && a + m[0].length > debut) return true;
  }
  return false;
}

const ESP_FIN = new RegExp(`[${ESP}]$`);
const ESP_DEBUT = new RegExp(`^[${ESP}]`);
const ESP_SUITE = new RegExp(`^[${ESP}]+`);
const ESP_QUEUE = new RegExp(`[${ESP}]+$`);
const FERMETURE_PHRASE = new RegExp(`[.!?…](?:[${ESP}]*[»”"’')\\]])*[${ESP}]+[\\p{Lu}«“]`, "u");

/** Indice du dernier caractère « utile » avant `i` : fermants et espaces sautés. */
function dernierUtile(texte: string, i: number): number {
  let j = i;
  while (j >= 0 && (FERMANTS.test(texte.charAt(j)) || ESP.includes(texte.charAt(j)))) j -= 1;
  return j;
}

const nb = (texte: string, c: string): number => texte.split(c).length - 1;

/** Guillemets (« », “ ”, ") et parenthèses équilibrés dans le texte. */
function equilibre(texte: string): boolean {
  return (
    nb(texte, "«") === nb(texte, "»") &&
    nb(texte, "“") === nb(texte, "”") &&
    nb(texte, '"') % 2 === 0 &&
    nb(texte, "(") === nb(texte, ")")
  );
}

/** Étend le passage à une phrase entière et rend le `before` de suppression, ou un détail de refus. */
function avantDeSuppression(
  contenu: string,
  debut: number,
  fin: number,
  langue: string,
): { before: string; debut: number; fin: number } | string {
  // `lastIndexOf` rend -1 en début de pièce : le paragraphe commence alors à 0, pas à 1.
  const sep = contenu.lastIndexOf("\n\n", debut - 1);
  const p0 = sep === -1 ? 0 : sep + 2;
  const suiv = contenu.indexOf("\n\n", fin);
  const p1 = suiv === -1 ? contenu.length : suiv;
  const avant = contenu.slice(p0, debut);
  const apres = contenu.slice(fin, p1);
  const span = contenu.slice(debut, fin);

  if (!equilibre(span)) {
    return "guillemets ou parenthèses non équilibrés dans le passage supprimé : la suppression en laisserait un seul";
  }
  if (avant.trim() === "" && apres.trim() === "") return "seule phrase du paragraphe";
  if (avant !== "" && !ESP_FIN.test(avant)) return "le passage ne commence pas une phrase";
  if (avant.trim() !== "") {
    const i = dernierUtile(avant, avant.length - 1);
    if (i < 0 || !FIN_PHRASE.test(avant.charAt(i))) return "le passage ne commence pas une phrase";
    if (avant.charAt(i) === ".") {
      const mot = /([\p{L}]+)$/u.exec(avant.slice(0, i))?.[1]?.toLowerCase();
      if (mot !== undefined && (mot.length === 1 || ABREVIATIONS.has(mot))) {
        return "le passage suit une abréviation : début de phrase incertain";
      }
    }
  }
  if (apres !== "" && !ESP_DEBUT.test(apres)) return "le passage ne se termine pas avec la phrase";
  const j = dernierUtile(span, span.length - 1);
  if (j < 0 || !FIN_PHRASE.test(span.charAt(j)))
    return "le passage ne se termine pas par une fin de phrase";
  const premier = /[\p{L}\d]/u.exec(span)?.[0];
  if (premier === undefined || (premier === premier.toLowerCase() && /\p{L}/u.test(premier))) {
    return "le passage ne commence pas par une majuscule";
  }
  if (FERMETURE_PHRASE.test(span.slice(0, j))) return "le passage couvre plusieurs phrases";
  // La phrase suivante doit commencer par une majuscule : « … puis partit », « ! » cria-t-il »
  // ne sont pas des phrases finies, et la retirer laisserait une suite sans sujet.
  const suite = apres
    .replace(ESP_SUITE, "")
    .replace(/^[«“"‘'(\[]+/u, "")
    .trimStart();
  if (/^[—–-]/u.test(suite)) {
    return "la suite du paragraphe commence par un tiret : incise (« dit-il ») qui perdrait sa phrase";
  }
  if (
    !langue.toLowerCase().startsWith("fr") &&
    /[!?]/u.test(span.charAt(j)) &&
    /["“”«»]/u.test(span)
  ) {
    return "citation finissant par « ! » ou « ? » : la suite (« she said ») en dépend hors français";
  }
  const initiale = suite.charAt(0);
  if (initiale !== "" && /\p{Ll}/u.test(initiale)) {
    return "la suite du paragraphe commence par une minuscule : la phrase n'est pas indépendante";
  }

  const espaces = ESP_SUITE.exec(apres)?.[0] ?? "";
  if (espaces !== "" && apres.slice(espaces.length) !== "") {
    return { before: span + espaces, debut, fin: fin + espaces.length };
  }
  const prefixe = ESP_QUEUE.exec(avant)?.[0] ?? "";
  if (prefixe !== "") return { before: prefixe + span, debut: debut - prefixe.length, fin };
  return "aucune espace voisine à retirer sans laisser de trou";
}

interface LigneRemplacee {
  texte: string;
  deb: number;
  fin: number;
}

/** La ligne du livre (NFC) avec `nouveau` à la place de `[debut, fin[`, et la zone dans cette ligne. */
function ligneApresRemplacement(
  contenu: string,
  debut: number,
  fin: number,
  nouveau: string,
): LigneRemplacee {
  const l0 = contenu.lastIndexOf("\n", debut - 1) + 1;
  const l1 = contenu.indexOf("\n", fin);
  const finLigne = l1 === -1 ? contenu.length : l1;
  const avant = contenu.slice(l0, debut).normalize("NFC");
  const zone = nouveau.normalize("NFC");
  return {
    texte: avant + zone + contenu.slice(fin, finLigne).normalize("NFC"),
    deb: avant.length,
    fin: avant.length + zone.length,
  };
}

const FERMANTS_FIN = `((?:[${ESP}]*[»”"’')\\]])*)`;
const RE_FIN = new RegExp(`^([\\s\\S]*?)([.!?…]*)${FERMANTS_FIN}$`, "u");

/** Sépare un texte en cœur, ponctuation finale et fermants (« » », guillemets, parenthèses). */
function finale(texte: string): { coeur: string; ponct: string; fermants: string } {
  const m = RE_FIN.exec(texte.trimEnd());
  return {
    coeur: m?.[1] ?? texte,
    ponct: m?.[2] ?? "",
    fermants: (m?.[3] ?? "").replace(ESPACES_MILLIERS, ""),
  };
}

/** Vrai si le point qui suit `coeur` est celui d'une abréviation (« M. », « av. J.-C. »). */
function pointAbrege(coeur: string): boolean {
  const mot = /(\p{L}+)$/u.exec(coeur)?.[1]?.toLowerCase();
  return (
    /\p{L}\.-\p{L}+$/u.test(coeur) ||
    (mot !== undefined && (mot.length === 1 || ABREVIATIONS.has(mot)))
  );
}

/** Écart entre ouvrants et fermants : le remplacement ne doit pas le changer. */
const desequilibre = (t: string): number[] => [
  nb(t, "«") - nb(t, "»"),
  nb(t, "“") - nb(t, "”"),
  nb(t, "(") - nb(t, ")"),
  nb(t, '"') % 2,
];

/**
 * La proposition finit comme le passage remplacé : ni « .. », ni point perdu. Rend null en cas
 * de doute (fermants différents, abréviation dont le point serait perdu) : le constat est alors
 * refusé et signalé.
 */
function garderPonctuationFinale(passage: string, proposition: string): string | null {
  const pp = finale(passage);
  const pr = finale(proposition);
  if (pp.fermants !== pr.fermants) return null;
  if (pr.fermants !== "") return pr.ponct === pp.ponct ? proposition.trimEnd() : null;
  if (pr.ponct !== pp.ponct) {
    if (pr.ponct === "." && pointAbrege(pr.coeur)) return null;
  }
  return pr.coeur + pp.ponct;
}

/**
 * Rend le couple `before`/`after` à poser dans l'édition : le passage `[debut, fin[` et son
 * remplacement, élargis au besoin du texte voisin (même ligne) jusqu'à ce que `before` soit
 * unique dans la pièce. Rend null si aucun voisinage ne suffit.
 */
function ancrerSansAmbiguite(
  contenu: string,
  debut: number,
  fin: number,
  after: string,
): { before: string; after: string; a: number; b: number } | null {
  const ligne0 = contenu.lastIndexOf("\n", debut - 1) + 1;
  const l1 = contenu.indexOf("\n", fin);
  const ligne1 = l1 === -1 ? contenu.length : l1;
  let a = debut;
  let b = fin;
  for (let tour = 0; tour <= 160; tour += 1) {
    const before = contenu.slice(a, b);
    const rejouee =
      contenu.slice(0, a) +
      (contenu.slice(a, debut) + after + contenu.slice(fin, b)) +
      contenu.slice(b);
    // Unique avant, et absent après : rejouer l'édition sur le texte corrigé ne retrouve rien.
    if (compter(contenu, before) === 1 && !rejouee.includes(before)) {
      return { before, after: contenu.slice(a, debut) + after + contenu.slice(fin, b), a, b };
    }
    if (tour % 2 === 0 && b < ligne1) b += 1;
    else if (a > ligne0) a -= 1;
    else if (b < ligne1) b += 1;
    else return null;
  }
  return null;
}

/** Vrai si `after` ne change rien à `before`, typographie normalisée comprise. */
function sansEffet(before: string, after: string, langue: string): boolean {
  return (
    before === after ||
    normaliserTypographie(before, langue) === normaliserTypographie(after, langue)
  );
}

/* ---------------------------------------------------------- préparation */

interface Candidate {
  rang: number;
  correction: CorrectionFait;
  debut: number;
  fin: number;
}

export function preparerCorrections(
  rapport: FactCheckReport,
  pieces: readonly PieceACorriger[],
  faits: readonly FaitPourPrompt[],
  langue: string,
): PlanCorrections {
  const nonCorriges: ConstatNonCorrige[] = [];
  const avertissements: string[] = [];
  const candidats: Candidate[] = [];

  const refuser = (c: FactFinding, motif: MotifNonCorrige, detail: string): void => {
    nonCorriges.push({ claim: c.claim, location: c.location, motif, detail });
  };

  rapport.findings.forEach((c, rang) => {
    const proposition =
      c.suggestedText !== undefined && c.suggestedText.trim() !== "" ? c.suggestedText : undefined;

    if (c.recommendation === "conserver") {
      if (c.status === "sourcee") return;
      refuser(
        c,
        "constat-contradictoire",
        `le constat est « ${c.status} » mais la recommandation est de conserver`,
      );
      return;
    }
    if (c.status === "sourcee") {
      refuser(
        c,
        "constat-contradictoire",
        `le constat est « sourcee » mais la recommandation est « ${c.recommendation} »`,
      );
      return;
    }

    const loc = localiser(c, pieces, langue);
    if (!loc.ok) return refuser(c, loc.motif, loc.detail);

    const contenu = loc.piece.content;
    let debut = loc.debut;
    let fin = debut + loc.texte.length;

    if (zoneProtegee(contenu, debut, fin)) {
      return refuser(
        c,
        "zone-protegee",
        "le passage touche un titre, un tableau, une liste, une citation ou une balise",
      );
    }
    if (proposition !== undefined && (proposition.includes("{{") || proposition.includes("\n"))) {
      return refuser(c, "zone-protegee", "la proposition contient une balise ou un saut de ligne");
    }

    let before = loc.texte;
    let after: string;
    if (proposition !== undefined) {
      const alignee = garderPonctuationFinale(loc.texte, proposition);
      if (alignee === null) {
        return refuser(
          c,
          "phrase-incomplete",
          "ponctuation finale incertaine (fermants différents ou point d'abréviation perdu)",
        );
      }
      if (/[.!?…]$/.test(alignee) && contenu.charAt(fin) === ".") {
        return refuser(
          c,
          "phrase-incomplete",
          "la proposition finit par une ponctuation et le livre en a déjà une juste après : double point",
        );
      }
      if (desequilibre(loc.texte).join() !== desequilibre(alignee).join()) {
        return refuser(
          c,
          "phrase-incomplete",
          "le remplacement change l'équilibre des guillemets ou des parenthèses",
        );
      }
      const finProp = finale(alignee);
      const suiteLivre = contenu.slice(fin).replace(ESP_SUITE, "");
      if (
        finProp.ponct !== "" &&
        finProp.fermants === "" &&
        /^\p{Ll}/u.test(suiteLivre) &&
        !(finProp.ponct === "." && pointAbrege(finProp.coeur))
      ) {
        return refuser(
          c,
          "phrase-incomplete",
          "la proposition finit par un point alors que la phrase continue en minuscule : point au milieu d'une phrase",
        );
      }
      const refus = controlerValeurs(
        c,
        alignee,
        loc.texte,
        faits,
        debutDePhraseA(contenu, debut, true),
        langue,
        {
          avant: ligneApresRemplacement(contenu, debut, fin, contenu.slice(debut, fin)),
          apres: ligneApresRemplacement(contenu, debut, fin, alignee),
        },
      );
      if (refus !== null) return refuser(c, "valeur-absente-des-faits", refus);
      after = normaliserTypographie(alignee, langue);
    } else if (c.recommendation === "supprimer") {
      const r = avantDeSuppression(contenu, debut, fin, langue);
      if (typeof r === "string") return refuser(c, "phrase-incomplete", r);
      before = r.before;
      debut = r.debut;
      fin = r.fin;
      after = "";
    } else {
      return refuser(
        c,
        "sans-proposition",
        `recommandation « ${c.recommendation} » sans texte proposé`,
      );
    }

    if (sansEffet(before, after, langue)) {
      return refuser(
        c,
        "sans-effet",
        "la proposition est identique au passage, ou n'en diffère que par la typographie",
      );
    }
    if (
      proposition !== undefined &&
      after.length > before.length &&
      contenu.slice(debut, debut + after.length) === after &&
      after !== before
    ) {
      return refuser(c, "sans-effet", "le texte proposé est déjà en place à cet endroit");
    }
    const ancre = ancrerSansAmbiguite(contenu, debut, fin, after);
    if (ancre === null) {
      return refuser(c, "passage-ambigu", "le passage à remplacer n'est pas unique dans la pièce");
    }
    before = ancre.before;
    after = ancre.after;
    candidats.push({
      rang,
      debut: ancre.a,
      fin: ancre.b,
      correction: {
        position: loc.piece.position,
        edition: { chapterId: String(loc.piece.position), before, after },
        constat: c,
      },
    });
  });

  // Chevauchement : la plus grave d'abord, à égalité la première du rapport.
  const gardes: Candidate[] = [];
  const parGravite = [...candidats].sort(
    (a, b) =>
      GRAVITE[b.correction.constat.severity] - GRAVITE[a.correction.constat.severity] ||
      a.rang - b.rang,
  );
  for (const cand of parGravite) {
    const gene = gardes.some(
      (g) =>
        g.correction.position === cand.correction.position &&
        g.debut <= cand.fin &&
        cand.debut <= g.fin,
    );
    if (gene) {
      const c = cand.correction.constat;
      refuser(
        c,
        "chevauchement",
        "une correction plus grave ou plus précoce porte sur ce passage ou sur le texte voisin",
      );
    } else gardes.push(cand);
  }
  gardes.sort((a, b) => a.rang - b.rang);

  for (const u of rapport.unverifiable) {
    nonCorriges.push({
      claim: u.claim,
      location: u.location,
      motif: "non-tranche",
      detail: u.reason,
    });
  }

  const nb = (s: FactFinding["status"]): number =>
    rapport.findings.filter((f) => f.status === s).length;
  const controles: [string, number, number][] = [
    ["orphan", rapport.totals.orphan, nb("orpheline")],
    ["contradicted", rapport.totals.contradicted, nb("contredite")],
    ["imprecise", rapport.totals.imprecise, nb("imprecise")],
  ];
  for (const [nom, annonce, reel] of controles) {
    if (annonce !== reel) {
      avertissements.push(
        `totals.${nom} annonce ${annonce} mais le rapport contient ${reel} constat(s) : audit peut-être partiel`,
      );
    }
  }

  return { corrections: gardes.map((g) => g.correction), nonCorriges, avertissements };
}

/* ----------------------------------------------------------- vérification */

export function verifierCorrections(
  plan: PlanCorrections | null,
  piecesApres: readonly PieceACorriger[],
  langue: string,
): ResultatCorrections {
  if (plan === null) return { etat: "non_fait", restants: [], positionsARelire: [] };

  const restants: ConstatNonCorrige[] = [...plan.nonCorriges];
  const relire = new Set<number>();

  for (const { position, edition, constat } of plan.corrections) {
    if (sansEffet(edition.before, edition.after, langue)) {
      restants.push({
        claim: constat.claim,
        location: constat.location,
        motif: "sans-effet",
        detail: "l'édition ne change rien : elle ne peut pas compter comme appliquée",
      });
      continue;
    }
    const contenu = piecesApres.find((p) => p.position === position)?.content;
    const ancien = [edition.before, normaliserTypographie(edition.before, langue)];
    const nouveau = [edition.after, normaliserTypographie(edition.after, langue)];
    const nouveauPresent = contenu !== undefined && nouveau.some((n) => contenu.includes(n));
    const ancienPresent =
      contenu !== undefined && ancien.some((a) => a !== "" && contenu.includes(a));
    // Le nouveau texte contient l'ancien : seule la présence du nouveau est vérifiable.
    const contientAncien = nouveau.some((n) => ancien.some((a) => a !== "" && n.includes(a)));
    const applique = nouveauPresent && (contientAncien || !ancienPresent);
    if (applique) relire.add(position);
    else {
      restants.push({
        claim: constat.claim,
        location: constat.location,
        motif: "passage-introuvable",
        detail: "la correction prévue n'apparaît pas dans le texte après application",
      });
    }
  }

  return {
    etat: restants.length === 0 ? "reussi" : "echoue",
    restants,
    positionsARelire: [...relire].sort((a, b) => a - b),
  };
}
