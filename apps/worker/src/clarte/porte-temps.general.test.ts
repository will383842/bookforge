import { describe, expect, it } from "vitest";
import type { FactCheckReport, FactFinding } from "@bookforge/shared";
import { preparerCorrections } from "./corrections-faits.js";

/**
 * Test général de la porte du temps (PR 56, quatrième passage) : plus de 2 000 lignes engendrées
 * à partir de gabarits (date, quantité, lexique du temps ; français et anglais), graine fixe,
 * aucune dépendance. Propriété vérifiée : toute correction ACCEPTÉE qui change une date donne
 * exactement la date d'un fait qui ne contient que cette date, et aucune correction acceptée ne
 * change un mot du temps voisin d'une date.
 */

const MOIS_FR =
  "janvier février mars avril mai juin juillet août septembre octobre novembre décembre".split(" ");
const MOIS_EN =
  "January February March April May June July August September October November December".split(
    " ",
  );

/** Générateur à graine fixe (mulberry32). */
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

interface D {
  j?: number;
  m?: number;
  a: number;
}
type Forme = "jma" | "ma" | "ea";

const cle = (d: D): string => `${d.j ?? "-"}/${d.m ?? "-"}/${d.a}`;

function ecrire(d: D, forme: Forme, langue: "fr" | "en"): string {
  const mois = (langue === "fr" ? MOIS_FR : MOIS_EN)[(d.m ?? 1) - 1] ?? "";
  if (forme === "jma") {
    return langue === "fr" ? `le ${d.j} ${mois} ${d.a}` : `on ${mois} ${d.j}, ${d.a}`;
  }
  if (forme === "ma") return langue === "fr" ? `en ${mois} ${d.a}` : `in ${mois} ${d.a}`;
  return langue === "fr" ? `en ${d.a}` : `in ${d.a}`;
}

const rapport = (finding: FactFinding): FactCheckReport => ({
  wordCountBefore: 100,
  wordCountAfter: 100,
  findings: [finding],
  unverifiable: [],
  totals: { claimsChecked: 1, sourced: 0, orphan: 0, contradicted: 1, imprecise: 0 },
});

interface Fait {
  texte: string;
  /** Dates lues par l'oracle ; « chiffres » = écrite 03/04/2021, qui ne prouve rien. */
  dates: (D | "chiffres")[];
}

const NEUTRES_AVANT = ["Dupont", "a", "ouvert", "la", "grande", "salle"];
const NEUTRES_APRES = ["pour", "les", "visiteurs", "de", "Paris"];
const TEMPS_VOISINS = ["depuis", "avant", "fin", "début", "après", "dernier"];
const TEMPS_VOISINS_EN = ["since", "before", "late", "early", "after", "last"];

