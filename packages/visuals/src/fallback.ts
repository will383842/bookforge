/**
 * Le gabarit de secours (docs/11 §1.4) : après trois régénérations refusées par J11,
 * « fallback : schéma SVG simplifié depuis un gabarit maîtrisé (JAMAIS de trou dans le
 * livre) ».
 *
 * **D-092, chantier n°1, enfin câblé.** La version d'origine composait un TITRE dans
 * l'image, un sous-titre en une seule ligne centrée qui débordait du cadre des deux côtés
 * dès qu'il dépassait une soixantaine de signes, et des libellés jamais renvoyés à la ligne
 * — donc tronqués en plein mot. D-092 l'avait mesuré et nommé : « le gabarit de secours doit
 * obéir aux mêmes lois que ce qu'il remplace : retour à la ligne dans les boîtes, jamais de
 * troncature, ni titre ni sous-titre ni boîte de renvoi. Un secours qui viole les règles du
 * juge n'est pas un secours, c'est une contrebande. » La correction n'avait pas été posée,
 * et sept figures sur vingt du « Second » en portaient encore la marque.
 *
 * Trois lois, donc, tenues ici plutôt que promises :
 *  1. **Aucun titre, aucun sous-titre dans l'image.** La légende du livre les porte déjà ;
 *     les répéter dans le dessin, c'est les imprimer deux fois et voler la place au schéma.
 *  2. **Retour à la ligne, jamais de troncature.** Une boîte grandit pour contenir son
 *     texte. Un mot coupé au milieu est un défaut visible par tout lecteur et par aucun test.
 *  3. **Aucune boîte de renvoi.** « Voir le texte ci-contre » n'est pas une information,
 *     c'est un aveu.
 */

import type { ArtDirection } from "@bookforge/shared";
import { z } from "zod";
import { fontFaceSchema, PILE_SANS } from "./typo-schema.js";

const fallbackInputSchema = z
  .object({
    /** Les étapes/éléments à empiler. Sept au plus : la borne de l'annexe 99 F.2. */
    labels: z.array(z.string().min(1)).min(1).max(7),
  })
  .strict();

export type FallbackInput = z.input<typeof fallbackInputSchema>;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function roleHex(charte: ArtDirection, role: string, defaut: string): string {
  return charte.palette.find((entry) => entry.role === role)?.hex ?? defaut;
}

/* ------------------------------------------------------------------ géométrie */

const LARGEUR = 820;
const BOITE_LARGEUR = 620;
const RAYON = 18;
const TRAIT = 2.6;
/** Diamètre de la pastille numérotée. */
const PASTILLE = 46;
const PADDING_X = 28;
const LIGNE_HAUTEUR = 30;
const FONTE = 21;
const ECART = 46;
const MARGE = 28;

/**
 * Largeur approchée d'une chaîne, en unités du viewBox.
 *
 * Il n'y a pas de moteur de texte ici : le SVG est composé sans navigateur, et le seul moyen
 * honnête de décider d'un retour à la ligne est d'ESTIMER. Le facteur 0,52 em est mesuré sur
 * IBM Plex Sans en graisse 600 pour du français courant — il surestime légèrement, ce qui est
 * le bon sens de l'erreur : une boîte un peu trop large ne casse rien, une boîte trop étroite
 * laisse le texte déborder.
 */
function largeurApprochee(texte: string, taille: number): number {
  return texte.length * taille * 0.52;
}

/**
 * Découpe un libellé en lignes qui tiennent dans la largeur utile.
 *
 * Un mot plus long que la ligne n'est PAS coupé : il déborde légèrement, et c'est le
 * moindre mal. Couper « intercommunautaire » en « intercommu- / nautaire » sans dictionnaire
 * de césure produit des coupures fausses, et une coupure fausse se voit plus qu'un mot large.
 */
