/**
 * Le livre de test qui étalonne l'estimation des pages (tâche 6.10, D-188).
 *
 * Texte SYNTHÉTIQUE et déterministe : mots français courts et longs tirés au hasard (mot
 * moyen d'environ 5 lettres, proche du français courant), paragraphes de 40 à 90 mots, un
 * intertitre tous les sept paragraphes. Aucun texte d'un vrai livre. Il ne contient ni
 * schéma, ni liste, ni dialogue : un vrai livre paginera autrement (voir D-188).
 */

import type { PrintInput } from "./pdf.js";

const COURTS =
  "le la les un une des de du et à en que qui dans sur pour par est ne pas se ce il on au aux ses mais ou où si plus très bien tout avec sans nous vous elle sont fait".split(
    " ",
  );
const LONGS = (
  "livre page chapitre lecteur sauvegarde fichier ordinateur téléphone disque nuage copie " +
  "règle exemple habitude moment simple régulier important rapidement souvent toujours " +
  "jamais parfois comment pourquoi quand chaque aucun plusieurs ensemble ailleurs " +
  "retrouver conserver protéger vérifier restaurer imaginer comprendre commencer terminer " +
  "photographie souvenir document administratif professionnel numérique automatique " +
  "quotidienne semaine mois année régulièrement maison famille travail voyage question " +
  "réponse histoire personne problème solution besoin premier dernier ancien nouveau grand petit"
).split(" ");

function texte(nbMots: number, graine: number): string {
  let s = graine;
  const alea = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const blocs: string[] = [];
  let reste = nbMots;
  let n = 0;
  while (reste > 0) {
    const longueur = Math.min(reste, 40 + Math.floor(alea() * 50));
    const mots: string[] = [];
    for (let i = 0; i < longueur; i++) {
      const liste = alea() < 0.55 ? COURTS : LONGS;
      let m = liste[Math.floor(alea() * liste.length)] as string;
      if (i % 14 === 0) m = m.charAt(0).toUpperCase() + m.slice(1);
      mots.push(i % 14 === 13 ? `${m}.` : m);
    }
    if (n % 7 === 0) blocs.push(`## Partie ${String(n / 7 + 1)}`);
    blocs.push(mots.join(" ") + ".");
    reste -= longueur;
    n += 1;
  }
  return blocs.join("\n\n");
}

export function livreEtalon(mots: number, motsParChapitre: number): PrintInput {
  const chapitres = Math.max(1, Math.round(mots / motsParChapitre));
  const pieces: PrintInput["pieces"] = [
    { position: 0, kind: "avertissement", title: "Avertissement", content: texte(120, 1) },
    {
      position: 1,
      kind: "message-aux-lecteurs",
      title: "Message aux lecteurs",
      content: texte(180, 2),
    },
  ];
  for (let i = 0; i < chapitres; i++) {
    pieces.push({
      position: 2 + i,
      kind: "chapitre",
      title: `Chapitre ${String(i + 1)}`,
      content: texte(Math.round(mots / chapitres), 10 + i),
    });
  }
  return {
    title: "Guide d'étalonnage",
    subtitle: "Mesure",
    author: "Camille Verne",
    publisher: "Bee Éditions",
    language: "fr",
    year: "2026",
    aiMention: "Texte généré avec assistance d'une IA.",
    pieces,
    glossary: [],
  };
}
