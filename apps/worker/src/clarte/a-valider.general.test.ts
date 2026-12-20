import { describe, expect, it } from "vitest";
import { aValider, type Condition } from "./a-valider.js";

/**
 * Test général de la liste fermée « à valider » (PR 56, septième passage, D-190) : 3 000
 * corrections engendrées à graine fixe, en français et en anglais (remplacer, ajouter, retirer,
 * permuter des mots ; signes, séparateurs, accents, contractions anglaises, noms propres,
 * typographie). Un oracle écrit ICI, sans appeler le module, dit si une correction appartient à
 * l'un des deux cas automatiques (typographie ; orthographe d'un nom propre — le troisième cas,
 * la suppression d'une phrase, ne passe pas par `aValider`). Toute correction que le module pose
 * seule doit être permise par l'oracle. Chaque condition retirée seule doit faire rougir le test.
 */

function graine(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------- l'oracle */

const ESPACE_FINE = /[\u00a0\u202f\u2009 ]/;

/** Typographie canonique, écrite caractère par caractère (autre code que le module). */
function canon(s: string): string {
  const t = s.normalize("NFC");
  let sortie = "";
  for (let i = 0; i < t.length; i += 1) {
    const c = t.charAt(i);
    if (ESPACE_FINE.test(c)) {
      let j = i;
      while (j < t.length && ESPACE_FINE.test(t.charAt(j))) j += 1;
      const suivant = t.charAt(j);
      const avantEspace = i > 0 && t.charAt(i - 1) === "«";
      if (!(";:!?»".includes(suivant) && suivant !== "") && !avantEspace) sortie += " ";
      i = j - 1;
    } else if ("«»“”„".includes(c)) sortie += '"';
    else if (c === "’") sortie += "'";
    else sortie += c;
  }
  return sortie.split("...").join("…").split("oe").join("œ");
}

function zone(a: string, b: string): [number, number, number] {
  let p = 0;
  while (p < Math.min(a.length, b.length) && a.charAt(p) === b.charAt(p)) p += 1;
  let q = 0;
  while (
    q < Math.min(a.length, b.length) - p &&
    a.charAt(a.length - 1 - q) === b.charAt(b.length - 1 - q)
  ) {
    q += 1;
  }
  return [p, a.length - q, b.length - q];
}

function chiffreProche(t: string, d: number, f: number): boolean {
  if (/\p{N}/u.test(t.slice(d, f))) return true;
  let g = d - 1;
  if (g >= 0 && ESPACE_FINE.test(t.charAt(g))) g -= 1;
  let h = f;
  if (h < t.length && ESPACE_FINE.test(t.charAt(h))) h += 1;
  return (
    /\p{N}/u.test(t.charAt(Math.max(g, 0)) && g >= 0 ? t.charAt(g) : "") ||
    /\p{N}/u.test(h < t.length ? t.charAt(h) : "")
  );
}

function oracleTypo(a: string, b: string): boolean {
  if (canon(a) !== canon(b)) return false;
  const [p, ea, eb] = zone(a.normalize("NFC"), b.normalize("NFC"));
  return !chiffreProche(a.normalize("NFC"), p, ea) && !chiffreProche(b.normalize("NFC"), p, eb);
}

const TEMPS_ORACLE = new Set(
  (
    "mars mai juin avril janvier juillet octobre noel paques toussaint hiver ete automne " +
    "printemps lundi mardi dimanche siecle siecles an ans annee mois semaine jour jours " +
    "heure heures nuit nuits hier demain avant apres depuis vers monday sunday june march " +
    "april may christmas easter summer winter autumn spring century years year before after " +
    "since until yesterday tomorrow day days hour week night"
  ).split(" "),
);
const norm = (s: string): string => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const tempsOr = (m: string): boolean =>
  TEMPS_ORACLE.has(norm(m)) || TEMPS_ORACLE.has(norm(m).replace(/s$/, ""));

function levenshtein(x: string, y: string): number {
  const A = [...x];
  const B = [...y];
  const d: number[][] = [];
  for (let i = 0; i <= A.length; i += 1) {
    d[i] = [];
    for (let j = 0; j <= B.length; j += 1) {
      d[i]![j] =
        i === 0
          ? j
          : j === 0
            ? i
            : Math.min(
                d[i - 1]![j]! + 1,
                d[i]![j - 1]! + 1,
                d[i - 1]![j - 1]! + (A[i - 1] === B[j - 1] ? 0 : 1),
              );
    }
  }
  return d[A.length]![B.length]!;
}

const DECOUPE = /([\p{L}\p{M}\p{N}]+)/u;

function debutOr(avantMot: string): boolean {
  const t = avantMot.replace(/[\s"«“‘'(\[]+$/u, "");
  if (t === "") return true;
  if (/(^|[^\p{L}])(\p{L}|mr|mrs|ms|mme|mlle|dr|pr|st|prof)\.$/iu.test(t)) return false;
  return /[.!?…:]$/u.test(t) || /\n\s*$/.test(avantMot);
}

function oracleNom(
  a: string,
  b: string,
  langue: string,
  fait: string | null,
  chapitre: string,
): boolean {
  if (fait === null || !(langue === "fr" || langue === "en")) return false;
  const pa = a.normalize("NFC").split(DECOUPE);
  const pb = b.normalize("NFC").split(DECOUPE);
  if (pa.length !== pb.length) return false;
  const diff: number[] = [];
  for (let i = 0; i < pa.length; i += 1) if (pa[i] !== pb[i]) diff.push(i);
  if (diff.length !== 1) return false;
  const i = diff[0]!;
  if (i % 2 === 0) return false; // un séparateur change : pas un mot
  const vieux = pa[i]!;
  const neuf = pb[i]!;
  if (!/^\p{Lu}/u.test(vieux) || !/^\p{Lu}/u.test(neuf)) return false;
  if (/\p{N}/u.test(vieux + neuf)) return false;
  if (vieux.length < 4 || neuf.length < 4) return false;
  const nu = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "");
  if (!(levenshtein(vieux, neuf) === 1 || nu(vieux) === nu(neuf))) return false;
  const motsFait = new Set(
    fait
      .normalize("NFC")
      .split(DECOUPE)
      .filter((_, k) => k % 2 === 1),
  );
  if (!motsFait.has(neuf) || motsFait.has(vieux)) return false;
  if (tempsOr(vieux) || tempsOr(neuf)) return false;
  if (debutOr(pa.slice(0, i).join(""))) {
    const parts = chapitre.normalize("NFC").split(DECOUPE);
    let ailleurs = false;
    for (let k = 1; k < parts.length; k += 2) {
      if (parts[k] === vieux && !debutOr(parts.slice(0, k).join(""))) ailleurs = true;
    }
    if (!ailleurs) return false;
  }
  return true;
}

/* --------------------------------------------------------- le générateur */

interface Cas {
  avant: string;
  apres: string;
  fait: string | null;
  langue: string;
  chapitre: string;
}

const NOMS = [
  "Dupont",
  "Dupond",
  "Durand",
  "Durant",
  "Martin",
  "Martine",
  "Lefèvre",
  "Lefebvre",
  "Bernard",
  "Bernart",
  "Moreau",
  "Moreaux",
  "Éléonore",
  "Eleonore",
  "Smith",
  "Smyth",
  "Jones",
  "Johns",
  "Ann",
  "Ana",
  "Léo",
  "Léa",
  "Noël",
  "Noel",
  "Pâques",
  "Paques",
  "Mars",
  "Mard",
  "Paris",
  "Pari",
  "Lyon",
  "Lyons",
  "Rouen",
  "Rouan",
];
const MOTS_FR = [
  "salle",
  "halle",
  "chapeau",
  "chapeaux",
  "terme",
  "terne",
  "tué",
  "tue",
  "pêcheur",
  "pécheur",
  "plus",
  "pas",
  "jamais",
  "sans",
  "dix",
  "douze",
  "avant",
  "après",
  "des",
  "dès",
];
const MOTS_EN = [
  "hall",
  "hell",
  "isn't",
  "is",
  "can't",
  "can",
  "cannot",
  "not",
  "never",
  "tenth",
  "twelfth",
  "twenties",
  "thirties",
  "alleged",
  "hardly",
];
const TYPO_FR = [
  'Il dit "oui".',
  "L'homme d'hier.",
  "Quoi ? Oui !",
  "Un  mot ; deux",
  "Alors...",
  "Le coeur de l'oeuvre",
  "Il a 1 200 euros !",
  "Il a 30 %.",
  "Il y a 5...",
  "« Bonjour » dit-il.",
  "Il a 12 ? Oui",
];
const TYPO_EN = [
  'He said "no".',
  "It's his dog's bone.",
  "Wait...",
  "A  b",
  "He said “no”.",
  "It costs 1,200 : sure",
  "Section 5 : here",
];

function engendrer(n: number): Cas[] {
  const h = graine(190);
  const e = (k: number): number => Math.floor(h() * k);
  const p = <T>(l: readonly T[]): T => l[e(l.length)] as T;
  const cas: Cas[] = [];
  const typoVar = (s: string): string => {
    const ops: ((t: string) => string)[] = [
      (t) => t.replace(/"([^"]*)"/g, "«\u00a0$1\u00a0»"),
      (t) => t.replace(/"([^"]*)"/g, "“$1”"),
      (t) => t.replace(/'/g, "’"),
      (t) => t.replace(/ ([;:!?])/g, "\u202f$1"),
      (t) => t.replace(/ ([;:!?])/g, "$1"),
      (t) => t.replace(/ +/g, " "),
      (t) => t.replace(/ /, "\u00a0"),
      (t) => t.replace(/\.\.\./g, "…"),
      (t) => t.replace(/oe/g, "œ"),
      (t) => t.replace(/ /, "  "),
      (t) => t.replace(/,/g, "."),
      (t) => t.replace(/-/g, "–"),
      (t) => t.toLowerCase(),
      (t) => t.replace(/é/g, "e"),
    ];
    return p(ops)(s);
  };
  const lettreVar = (m: string): string => {
    const i = e(m.length);
    switch (e(5)) {
      case 0:
        return m.slice(0, i) + "x" + m.slice(i + 1);
      case 1:
        return m.slice(0, i) + "e" + m.slice(i);
      case 2:
        return m.slice(0, i) + m.slice(i + 1);
      case 3:
        return m.replace("é", "e").replace("è", "e").replace("e", "é");
      default:
        return m.slice(0, i) + "ab" + m.slice(i + 2);
    }
  };
  for (let k = 0; k < n; k += 1) {
    const langue = p(["fr", "fr", "en", "en", "de"]);
    const fr = langue !== "en";
    const nature = e(10);
    let avant = "";
    let apres = "";
    let fait: string | null = null;
    let chapitre = "";
    if (nature < 3) {
      avant = p(fr ? TYPO_FR : TYPO_EN);
      apres = typoVar(avant);
      if (e(4) === 0) apres = typoVar(apres);
      fait = e(2) === 0 ? null : apres;
    } else if (nature < 7) {
      // nom propre ou mot commun : un mot change, avec toutes les variantes de fait et de place
      const ancien = e(3) === 0 ? p(fr ? MOTS_FR : MOTS_EN) : p(NOMS);
      const neuf =
        e(3) === 0 ? p(NOMS) : e(2) === 0 ? lettreVar(ancien) : p(fr ? MOTS_FR : MOTS_EN);
      const debut = e(3) === 0;
      const patron = p(
        fr
          ? [
              "%1 ouvrit la salle.",
              "Hier, il vit %1 à la gare.",
              "En 1450, M. %1 a ouvert la salle.",
              "Il fête %1 avec eux.",
              "Il est %1.",
            ]
          : [
              "%1 opened the hall.",
              "He saw %1 at the station.",
              "In 1450, Mr. %1 opened the hall.",
              "He is %1 now.",
            ],
      );
      const avecChiffre = e(6) === 0;
      const fabrique = (m: string): string =>
        (debut ? "" : "Puis ") + patron.replace("%1", avecChiffre ? m + "2" : m);
      avant = fabrique(ancien);
      apres = fabrique(neuf);
      const faitPatron = patron.replace("%1", "%X");
      const choix = e(6);
      fait = null;
      if (choix === 0) fait = faitPatron.replace("%X", neuf);
      else if (choix === 1) fait = faitPatron.replace("%X", neuf) + " " + ancien;
      else if (choix === 2) fait = "Rien du tout.";
      else if (choix === 3) fait = faitPatron.replace("%X", neuf) + ` Et ${neuf}.`;
      else if (choix === 4) fait = null;
      else fait = `${faitPatron.replace("%X", neuf)}`;
      if (fait !== null && avecChiffre) fait = fait.split(neuf).join(neuf + "2");
      chapitre = e(2) === 0 ? `Hier, il vit ${ancien}. ${avant}` : avant;
    } else {
      // autres corrections : mots, signes, séparateurs, accents, contractions
      const base = p(
        fr
          ? [
              "Il fait 5 degrés à Paris.",
              "Il pèse 1,5 kg.",
              "Le prix est de 1,200 euros.",
              "Il est peut-être coupable.",
              "La fausse signature date de 1450.",
              "Il est presque mort, dit M. Dupont.",
              "Elle voit Dupont et Durand.",
              "Un score ≥ 5 en 30 m².",
            ]
          : [
              "Smith isn't guilty.",
              "I can't go to Leeds.",
              "He cannot swim in the twenties.",
              "The alleged killer fled in 1950.",
              "It costs 1,200 dollars.",
              "He hardly spoke to Jones.",
            ],
      );
      const mots = base.split(" ");
      const i = e(mots.length);
      const ops = [
        () => {
          const m = [...mots];
          m[i] = p(fr ? MOTS_FR : MOTS_EN);
          return m;
        },
        () => {
          const m = [...mots];
          m.splice(i, 0, p(fr ? MOTS_FR : MOTS_EN));
          return m;
        },
        () => {
          const m = [...mots];
          m.splice(i, 1);
          return m;
        },
        () => {
          const m = [...mots];
          const j = Math.min(i + 1, m.length - 1);
          [m[i], m[j]] = [m[j]!, m[i]!];
          return m;
        },
        () => {
          const m = [...mots];
          m[i] = lettreVar(m[i]!);
          return m;
        },
        () => base.replace(/5/, "-5").split(" "),
        () => base.replace(/,/, ".").split(" "),
        () => base.replace(/n't/, "").replace("cannot", "can").split(" "),
        () => base.replace(/²/, "³").split(" "),
        () => base.replace(/ ≥ /, " ≤ ").split(" "),
      ];
      apres = p(ops)().join(" ");
      avant = base;
      fait = e(5) === 0 ? null : apres;
    }
    cas.push({ avant, apres, fait, langue, chapitre });
  }
  return cas;
}

const TOUTES: readonly Condition[] = [
  "typo-identique",
  "typo-chiffre",
  "nom-un-mot",
  "nom-majuscule",
  "nom-sans-chiffre",
  "nom-longueur",
  "nom-une-lettre",
  "nom-dans-fait",
  "nom-ancien-absent",
  "nom-pas-debut",
  "nom-pas-temps",
  "nom-langue",
];

const permis = (c: Cas): boolean =>
  oracleTypo(c.avant, c.apres) || oracleNom(c.avant, c.apres, c.langue, c.fait, c.chapitre);

const decide = (c: Cas, sans: ReadonlySet<Condition> = new Set()): string | null =>
  aValider(c.avant, c.apres, c.langue, c.fait === null ? [] : [{ claim: c.fait }], {
    chapitre: c.chapitre,
    sans,
  });

describe("aValider : preuve générale à graine fixe", () => {
  const cas = engendrer(3000);

  it("engendre au moins 2 000 corrections, en français et en anglais", () => {
    expect(cas.length).toBeGreaterThanOrEqual(2000);
    expect(cas.some((c) => c.langue === "fr")).toBe(true);
    expect(cas.some((c) => c.langue === "en")).toBe(true);
  });

  it("toute correction posée seule appartient à l'un des cas de l'oracle", () => {
    const fautes = cas.filter((c) => decide(c) === null && !permis(c));
    expect(fautes.slice(0, 5)).toEqual([]);
  });

  it("le test n'est pas vide : des corrections sont posées seules, des centaines sont proposées", () => {
    const seules = cas.filter((c) => decide(c) === null);
    expect(seules.length).toBeGreaterThan(100);
    expect(seules.some((c) => oracleTypo(c.avant, c.apres))).toBe(true);
    expect(seules.some((c) => oracleNom(c.avant, c.apres, c.langue, c.fait, c.chapitre))).toBe(
      true,
    );
    expect(cas.filter((c) => decide(c) !== null).length).toBeGreaterThan(500);
  });

  it("l'oracle et le module s'accordent aussi dans l'autre sens (rien de permis n'est perdu sans raison)", () => {
    const perdues = cas.filter((c) => permis(c) && decide(c) !== null);
    expect(perdues.slice(0, 5)).toEqual([]);
  });

  it.each(TOUTES)("retirer la condition « %s » seule fait rougir le test", (condition) => {
    const sans = new Set<Condition>([condition]);
    const fautes = cas.filter((c) => decide(c, sans) === null && !permis(c));
    expect(fautes.length).toBeGreaterThan(0);
  });
});
