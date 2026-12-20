/**
 * Page de copyright (6.5-A) : module pur, sans accès base ni modèle.
 *
 * Règles : une donnée absente n'est jamais imprimée (« ISBN : à venir » est interdit) ; son
 * nom va dans `absents`. Le lieu d'impression n'étant pas connu, il n'est jamais écrit.
 * Une seule mention IA, reçue telle quelle de `declaration-ia.ts` (source unique).
 */

export interface DonneesLegales {
  support: "papier" | "ebook";
  langue: string;
  titre: string;
  auteur: string;
  annee: number;
  editeur: { nom: string; adresse?: string };
  isbn?: string;
  depotLegal?: { mois: number; annee: number };
  prix?: string;
  impressionALaDemande: boolean;
  /** Papier : imprimeur et/ou pays d'impression ; date d'achèvement du tirage. Absents = signalés, jamais bloquants. */
  imprimeur?: string;
  paysImpression?: string;
  achevementTirage?: { mois: number; annee: number };
  mentionIa: string;
}

export interface PageProduite {
  kind: "copyright" | "sources";
  titre: string;
  contenu: string;
}

export interface ResultatPage {
  page: PageProduite | null;
  absents: string[];
  erreurs: string[];
}

/**
 * Neutralise le Markdown et les accolades (marqueurs `{{fig:…}}` du pipeline). Un
 * remplacement par fonction : les suites `$&` ou `$1` du texte restent littérales.
 */
