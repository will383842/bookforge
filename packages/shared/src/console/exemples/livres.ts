/** Douze livres d'exemple, entièrement fictifs. Servent aux écrans et aux tests. */
import type { EtatLivre } from "../etat";
import { commun, depense, emp, etapes } from "./aide";

const chap = (
  numero: number,
  titre: string,
  etat: EtatLivre["chapitres"][number]["etat"],
  c: string,
  mots: number,
): EtatLivre["chapitres"][number] => ({
  numero,
  titre,
  etat,
  empreinte: etat === "a_ecrire" ? null : emp(c),
  mots: etat === "a_ecrire" ? 0 : mots,
  chemin: etat === "a_ecrire" ? null : `chapitres/${String(numero).padStart(2, "0")}.md`,
});

const tousPrets: EtatLivre["chapitres"] = [
  chap(0, "Introduction", "pret", "1", 900),
  chap(1, "Premier pas", "pret", "2", 3200),
  chap(2, "Le geste juste", "pret", "3", 3400),
];

export const brouillon: EtatLivre = {
  ...commun,
  id: "ex-brouillon",
  titre: "Le jardin des petites choses",
  etat: "brouillon",
  etapes: etapes(0, "a_faire"),
  depense: depense(0, 6000),
};

export const enCours: EtatLivre = {
  ...commun,
  id: "ex-en-cours",
  titre: "Ranger sans effort",
  etat: "en_cours",
  etapes: etapes(2),
  chapitres: [
    chap(0, "Introduction", "pret", "1", 900),
    chap(1, "Trier", "en_ecriture", "2", 1200),
    chap(2, "Classer", "a_ecrire", "3", 0),
  ],
  controles: [{ nom: "lisibilité", resultat: "non_fait" }],
  depense: depense(850, 6000, { cadrage: 200, plan: 650 }),
};

const accordBase = (
  accord: "sommaire" | "debut" | "livre_fini",
  id: string,
  titre: string,
  faites: number,
): EtatLivre => ({
  ...commun,
  id,
  titre,
  etat: "a_toi_de_jouer",
  etapes: etapes(faites, "a_faire"),
  chapitres: tousPrets,
  accordAttendu: { accord, empreinte: emp("a") },
  depense: depense(1900, 6000, { cadrage: 400, plan: 1500 }),
});

export const accordSommaire = accordBase(
  "sommaire",
  "ex-accord-sommaire",
  "Cuisiner en une heure",
  2,
);
export const accordDebut = accordBase("debut", "ex-accord-debut", "Dormir mieux, pas plus", 3);
export const accordLivreFini: EtatLivre = {
  ...accordBase("livre_fini", "ex-accord-livre-fini", "Apprendre à apprendre", 4),
  empreinteLivre: emp("b"),
  depense: depense(4200, 6000, { cadrage: 400, plan: 600, ecriture: 2200, relecture: 1000 }),
};

export const arrete: EtatLivre = {
  ...commun,
  id: "ex-arrete",
  titre: "Marcher chaque jour",
  etat: "arrete",
  etapes: etapes(2),
  chapitres: [
    chap(0, "Introduction", "pret", "1", 900),
    chap(1, "Le premier kilomètre", "en_ecriture", "2", 600),
  ],
  depense: depense(1100, 6000, { cadrage: 300, plan: 800 }),
};

export const creditsEpuises: EtatLivre = {
  ...commun,
  id: "ex-credits-epuises",
  titre: "Comprendre son budget",
  etat: "credits_epuises",
  etapes: etapes(2),
  chapitres: tousPrets.slice(0, 2),
  depense: depense(2500, 6000, { cadrage: 300, plan: 700, ecriture: 1500 }),
};

export const plafondAtteint: EtatLivre = {
  ...commun,
  id: "ex-plafond-atteint",
  titre: "Parler en public sans trembler",
  etat: "plafond_atteint",
  etapes: etapes(3),
  chapitres: tousPrets,
  depense: depense(6000, 6000, { cadrage: 500, plan: 1500, ecriture: 4000 }),
};