describe("porte du temps : test général sur des lignes engendrées", () => {
  it("toute correction acceptée qui change une date donne exactement la date d'un fait", () => {
    const hasard = graine(190);
    const entier = (n: number): number => Math.floor(hasard() * n);
    const choisir = <T>(l: readonly T[]): T => l[entier(l.length)] as T;
    const unJour = (): D => ({ j: 1 + entier(28), m: 1 + entier(12), a: 1990 + entier(40) });
    const lire = (d: D, forme: Forme): D =>
      forme === "jma" ? d : forme === "ma" ? { m: d.m as number, a: d.a } : { a: d.a };

    const NB = 2400;
    let acceptes = 0;
    let refuses = 0;
    let dateChangeeAcceptee = 0;

    for (let n = 0; n < NB; n += 1) {
      const langue: "fr" | "en" = hasard() < 0.5 ? "fr" : "en";
      const gabarit = choisir([
        "date",
        "date",
        "date",
        "voisin",
        "lexique",
        "quantite",
        "deux",
        "annee-quantite",
        "duree",
      ]);
      const forme: Forme = choisir(["jma", "ma", "ea"]);
      const ancienne = unJour();
      const faitJour = unJour();
      const cible = hasard() < 0.5 ? faitJour : unJour();
      const nouvelleJour: D =
        hasard() < 0.15 ? { j: faitJour.j, m: unJour().m, a: faitJour.a } : cible;
      const ancien = lire(ancienne, forme);
      const nouveau = lire(nouvelleJour, forme);

      // Les faits : la date du fait dans une forme au hasard, deux faits, un fait à deux dates…
      const ecrireFait = (d: D, f: Forme): Fait => ({
        texte: `${langue === "fr" ? "Ouvert" : "Opened"} ${ecrire(lire(d, f), f, langue)}.`,
        dates: [lire(d, f)],
      });
      const faits: Fait[] = [];
      const typeFaits = choisir([
        "un",
        "un",
        "deux",
        "double",
        "chiffres",
        "aucun",
        "plage",
        "qualificatif",
        "de-annee",
      ]);
      const formeFait: Forme = hasard() < 0.7 ? forme : choisir(["jma", "ma", "ea"]);
      if (typeFaits === "un") faits.push(ecrireFait(faitJour, formeFait));
      else if (typeFaits === "deux") {
        faits.push(ecrireFait(faitJour, formeFait), ecrireFait(unJour(), formeFait));
      } else if (typeFaits === "double") {
        const autre = unJour();
        faits.push({
          texte: `${ecrire(lire(faitJour, formeFait), formeFait, langue)} et ${ecrire(lire(autre, formeFait), formeFait, langue)}.`,
          dates: [lire(faitJour, formeFait), lire(autre, formeFait)],
        });
      } else if (
        typeFaits === "plage" ||
        typeFaits === "qualificatif" ||
        typeFaits === "de-annee"
      ) {
        // Faits qui NE prouvent rien (PR 56 5e passage, point 1) : plage, qualificatif, seconde
        // année écrite « de AAAA ». Leur date est lisible, mais le fait n'est pas net.
        const d = lire(faitJour, formeFait);
        const ecrite = ecrire(d, formeFait, langue);
        let texte: string;
        if (typeFaits === "plage") {
          const mois = (langue === "fr" ? MOIS_FR : MOIS_EN)[(faitJour.m ?? 1) - 1] ?? "";
          texte =
            langue === "fr"
              ? `Le salon s'est tenu du 1 au ${faitJour.j} ${mois} ${faitJour.a}.`
              : `The fair ran from ${mois} 1 to ${mois} ${faitJour.j}, ${faitJour.a}.`;
        } else if (typeFaits === "qualificatif") {
          const q = choisir(
            langue === "fr" ? ["avant", "fin", "après"] : ["before", "late", "after"],
          );
          texte = `${langue === "fr" ? "Ouvert" : "Opened"} ${q} ${ecrite}.`;
        } else {
          texte =
            langue === "fr"
              ? `Ouvert ${ecrite}, selon le rapport de ${1990 + entier(40)}.`
              : `Opened ${ecrite}, according to the report of ${1990 + entier(40)}.`;
        }
        faits.push({ texte, dates: ["chiffres"] });
      } else if (typeFaits === "chiffres") {
        faits.push({
          texte: `Ouvert ${String(faitJour.j).padStart(2, "0")}/${String(faitJour.m).padStart(2, "0")}/${faitJour.a}.`,
          dates: ["chiffres"],
        });
      }

      const avantMots = [choisir(NEUTRES_AVANT), choisir(NEUTRES_AVANT)];
      const apresMots = [choisir(NEUTRES_APRES), choisir(NEUTRES_APRES)];
      let avant: string;
      let apres: string;
      let nouvelles: D[] = [];
      let voisinTemps = false;
      let lexiqueChange = false;
      let anneeQuantite = false;
      let dureeChangee = false;
      let quantite: { nouveau: string; mot: string } | null = null;
      const mot = (l: string[]): string => l.join(" ");
      const tempsListe = langue === "fr" ? TEMPS_VOISINS : TEMPS_VOISINS_EN;

      if (gabarit === "date") {
        // Date remplacée, voisins neutres ou, une fois sur trois, un mot du temps voisin.
        if (hasard() < 0.33) {
          avantMots[1] = choisir(tempsListe);
          voisinTemps = true;
        }
        const w = mot(avantMots);
        avant = `${w} ${ecrire(ancien, forme, langue)} ${mot(apresMots)}.`;
        apres = `${w} ${ecrire(nouveau, forme, langue)} ${mot(apresMots)}.`;
        nouvelles = cle(ancien) !== cle(nouveau) ? [nouveau] : [];
      } else if (gabarit === "voisin") {
        // Date inchangée, mot voisin remplacé.
        const w1 = mot(avantMots);
        const w2 = `${avantMots[0]} ${choisir(NEUTRES_AVANT.filter((x) => x !== avantMots[1]))}`;
        avant = `${w1} ${ecrire(ancien, forme, langue)} ${mot(apresMots)}.`;
        apres = `${w2} ${ecrire(ancien, forme, langue)} ${mot(apresMots)}.`;
        // Si le mot voisin n'a pas changé, la ligne est identique : rien à vérifier.
      } else if (gabarit === "lexique") {
        const x = choisir(tempsListe);
        let y = choisir(tempsListe);
        if (y === x) y = tempsListe[(tempsListe.indexOf(x) + 1) % tempsListe.length] as string;
        avant = `${mot(avantMots)} ${x} ${ecrire(ancien, forme, langue)} ${mot(apresMots)}.`;
        apres = `${mot(avantMots)} ${y} ${ecrire(ancien, forme, langue)} ${mot(apresMots)}.`;
        lexiqueChange = true;
      } else if (gabarit === "quantite") {
        const unite = langue === "fr" ? "élèves" : "pupils";
        // Hors de 1000 à 2100 : dans cet intervalle, c'est une année (gabarit « annee-quantite »).
        const avantN = 2200 + entier(1100);
        const apresN = hasard() < 0.5 ? 2200 + entier(1100) : avantN + 1;
        const w = mot(avantMots);
        // Quantité sans date ; parfois collée à une date inchangée plus loin.
        const suite = hasard() < 0.3 ? ` ${ecrire(ancien, forme, langue)}` : "";
        avant = `${w} ${avantN} ${unite}${suite}.`;
        apres = `${w} ${apresN} ${unite}${suite}.`;
        quantite = { nouveau: String(apresN), mot: unite };
        const f = hasard();
        faits.length = 0;
        if (f < 0.4) faits.push({ texte: `${apresN} ${unite}.`, dates: [] });
        else if (f < 0.7) faits.push({ texte: `Il y avait ${apresN} élèves.`, dates: [] });
        else
          faits.push({
            texte: `${langue === "fr" ? "En" : "In"} ${apresN}.`,
            dates: [{ a: apresN }],
          });
      } else if (gabarit === "annee-quantite") {
        // Un nombre de 1000 à 2100 est TOUJOURS une année : jamais corrigé comme une quantité.
        const avantN = 1000 + entier(1100);
        const apresN = avantN + 1 + entier(50);
        const unite = langue === "fr" ? "exemplaires" : "copies";
        avant = `${mot(avantMots)} ${langue === "fr" ? "tiré à" : "printed at"} ${avantN} ${unite}.`;
        apres = `${mot(avantMots)} ${langue === "fr" ? "tiré à" : "printed at"} ${apresN} ${unite}.`;
        faits.length = 0;
        faits.push({ texte: `${apresN} ${unite}.`, dates: [] });
        anneeQuantite = true;
      } else if (gabarit === "duree") {
        // « Dix ans plus tard » → « plus tôt » : tout mot du temps gèle son voisinage.
        const n = choisir(langue === "fr" ? ["Dix", "Trois", "Vingt"] : ["Ten", "Three", "Twenty"]);
        const u = choisir(langue === "fr" ? ["ans", "jours", "mois"] : ["years", "days", "months"]);
        const [p1, p2] = langue === "fr" ? ["plus tard", "plus tôt"] : ["later", "earlier"];
        avant = `${n} ${u} ${p1}, ${mot(apresMots)}.`;
        apres = `${n} ${u} ${p2}, ${mot(apresMots)}.`;
        dureeChangee = true;
      } else {
        // Deux dates changées d'un coup (ou deux dates dont une seule change).
        const autreAvant = lire(unJour(), forme);
        const autreApres = hasard() < 0.5 ? autreAvant : lire(unJour(), forme);
        avant = `${mot(avantMots)} ${ecrire(ancien, forme, langue)} puis ${ecrire(autreAvant, forme, langue)} ${mot(apresMots)}.`;
        apres = `${mot(avantMots)} ${ecrire(nouveau, forme, langue)} puis ${ecrire(autreApres, forme, langue)} ${mot(apresMots)}.`;
        nouvelles = [
          ...(cle(ancien) !== cle(nouveau) ? [nouveau] : []),
          ...(cle(autreAvant) !== cle(autreApres) ? [autreApres] : []),
        ];
      }

      if (avant === apres) continue;
      const finding: FactFinding = {
        location: "chapitre 1",
        kind: "nombre",
        status: "contredite",
        severity: "important",
        recommendation: "attenuer",
        note: "note",
        claim: avant,
        suggestedText: apres,
      };
      const plan = preparerCorrections(
        rapport(finding),
        [{ position: 1, kind: "chapitre", title: "Chapitre 1", content: avant }],
        faits.map((f, i) => ({
          id: `f${i}`,
          claim: f.texte,
          sourceUrl: `https://exemple.test/f${i}`,
        })),
        langue,
      );
      const accepte = plan.corrections.length === 1;
      if (accepte) acceptes += 1;
      else refuses += 1;
      const ligne = `${avant} => ${apres} [${faits.map((f) => f.texte).join(" | ")}]`;

      if (!accepte) {
        expect(plan.nonCorriges, ligne).toHaveLength(1);
        continue;
      }
      // Un seul bloc : deux dates changées d'un coup ne passent jamais.
      expect(nouvelles.length, ligne).toBeLessThanOrEqual(1);
      if (anneeQuantite) expect.fail(`année prise pour une quantité et acceptée : ${ligne}`);
      if (dureeChangee) expect.fail(`durée changée et acceptée : ${ligne}`);
      if (lexiqueChange) expect.fail(`mot du temps changé et accepté : ${ligne}`);
      if (voisinTemps) expect.fail(`mot du temps voisin d'une date et accepté : ${ligne}`);
      if (gabarit === "voisin") expect.fail(`mot voisin d'une date changé et accepté : ${ligne}`);
      for (const d of nouvelles) {
        dateChangeeAcceptee += 1;
        const preuves = faits.filter((f) => {
          const d0 = f.dates[0];
          return (
            f.dates.length === 1 && d0 !== undefined && d0 !== "chiffres" && cle(d0) === cle(d)
          );
        });
        expect(preuves.length, `date inventée acceptée : ${ligne}`).toBeGreaterThan(0);
      }
      if (quantite !== null) {
        const prouve = faits.some((f) =>
          new RegExp(`(?<![\\d])${quantite.nouveau}\\s+(?:${quantite.mot}|élèves)`).test(f.texte),
        );
        expect(prouve, `quantité inventée acceptée : ${ligne}`).toBe(true);
      }
    }

    // Le test n'est pas vide : des lignes acceptées, des lignes refusées, des dates changées.
    expect(NB).toBeGreaterThanOrEqual(2000);
    expect(acceptes).toBeGreaterThan(100);
    expect(refuses).toBeGreaterThan(500);
    expect(dateChangeeAcceptee).toBeGreaterThan(50);
  });
});
