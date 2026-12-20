import { describe, expect, it } from "vitest";
import type { FactCheckReport } from "@bookforge/shared";
import { appliquerEditions } from "../edits.js";
import { aValider, type Condition } from "./a-valider.js";
import { preparerCorrections } from "./corrections-faits.js";

/**
 * Test général de la liste fermée « à valider » (PR 56, huitième passage, D-190) : 3 000
 * corrections engendrées à graine fixe, en français et en anglais (remplacer, ajouter, retirer,
 * permuter des mots ; signes, séparateurs, accents, contractions anglaises, noms propres,
 * typographie). Deux oracles écrits ICI, sans appeler le module : (1) la typographie canonique,
 * (2) la règle brute : hors guillemets, apostrophes, espaces et points de suspension, les lettres
 * et les chiffres sont identiques avant et après. Toute correction posée seule doit satisfaire les
 * deux. La suppression d'une phrase ne passe pas par `aValider`. Chaque condition retirée seule
 * doit faire rougir le test.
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
  return sortie.split("...").join("…");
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

/**
 * La règle brute, sans exception (PR 56 neuvième passage) : lettres, chiffres, points, virgules,
 * tirets et points de suspension restent ; seuls guillemets, apostrophes et espaces sont ignorés.
 */
function lettresEtChiffres(t: string): string {
  return t
    .normalize("NFC")
    .split("...")
    .join("…")
    .replace(/[«»“”„"'’\s\u00a0\u202f\u2009]/gu, "");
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
      (t) => t.replace(/oe/g, "œ"), // doit rester « à valider »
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

const TOUTES: readonly Condition[] = ["typo-identique", "typo-chiffre"];

const permis = (c: Cas): boolean =>
  oracleTypo(c.avant, c.apres) && lettresEtChiffres(c.avant) === lettresEtChiffres(c.apres);

const decide = (c: Cas, sans: ReadonlySet<Condition> = new Set()): string | null =>
  aValider(c.avant, c.apres, { sans });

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
    expect(seules.some((c) => c.avant !== c.apres)).toBe(true);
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

describe("aValider : l'oracle durci (neuvième passage)", () => {
  const cas = engendrer(3000);
  it("après les corrections automatiques, lettres, chiffres, points, virgules et tirets sont identiques", () => {
    const seules = cas.filter((c) => decide(c) === null);
    expect(seules.length).toBeGreaterThan(100);
    expect(seules.filter((c) => lettresEtChiffres(c.avant) !== lettresEtChiffres(c.apres))).toEqual(
      [],
    );
  });
  it.each([
    ["virgule ajoutée", "Viens manger Paul.", "Viens manger, Paul."],
    ["virgule retirée", "Viens manger, Paul.", "Viens manger Paul."],
    ["point retiré", "Il part. Elle reste.", "Il part Elle reste."],
    ["tiret retiré", "Un porte-clés.", "Un porte clés."],
  ])("%s : jamais posée seule", (_nom, avant, apres) => {
    expect(aValider(avant, apres)).not.toBeNull();
  });
});

/* ------------------------------------- dixième passage : l'oracle par preparerCorrections */

const ADRESSES =
  /\b\p{L}[\p{L}\p{N}+.-]*:\/\/\S+|\b(?:mailto|tel|sms|geo|urn|data|magnet|xmpp):\S+|\bwww\.\S+|[\w.%+-]+@[\w.-]+\.\w{2,}|\b[\w-]+(?:\.[\w-]+)*\.\w{2,}\/\S*/gu;

/** Joue une correction par `preparerCorrections`, pose les corrections automatiques, rend le livre. */
function jouer(contenu: string, claim: string, suggestedText: string, langue: string): string {
  const finding = {
    claim,
    location: "chapitre 1",
    kind: "nom-propre",
    status: "contredite",
    severity: "important",
    recommendation: "attenuer",
    note: "n",
    suggestedText,
  } as FactCheckReport["findings"][number];
  const rapport = {
    wordCountBefore: 1,
    wordCountAfter: 1,
    findings: [finding],
    unverifiable: [],
    totals: { claimsChecked: 1, sourced: 0, orphan: 0, contradicted: 1, imprecise: 0 },
  } as FactCheckReport;
  const livre = [{ position: 1, kind: "chapitre" as const, title: "C", content: contenu }];
  const plan = preparerCorrections(rapport, livre, [], langue);
  const res = appliquerEditions(
    livre.map((l) => ({ ...l, wordCount: 0, summary: null })),
    plan.corrections.map((c) => c.edition),
  );
  return res.updated[0]?.content ?? contenu;
}

describe("preparerCorrections : l'oracle durci jouée de bout en bout (dixième passage)", () => {
  const identiques = (avant: string, apres: string): void => {
    expect(lettresEtChiffres(apres)).toBe(lettresEtChiffres(avant));
    expect(apres.match(ADRESSES) ?? []).toEqual(avant.match(ADRESSES) ?? []);
  };

  it.each([
    ["page?ref=abc  ici", "page?ref=abc ici", "Voir http://a.fr/page?ref=abc  ici."],
    ["x;jsessionid=1  ici", "x;jsessionid=1 ici", "Voir https://a.fr/x;jsessionid=1  ici."],
    ["page?ref=abc  ici", "page?ref=abc ici", "Voir exemple.fr/page?ref=abc  ici."],
    ["nom@exemple.fr  ici", "nom@exemple.fr ici", "Écrire à nom@exemple.fr  ici."],
    ["page?ref=abc", "page?ref=abd", "Voir http://a.fr/page?ref=abc ici."],
    ["http://a.fr  ici", "http://a.fr ici", "Voir http://a.fr  ici."],
    ["git://depot.fr/x  ici", "git://depot.fr/x ici", "Voir git://depot.fr/x  ici."],
    ["tel:+33123  ici", "tel:+33123 ici", "Appeler tel:+33123  ici."],
    ["mailto:a@b.fr  ici", "mailto:a@b.fr ici", "Écrire mailto:a@b.fr  ici."],
  ])("adresse partielle « %s » : rien ne change dans le livre", (claim, sug, ligne) => {
    const livre = `Intro.\n\n${ligne}`;
    identiques(livre, jouer(livre, claim, sug, "fr"));
  });

  it("3 000 corrections engendrées : lettres, chiffres, signes et adresses identiques après les corrections automatiques", () => {
    const cas = engendrer(3000);
    let posees = 0;
    for (const c of cas) {
      const livre = c.chapitre !== "" ? c.chapitre : `Intro. ${c.avant} Suite.`;
      const apres = jouer(livre, c.avant, c.apres, c.langue);
      if (apres !== livre) {
        posees += 1;
        identiques(livre, apres);
      }
    }
    expect(posees).toBeGreaterThan(50);
  });
});
