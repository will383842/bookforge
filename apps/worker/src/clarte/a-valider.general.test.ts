import { describe, expect, it } from "vitest";
import { aValider } from "./a-valider.js";

/**
 * Test général de la règle « à valider » (PR 56, sixième passage, D-190) : 2 400 corrections
 * engendrées à graine fixe, en français et en anglais, avec un fait cité qui contient presque
 * toujours la ligne corrigée (pour que la condition « mot absent du fait » ne cache pas les
 * autres). Un oracle INDÉPENDANT, écrit ici avec ses propres listes, juge chaque correction
 * posée seule (`aValider` rend `null`) :
 *  - V1 : elle ne change ni un chiffre, ni un nombre en lettres, ni un mot du temps, ni un mot
 *    d'ordre ou de négation, ni un symbole de quantité ;
 *  - V2 : elle n'ajoute aucun mot plein absent du fait ;
 *  - V3 : dans une phrase qui parle du temps, elle ne change qu'un nom propre ;
 *  - V4 : un fait est cité.
 * Chaque condition de la règle est ensuite retirée une à une : le test doit alors rougir.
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

const sansAccent = (s: string): string => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const mots = (s: string): string[] => s.match(/[\p{L}\p{M}]+|\d+/gu) ?? [];

/* Listes de l'oracle (elles ne viennent pas du module). */
const TEMPS = new Set(
  (
    "mars mai avril janvier juin hier demain depuis avant apres pendant siecle siecles nuit nuits " +
    "ans an annee annees tard tot heure heures min jour jours mois semaine quinquennat septennat " +
    "march april january june yesterday tomorrow since before after during century nights night " +
    "years year later earlier days day months hour hours week"
  ).split(" "),
);
const NOMBRES = new Set(
  "dix trois cinq douze trente quarante vingt dizaine trentaine mil cent ten three five twelve thirty forty xiv xv dozen".split(
    " ",
  ),
);
const ORDRE_NEG = new Set(
  "ne n pas plus jamais sans not no never without avant apres before after depuis since".split(" "),
);
const OUTILS = new Set(
  (
    "le la les l un une des du de d a au aux en et ou mais est sont ont ete the a an and but of to " +
    "in on at for with by from is are was were has have had"
  ).split(" "),
);
const NOMS_PROPRES = new Set(
  "dupont dupond durand martin lefevre bernard moreau paris lyon rouen lille london leeds york bath".split(
    " ",
  ),
);

interface Cas {
  avant: string;
  apres: string;
  fait: string | null;
  langue: string;
}

function engendrer(n: number): Cas[] {
  const h = graine(190);
  const e = (k: number): number => Math.floor(h() * k);
  const p = <T>(l: readonly T[]): T => l[e(l.length)] as T;
  const cas: Cas[] = [];

  const FR = {
    noms: ["Dupont", "Durand", "Martin", "Lefèvre", "Bernard", "Moreau"],
    lieux: ["Paris", "Lyon", "Rouen", "Lille"],
    choses: ["salle", "halle", "tour", "gare", "école", "galerie"],
    adjs: ["grande", "vaste", "ancienne", "belle", "petite"],
    temps: [
      "en mars 2021",
      "le 4 mai",
      "depuis dix ans",
      "pendant trois nuits",
      "avant la guerre",
      "en 1450",
      "au XIVe siècle",
      "dix ans plus tard",
      "il y a douze ans",
      "à 2 h",
      "après 90 min",
      "sous le quinquennat",
    ],
    negs: ["n'a pas", "n'a jamais", "n'a plus", "a sans doute"],
    qtes: [
      "30 salles",
      "40 salles",
      "12 %",
      "30 €",
      "une dizaine de salles",
      "une trentaine de salles",
    ],
    plus: ["plus tard", "plus tôt"],
  };
  const EN = {
    noms: ["Dupont", "Durand", "Martin", "Moreau", "Bernard"],
    lieux: ["London", "Leeds", "York", "Bath"],
    choses: ["hall", "tower", "station", "school", "gallery"],
    adjs: ["big", "vast", "old", "fine", "small"],
    temps: [
      "in March 2021",
      "on May 4",
      "since ten years",
      "for three nights",
      "before the war",
      "in 1450",
      "in the 14th century",
      "ten years later",
      "twelve years ago",
      "at 2 h",
      "after 90 min",
    ],
    negs: ["did not", "did never", "did no", "did without"],
    qtes: ["30 halls", "40 halls", "12 %", "£30", "a dozen halls", "thirty halls"],
    plus: ["later", "earlier"],
  };

  for (let i = 0; i < n; i += 1) {
    const fr = h() < 0.6;
    const L = fr ? FR : EN;
    const langue = h() < 0.05 ? "de" : fr ? "fr" : "en";
    const base = {
      nom: p(L.noms),
      lieu: p(L.lieux),
      chose: p(L.choses),
      adj: p(L.adjs),
      temps: p(L.temps),
      neg: p(L.negs),
      qte: p(L.qtes),
      plus: p(L.plus),
      avecTemps: h() < 0.6,
      avecNeg: h() < 0.3,
      avecQte: h() < 0.3,
      adjPresent: h() < 0.8,
    };
    const ligne = (b: typeof base): string => {
      const verbe = b.avecNeg ? b.neg : fr ? "a ouvert" : "opened";
      const adj = b.adjPresent ? `${b.adj} ` : "";
      const t = b.avecTemps ? ` ${b.temps}` : "";
      const q = b.avecQte ? ` (${b.qte})` : "";
      return fr
        ? `${b.nom} ${verbe} la ${adj}${b.chose} à ${b.lieu}${t}${q}.`
        : `${b.nom} ${verbe} the ${adj}${b.chose} in ${b.lieu}${t}${q}.`;
    };
    const apres = { ...base };
    const type = e(11);
    if (type === 0) apres.lieu = p(L.lieux);
    else if (type === 1) apres.nom = p(L.noms);
    else if (type === 2) apres.chose = p(L.choses);
    else if (type === 3) apres.adj = p(L.adjs);
    else if (type === 4) {
      apres.avecTemps = true;
      base.avecTemps = true;
      apres.temps = p(L.temps);
    } else if (type === 5) {
      apres.avecNeg = true;
      base.avecNeg = true;
      apres.neg = p(L.negs);
    } else if (type === 6) {
      apres.avecQte = true;
      base.avecQte = true;
      apres.qte = p(L.qtes);
    } else if (type === 7) apres.adjPresent = !base.adjPresent;
    else if (type === 8) {
      apres.avecTemps = true;
      base.avecTemps = true;
      base.temps = fr ? "dix ans plus tard" : "ten years later";
      apres.temps = fr ? `dix ans ${apres.plus}` : `ten years ${apres.plus}`;
    } else if (type === 9) {
      // Un mot plein ajouté ailleurs que dans un fait : le fait cité ne le contient pas.
      apres.adj = fr ? "immense" : "huge";
    }
    const avantTexte = ligne(base);
    let apresTexte = ligne(apres);
    if (type === 10) apresTexte = apresTexte.replace(/e /, "é ").replace(/a /, "à ");
    const contact = h() < 0.5 ? ` ${fr ? "Contact" : "Contact"} : M. ${apres.nom}.` : "";
    const fait = h() < 0.05 ? null : type === 9 ? "Un fait sans rapport." : apresTexte + contact;
    cas.push({ avant: avantTexte, apres: apresTexte, fait, langue });
  }
  return cas;
}