export function echapperMarkdown(texte: string): string {
  return (
    texte
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[\\`*_{}[\]<>|~&]/g, (c) => `\\${c}`)
      // Début de ligne qui deviendrait un titre, une liste ou une liste numérotée.
      .replace(/^(#+|[-+])(?=\s|$)/, (m) => `\\${m}`)
      .replace(/^(\d{1,9})([.)])(?=\s|$)/, (_m, n: string, c: string) => `${n}\\${c}`)
  );
}

const MOIS = {
  fr: [
    "janvier",
    "février",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "août",
    "septembre",
    "octobre",
    "novembre",
    "décembre",
  ],
  en: [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ],
} as const;

const TEXTES = {
  fr: {
    droits: "Tous droits réservés.",
    editeur: "Éditeur : ",
    isbn: "ISBN : ",
    depot: "Dépôt légal : ",
    prix: "Prix : ",
    imprimeur: "Imprimeur : ",
    pays: "Pays d'impression : ",
    acheve: "Achevé d'imprimer : ",
    demande: "Impression à la demande.",
    reproduction:
      "Toute reproduction, même partielle, est interdite sans autorisation écrite de l'éditeur.",
  },
  en: {
    droits: "All rights reserved.",
    editeur: "Publisher: ",
    isbn: "ISBN: ",
    depot: "Legal deposit: ",
    prix: "Price: ",
    imprimeur: "Printer: ",
    pays: "Country of printing: ",
    acheve: "Printing completed: ",
    demande: "Print on demand.",
    reproduction: "No part of this book may be reproduced without written permission.",
  },
} as const;

/** Vérifie la clé de contrôle d'un ISBN-10 ou ISBN-13 (tirets et espaces tolérés). */
export function isbnValide(brut: string): boolean {
  const s = brut.replace(/[-\s]/g, "").toUpperCase();
  if (/^\d{13}$/.test(s)) {
    if (!s.startsWith("978") && !s.startsWith("979")) return false;
    let somme = 0;
    for (let i = 0; i < 12; i++) somme += Number(s[i]) * (i % 2 === 0 ? 1 : 3);
    return (10 - (somme % 10)) % 10 === Number(s[12]);
  }
  if (/^\d{9}[\dX]$/.test(s)) {
    let somme = 0;
    for (let i = 0; i < 10; i++) somme += (s[i] === "X" ? 10 : Number(s[i])) * (10 - i);
    return somme % 11 === 0;
  }
  return false;
}

export function composerPageLegale(d: DonneesLegales): ResultatPage {
  const erreurs: string[] = [];
  if (d.langue !== "fr" && d.langue !== "en") {
    return {
      page: null,
      absents: [],
      erreurs: [`Langue « ${d.langue} » : aucun texte légal prévu (seuls fr et en existent).`],
    };
  }
  const langue = d.langue;
  const t = TEXTES[langue];

  if (d.titre.trim() === "") erreurs.push("Titre vide.");
  if (d.auteur.trim() === "") erreurs.push("Nom d'auteur vide.");
  if (d.editeur.nom.trim() === "") erreurs.push("Nom de l'éditeur vide.");
  if (!Number.isInteger(d.annee) || d.annee < 1000 || d.annee > 9999)
    erreurs.push(`Année de copyright invalide : ${d.annee}.`);
  const isbn = d.isbn?.trim() ?? "";
  if (isbn !== "" && !isbnValide(isbn)) erreurs.push(`ISBN invalide (clé de contrôle) : ${isbn}.`);
  const depot = d.depotLegal;
  if (
    depot !== undefined &&
    (!Number.isInteger(depot.mois) ||
      depot.mois < 1 ||
      depot.mois > 12 ||
      !Number.isInteger(depot.annee) ||
      depot.annee < 1000 ||
      depot.annee > 9999)
  )
    erreurs.push(`Dépôt légal invalide : mois ${depot.mois}, année ${depot.annee}.`);
  const fin0 = d.achevementTirage;
  if (
    fin0 !== undefined &&
    (!Number.isInteger(fin0.mois) ||
      fin0.mois < 1 ||
      fin0.mois > 12 ||
      !Number.isInteger(fin0.annee) ||
      fin0.annee < 1000 ||
      fin0.annee > 9999)
  )
    erreurs.push(`Date d'achèvement du tirage invalide : mois ${fin0.mois}, année ${fin0.annee}.`);
  if (erreurs.length > 0) return { page: null, absents: [], erreurs };

  const papier = d.support === "papier";
  const absents: string[] = [];
  const adresse = d.editeur.adresse?.trim() ?? "";
  const prix = d.prix?.trim() ?? "";
  if (adresse === "") absents.push("adresse de l'éditeur");
  if (isbn === "") absents.push("ISBN");
  if (papier && depot === undefined) absents.push("dépôt légal");
  if (papier && prix === "") absents.push("prix");
  const imprimeur = d.imprimeur?.trim() ?? "";
  const pays = d.paysImpression?.trim() ?? "";
  const fin = d.achevementTirage;
  if (papier && imprimeur === "" && pays === "") absents.push("imprimeur ou pays d'impression");
  if (papier && fin === undefined) absents.push("date d'achèvement du tirage");

  const lignes: string[] = [
    echapperMarkdown(d.titre),
    `© ${d.annee} ${echapperMarkdown(d.auteur)}. ${t.droits}`,
    `${t.editeur}${echapperMarkdown(d.editeur.nom)}${adresse === "" ? "" : `, ${echapperMarkdown(adresse)}`}.`,
  ];
  if (isbn !== "") lignes.push(`${t.isbn}${isbn}`);
  if (depot !== undefined) lignes.push(`${t.depot}${MOIS[langue][depot.mois - 1]} ${depot.annee}`);
  if (prix !== "") lignes.push(`${t.prix}${echapperMarkdown(prix)}`);
  if (papier && d.impressionALaDemande) lignes.push(t.demande);
  if (papier && imprimeur !== "") lignes.push(`${t.imprimeur}${echapperMarkdown(imprimeur)}`);
  if (papier && pays !== "") lignes.push(`${t.pays}${echapperMarkdown(pays)}`);
  if (papier && fin !== undefined)
    lignes.push(`${t.acheve}${MOIS[langue][fin.mois - 1]} ${fin.annee}`);
  const mention = echapperMarkdown(d.mentionIa);
  if (mention !== "") lignes.push(mention);
  lignes.push(t.reproduction);

  return {
    page: { kind: "copyright", titre: "Copyright", contenu: lignes.join("\n\n") },
    absents,
    erreurs: [],
  };
}