export function replierEnLignes(texte: string, largeurUtile: number, taille: number): string[] {
  const mots = texte.split(/\s+/).filter((mot) => mot.length > 0);
  const lignes: string[] = [];
  let courante = "";
  for (const mot of mots) {
    const essai = courante === "" ? mot : `${courante} ${mot}`;
    if (largeurApprochee(essai, taille) <= largeurUtile || courante === "") {
      courante = essai;
    } else {
      lignes.push(courante);
      courante = mot;
    }
  }
  if (courante !== "") lignes.push(courante);
  return lignes.length === 0 ? [texte] : lignes;
}

/**
 * Retire la numérotation déjà présente en tête de libellé (« 1. », « 2) », « 3 · »).
 *
 * La pastille PORTE le numéro. Sans ce nettoyage, la figure affiche « ① 1. Courrier vers
 * l'extérieur » — le numéro deux fois, à deux centimètres d'écart. C'est le défaut le plus
 * visible d'un schéma numéroté, et il vient toujours de la même cause : la source portait
 * déjà son rang.
 */
export function sansNumerotation(label: string): string {
  return label.replace(/^\s*\d+\s*[.)°·–—-]\s*/u, "").trim() || label.trim();
}

/**
 * Extrait les libellés de nœuds d'un code Mermaid.
 *
 * **Pourquoi le secours lit le code refusé plutôt que d'inventer.** Le repli survient après
 * trois rendus refusés par le juge de maquette. Refusé ne veut pas dire vide : ces rendus
 * portaient les vraies étapes du schéma, écrites par l'étape qui avait lu le chapitre. Les
 * jeter pour empiler « titre / message tronqué / voir le texte ci-contre » revenait à
 * remplacer une figure imparfaite par une figure muette — et c'est exactement ce que le
 * livre imprimait.
 *
 * Couvre les quatre formes de nœud de mermaid (`[]`, `()`, `{}`, `[[]]`), guillemets
 * optionnels, et convertit les `<br/>` en espaces : une coupure de ligne décidée pour un
 * autre gabarit n'a pas à survivre dans celui-ci.
 */