export const enPanne: EtatLivre = {
  ...commun,
  id: "ex-en-panne",
  titre: "Réparer soi-même",
  etat: "en_panne",
  etapes: etapes(2, "en_panne"),
  chapitres: tousPrets.slice(0, 1),
  causePanne: "Le service d'écriture ne répond plus. Le livre est sauvegardé, tu peux réessayer.",
  depense: depense(900, 6000, { cadrage: 300, plan: 600 }),
};

export const ancien: EtatLivre = {
  ...commun,
  id: "ex-ancien",
  titre: "Un vieux carnet de notes",
  etat: "ancien",
  etapes: etapes(3),
  chapitres: tousPrets,
  creeLe: "2025-03-01T09:00:00Z",
  misAJourLe: "2025-03-20T09:00:00Z",
  depense: depense(3000, 6000, { cadrage: 500, plan: 800, ecriture: 1700 }),
};

const termineBase: EtatLivre = {
  ...commun,
  id: "ex-termine",
  titre: "Tenir un petit potager",
  sousTitre: "Un guide pour débutants pressés",
  etat: "termine",
  etapes: etapes(7, "a_faire"),
  chapitres: tousPrets,
  empreinteLivre: emp("c"),
  schemas: [{ nom: "Calendrier des semis", chemin: "schemas/calendrier.svg" }],
  couverture: "couverture/face.png",
  fichiersPublies: [{ nom: "Livre numérique", chemin: "publie/livre.epub" }],
  controles: [
    { nom: "lisibilité", resultat: "reussi" },
    { nom: "faits vérifiés", resultat: "reussi" },
  ],
  depense: {
    totalCentimes: 7400,
    plafondCentimes: 6000 + 6000,
    parEtape: [
      { etape: "ecriture", centimes: 4000 },
      { etape: "relecture", centimes: 1400 },
      { etape: "fabrication", centimes: 2000 },
    ],
    parLangue: [
      { langue: "fr", centimes: 4400 },
      { langue: "en", centimes: 1500 },
      { langue: "no", centimes: 400 },
      { langue: "de", centimes: 1100 },
    ],
    parCompte: [
      { compte: "A", centimes: 5000 },
      { compte: "B", centimes: 2400 },
    ],
  },
  langues: [
    {
      code: "en",
      nom: "anglais",
      etat: "prete",
      titreTraduit: "Keeping a Small Vegetable Garden",
      empreinteFrancaisTraduit: emp("c"),
      depenseCentimes: 1500,
      plafondCentimes: 2000,
    },
    {
      code: "no",
      nom: "norvégien",
      etat: "en_cours",
      titreTraduit: "Et lite kjøkkenhage",
      empreinteFrancaisTraduit: emp("c"),
      depenseCentimes: 400,
      plafondCentimes: 2000,
    },
    {
      code: "de",
      nom: "allemand",
      etat: "a_mettre_a_jour",
      titreTraduit: "Der kleine Gemüsegarten",
      empreinteFrancaisTraduit: emp("9"),
      depenseCentimes: 1100,
      plafondCentimes: 2000,
    },
  ],
};
export const termine: EtatLivre = termineBase;

export const EXEMPLES: readonly EtatLivre[] = [
  brouillon,
  enCours,
  accordSommaire,
  accordDebut,
  accordLivreFini,
  arrete,
  creditsEpuises,
  plafondAtteint,
  enPanne,
  ancien,
  termine,
  {
    ...enCours,
    id: "ex-en-cours-relecture",
    titre: "Ranger sans effort, relecture",
    etapes: etapes(3),
    chapitres: [
      chap(0, "Introduction", "pret", "1", 900),
      chap(1, "Trier", "a_revoir", "2", 1200),
      chap(2, "Classer", "en_relecture", "3", 2000),
    ],
    depense: depense(2100, 6000, { cadrage: 200, plan: 650, ecriture: 1250 }),
  },
];