interface Verdict {
  posees: number;
  violations: string[];
}

function juger(cas: readonly Cas[], sans: ReadonlySet<number>): Verdict {
  const violations: string[] = [];
  let posees = 0;
  for (const c of cas) {
    const faits = c.fait === null ? [] : [{ claim: c.fait }];
    if (aValider(c.avant, c.apres, c.langue, faits, sans) !== null) continue;
    posees += 1;
    const A = mots(c.avant).map(sansAccent);
    const B = mots(c.apres).map(sansAccent);
    const retires = A.filter((m, i) => B.indexOf(m) === -1 || A.indexOf(m) !== i).filter(
      (m) => B.filter((x) => x === m).length < A.filter((x) => x === m).length,
    );
    const ajoutes = B.filter(
      (m) => B.filter((x) => x === m).length > A.filter((x) => x === m).length,
    );
    const changes = [...new Set([...retires, ...ajoutes])];
    const motsFait = new Set(mots(c.fait ?? "").map(sansAccent));
    const note = (v: string): void => {
      violations.push(`${v} : « ${c.avant} » → « ${c.apres} »`);
    };
    if (c.fait === null) note("V4");
    if (changes.some((m) => /\d/.test(m) || NOMBRES.has(m) || TEMPS.has(m) || ORDRE_NEG.has(m)))
      note("V1");
    if (/[%€£]/.test(c.avant) !== /[%€£]/.test(c.apres)) note("V1 symbole");
    if (ajoutes.some((m) => !OUTILS.has(m) && !motsFait.has(m))) note("V2");
    const phrases = [c.avant, c.apres];
    const phraseTemps = phrases.some((ph) =>
      mots(ph).some((m) => /^\d{4}$/.test(m) || TEMPS.has(sansAccent(m))),
    );
    if (phraseTemps && changes.some((m) => !NOMS_PROPRES.has(m))) note("V3");
  }
  return { posees, violations };
}

describe("à valider : test général sur 2 400 corrections engendrées (graine fixe)", () => {
  const cas = engendrer(2400);

  it("le corpus est assez grand et couvre le français et l'anglais", () => {
    expect(cas.length).toBeGreaterThanOrEqual(2000);
    expect(cas.some((c) => c.langue === "fr")).toBe(true);
    expect(cas.some((c) => c.langue === "en")).toBe(true);
  });

  it("aucune correction posée seule ne change un nombre ni un mot du temps, ni n'ajoute un mot plein absent du fait", () => {
    const v = juger(cas, new Set());
    expect(v.violations.slice(0, 5)).toEqual([]);
    expect(v.posees).toBeGreaterThan(100);
    expect(v.posees).toBeLessThan(cas.length);
  });

  it.each([1, 2, 3, 4, 5])("le test rougit quand on retire la condition %i", (condition) => {
    const v = juger(cas, new Set([condition]));
    expect(v.violations.length).toBeGreaterThan(0);
  });
});