export function libellesDepuisMermaid(code: string): string[] {
  const libelles: string[] = [];
  const vus = new Set<string>();
  const motif = /(?:^|[\s;])[A-Za-z_][\w-]*\s*(\[\[|\[|\(\(|\(|\{)\s*(.+?)\s*(?:\]\]|\]|\)\)|\)|\})/g;
  for (const trouve of code.matchAll(motif)) {
    const brut = (trouve[2] ?? "")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/^["'`]|["'`]$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    // Un libellé vide, purement numérique, ou déjà vu n'apporte rien à la pile.
    if (brut === "" || /^\d+$/.test(brut) || vus.has(brut.toLowerCase())) continue;
    vus.add(brut.toLowerCase());
    libelles.push(brut);
  }
  return libelles;
}

/**
 * Découpe un message en propositions, dernier recours quand aucun code n'est disponible.
 * On coupe sur la ponctuation forte, jamais au compte de caractères : une phrase entière
 * dit quelque chose, soixante signes coupés au hasard ne disent rien.
 */
export function propositionsDuMessage(message: string): string[] {
  return message
    .split(/(?<=[.!?;:])\s+|\s+—\s+/u)
    .map((part) => part.replace(/[.;:]\s*$/, "").trim())
    .filter((part) => part.length > 0);
}

/**
 * Les libellés du gabarit de secours, dans l'ordre de préférence : ceux du dernier code
 * rendu, sinon les propositions du message unique. Bornés à sept (annexe 99 F.2).
 */
export function libellesDeSecours(sourceCode: string | null, singleMessage: string): string[] {
  const depuisCode = sourceCode === null ? [] : libellesDepuisMermaid(sourceCode);
  const retenus = depuisCode.length > 0 ? depuisCode : propositionsDuMessage(singleMessage);
  const bornes = retenus.slice(0, 7);
  return bornes.length > 0 ? bornes : [singleMessage.trim()];
}

/**
 * Construit le SVG de secours : des boîtes numérotées, reliées, et rien d'autre.
 * Déterministe — même entrée, même SVG au caractère près : le Livre d'Or le compare en
 * golden file.
 */
export function buildFallbackSvg(input: FallbackInput, charte: ArtDirection): string {
  const { labels } = fallbackInputSchema.parse(input);

  const fond = roleHex(charte, "fond", "#ffffff");
  const encre = roleHex(charte, "encre", "#1a1a1a");

  const numerote = labels.length > 1;
  const xBoite = (LARGEUR - BOITE_LARGEUR) / 2;
  const xTexte = xBoite + PADDING_X + (numerote ? PASTILLE + 20 : 0);
  const largeurUtile = BOITE_LARGEUR - (xTexte - xBoite) - PADDING_X;

  const rendus = labels.map((label) => {
    const lignes = replierEnLignes(numerote ? sansNumerotation(label) : label, largeurUtile, FONTE);
    // La boîte s'ajuste à son contenu — c'est la loi n°2. Un plancher garde une allure
    // régulière quand tous les libellés tiennent sur une ligne.
    const hauteur = Math.max(PASTILLE + 28, lignes.length * LIGNE_HAUTEUR + 34);
    return { lignes, hauteur };
  });

  const hauteurTotale =
    MARGE * 2 + rendus.reduce((somme, r) => somme + r.hauteur, 0) + ECART * (rendus.length - 1);

  const blocs: string[] = [];
  let y = MARGE;
  for (const [index, rendu] of rendus.entries()) {
    blocs.push(
      `<rect x="${xBoite}" y="${y}" width="${BOITE_LARGEUR}" height="${rendu.hauteur}" ` +
        `rx="${RAYON}" ry="${RAYON}" fill="${fond}" stroke="${encre}" stroke-width="${TRAIT}" ` +
        `stroke-linejoin="round"/>`,
    );
    if (numerote) {
      const cx = xBoite + PADDING_X + PASTILLE / 2;
      const cy = y + rendu.hauteur / 2;
      blocs.push(
        `<circle cx="${cx}" cy="${cy}" r="${PASTILLE / 2}" fill="${encre}"/>`,
        `<text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" ` +
          `font-size="${FONTE + 1}" font-weight="700" fill="${fond}">${index + 1}</text>`,
      );
    }
    // Le texte est centré VERTICALEMENT dans sa boîte, ligne à ligne.
    const premiereLigne =
      y + rendu.hauteur / 2 - ((rendu.lignes.length - 1) * LIGNE_HAUTEUR) / 2;
    for (const [i, ligne] of rendu.lignes.entries()) {
      blocs.push(
        `<text x="${xTexte}" y="${premiereLigne + i * LIGNE_HAUTEUR}" ` +
          `dominant-baseline="central" font-size="${FONTE}" font-weight="600" ` +
          `fill="${encre}">${escapeXml(ligne)}</text>`,
      );
    }

    if (index < rendus.length - 1) {
      const haut = y + rendu.hauteur;
      const bas = haut + ECART;
      const cx = LARGEUR / 2;
      blocs.push(
        `<line x1="${cx}" y1="${haut + 6}" x2="${cx}" y2="${bas - 14}" stroke="${encre}" ` +
          `stroke-width="${TRAIT}" stroke-linecap="round"/>`,
        `<path d="M ${cx - 9} ${bas - 15} L ${cx} ${bas - 4} L ${cx + 9} ${bas - 15} Z" ` +
          `fill="${encre}"/>`,
      );
    }
    y += rendu.hauteur + ECART;
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LARGEUR} ${hauteurTotale}" ` +
    `width="${LARGEUR}" height="${hauteurTotale}" font-family='${PILE_SANS}'>` +
    `<style>${fontFaceSchema()}</style>` +
    `<rect x="0" y="0" width="${LARGEUR}" height="${hauteurTotale}" fill="${fond}"/>` +
    blocs.join("") +
    `</svg>`
  );
}
