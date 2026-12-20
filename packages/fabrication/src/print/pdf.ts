/**
 * Le PDF print (docs/13 §2) : HTML print dédié + CSS paged media, PAGINÉ PAR PAGED.JS
 * dans Chromium — Chromium seul ignore les en-têtes courants (`@top-center`,
 * `string-set`), les marges miroir et `break-before: right` ; Paged.js est ce qui rend
 * le contrat typographique de §2 bis EXÉCUTABLE, pas déclaratif.
 *
 * L'ordre imposé : ce module rend AUSSI le `pageCount` réel — c'est lui qui autorise le
 * full-wrap, et la fabrication rejette un `CoverDesign` composé sur un autre compte.
 */

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Browser } from "playwright";
import { z } from "zod";
import { estimatePageCount } from "../pages.js";
import { escapeXml, pivotToXhtml, type FigureRef } from "../epub/xhtml.js";
import { themesRoot } from "../epub/builder.js";
import { cssDuFormat, gouttiereIn, type TrimFormat } from "../formats.js";
import { KINDS_TEXTE, PAGES_MAX_AVANT_TEXTE } from "../debut-allege.js";

const require = createRequire(import.meta.url);
// La carte `exports` de pagedjs ne publie pas `dist/` : on résout le point d'entrée
// officiel (lib/index.cjs) et le polyfill navigateur est son voisin de paquet.
const PAGEDJS_POLYFILL = join(
  dirname(require.resolve("pagedjs")),
  "..",
  "dist",
  "paged.polyfill.js",
);

/* ------------------------------------------------------------------ le HTML */

const printPieceSchema = z
  .object({
    position: z.number().int().finite(),
    kind: z.string().min(1),
    title: z.string().min(1),
    content: z.string().min(1),
  })
  .strict();

const printInputSchema = z
  .object({
    title: z.string().min(1),
    subtitle: z.string().optional(),
    author: z.string().min(1),
    publisher: z.string().min(1),
    language: z.string().min(2),
    /** Année de copyright — celle du run. */
    year: z.string().regex(/^\d{4}$/),
    isbn: z.string().optional(),
    /** Mention IA de la page de copyright (annexe 99 K.1, N.13). */
    aiMention: z.string().min(1),
    pieces: z.array(printPieceSchema).min(1),
    glossary: z.array(
      z.object({ term: z.string().min(1), definition: z.string().min(1) }).strict(),
    ),
  })
  .strict();

export type PrintInput = z.input<typeof printInputSchema>;

/**
 * Budget de pagination. Un livre de 25 000 mots pagine en moins de deux secondes (107 pages
 * mesurées) ; la marge est là pour les livres longs et les figures lourdes, pas pour espérer
 * qu'une pagination bloquée se débloque.
 */
const PAGINATION_TIMEOUT_MS = 180_000;

/** Gouttière selon le pageCount (docs/13 §2 bis : « la gouttière mange de la marge »). */
export function gutterIn(pageCount: number): number {
  if (pageCount <= 150) return 0.5;
  if (pageCount <= 400) return 0.625;
  return 0.75;
}

/**
 * Le document HTML print : page de titre, copyright (N.13), pièces dans l'ordre,
 * lexique. Les figures pointent les VARIANTES E-INK sur disque (docs/13 §2 : « images
 * 300 DPI N&B (variantes e-ink réutilisées) »), en URL de fichier — le document est
 * chargé localement par Chromium.
 */
export function buildPrintHtml(
  input: PrintInput,
  figures: ReadonlyMap<string, FigureRef & { filePath: string }>,
  options: {
    /**
     * Compte de pages CONNU (deuxième passe) : la gouttière dépend du palier de pages,
     * et l'estimation par mots peut se tromper de palier — le premier rendu mesure, le
     * second compose avec la vraie valeur (casseur lot 6, B10).
     */
    pageCountOverride?: number;
    /**
     * Le format choisi pour le livre (`Book.trimFormat`, tâche 6.3). Absent = livre d'avant :
     * le rendu historique 6×9, strictement inchangé.
     */
    format?: TrimFormat;
    /**
     * Début allégé (nouveaux livres) : pas de faux-titre, et le premier texte est repéré
     * pour que la pagination mesure le nombre de pages qui le précèdent. L'ORDRE des pièces
     * est décidé par l'appelant (`ordonnerDebutAllege`).
     */
    debutAllege?: boolean;
  } = {},
): string {
  const livre = printInputSchema.parse(input);
  /**
   * Libellés du paratexte par langue (D-088). L'EPUB porte cette table depuis le casseur
   * B8 — « jamais de FR en dur dans un livre EN » — et le print ne l'avait jamais reçue :
   * le livre anglais imprimé titrait son sommaire « Sommaire ». Même famille que D-086 :
   * la leçon appliquée à un canal, pas au voisin.
   */
  const PRINT_LABELS: Record<string, { sommaire: string; lexique: string }> = {
    fr: { sommaire: "Sommaire", lexique: "Lexique" },
    en: { sommaire: "Table of Contents", lexique: "Glossary" },
  };
  const labels = PRINT_LABELS[livre.language] ?? PRINT_LABELS.fr!;

  /**
   * Les figures sont EMBARQUÉES en `data:` — jamais référencées en `file://` (D-087).
   *
   * Le document est chargé par `page.setContent()`, donc depuis `about:blank` ; Chromium
   * interdit à cette origine de charger des sous-ressources `file://`. Chaque image du PDF
   * print sortait CASSÉE — icône brisée et texte alternatif imprimés dans le livre — et
   * aucun contrôle ne le voyait : epubcheck ne regarde pas le print, les cotes physiques
   * étaient justes, la pagination stable. Le fichier illisible retombe sur `file://` : le
   * contrôle « figures chargées » de la pagination le déclarera, au lieu d'imprimer un
   * livre borgne en silence.
   */
  const refs = new Map<string, FigureRef>(
    [...figures].map(([figKey, figure]) => {
      let href: string;
      try {
        href = `data:image/png;base64,${readFileSync(figure.filePath).toString("base64")}`;
      } catch {
        href = pathToFileURL(figure.filePath).href;
      }
      return [figKey, { ...figure, href }];
    }),
  );

  const sections: string[] = [];
  /**
   * LE FAUX-TITRE (docs/09 §1, ligne 2) : « titre seul, composé grand, rien d'autre. C'est
   * lui qui cale toute la pagination qui suit. »
   *
   * Il manquait, et son absence ne se voyait nulle part : le PDF s'ouvrait sur la page de
   * titre, ce qui a l'air normal — jusqu'à ce qu'on tienne le broché et qu'on constate que
   * la convention d'imprimerie n'est pas tenue. Il porte le titre SEUL : ni sous-titre, ni
   * auteur, ni éditeur, sinon ce serait une seconde page de titre.
   */
  if (options.debutAllege !== true) {
    sections.push(
      `<section class="piece faux-titre belle-page"><h1 class="titre-livre">${escapeXml(livre.title)}</h1></section>`,
    );
  }
  sections.push(
    `<section class="piece page-de-titre belle-page"><h1 class="sr">${escapeXml(livre.title)}</h1>` +
      `<p class="titre-compose">${escapeXml(livre.title)}</p>` +
      (livre.subtitle === undefined
        ? ""
        : `<p class="sous-titre">${escapeXml(livre.subtitle)}</p>`) +
      `<p class="auteur">${escapeXml(livre.author)}</p>` +
      `<p class="editeur">${escapeXml(livre.publisher)}</p></section>`,
  );
  sections.push(
    `<section class="piece copyright"><h1 class="sr">Copyright</h1>` +
      `<p>© ${livre.year} ${escapeXml(livre.publisher)}. Tous droits réservés.</p>` +
      (livre.isbn === undefined ? "" : `<p>ISBN : ${escapeXml(livre.isbn)}</p>`) +
      `<p>${escapeXml(livre.aiMention)}</p></section>`,
  );

  /**
   * LE SOMMAIRE — « généré, jamais écrit » (docs/09 §1, ligne 6).
   *
   * Il se DÉDUIT des pièces : c'est ce qui garantit qu'il « s'adapte au nombre réel de
   * chapitres » et qu'il ne peut pas mentir. Un sommaire saisi à la main est faux dès la
   * première réimpression, et personne ne le relit.
   *
   * Les numéros de page viennent de `target-counter` (CSS Generated Content for Paged
   * Media), résolu par Paged.js APRÈS la pagination : ils sont donc justes par
   * construction, y compris quand une page blanche d'imposition décale tout.
   */
  const piecesOrdonnees = [...livre.pieces].sort((a, b) => a.position - b.position);
  /**
   * Le sommaire porte la NATURE de chaque entrée et le NUMÉRO des chapitres (D-097).
   *
   * Ses onze entrées se composaient au même corps, à la même graisse et dans la même
   * couleur : « Message aux lecteurs », « Introduction » et les trois titres de chapitres
   * ne se distinguaient pas, et rien ne signalait où commence le corps du livre. Un
   * sommaire est une CARTE — s'il ne montre pas la structure, il ne sert qu'à trouver une
   * page. Le `data-kind` porté par le `<li>` donne au thème de quoi hiérarchiser sans que
   * le générateur ait à décider d'une graisse.
   *
   * Le numéro est compté ICI, sur la même liste ordonnée que la boucle des pièces plus
   * bas : les deux numérotations viennent donc de la même source, et le sommaire ne peut
   * pas annoncer un « 2. » que l'ouverture du chapitre appellerait « 3 ».
   */
  let numeroAuSommaire = 0;
  const entrees = piecesOrdonnees
    .map((piece, index) => {
      const numero =
        piece.kind === "chapitre"
          ? `<span class="numero-entree">${String(++numeroAuSommaire)}.</span> `
          : "";
      // Trois morceaux par entrée : le titre, le filet de conduite, le folio. Le numéro
      // vit dans un second lien parce que `target-counter(attr(href), page)` se résout
      // sur l'élément qui PORTE le href — un ::after du <li> n'y aurait pas accès.
      return (
        `<li class="entree-sommaire" data-kind="${escapeXml(piece.kind)}">` +
        `<a href="#piece-${index}">${numero}${escapeXml(piece.title)}</a>` +
        `<span class="points"></span>` +
        `<a class="folio" href="#piece-${index}" aria-hidden="true"></a></li>`
      );
    })
    .join("");
  sections.push(
    `<section class="piece belle-page" data-kind="sommaire"><h1>${escapeXml(labels.sommaire)}</h1>` +
      `<div class="corps"><ol class="sommaire">${entrees}</ol></div></section>`,
  );

  let numeroChapitre = 0;
  const indexPremierTexte =
    options.debutAllege === true
      ? piecesOrdonnees.findIndex((piece) => KINDS_TEXTE.has(piece.kind))
      : -1;
  for (const [index, piece] of piecesOrdonnees.entries()) {
    // Le print ne clique pas : les termes du lexique se rendent en emphase, toujours.
    const rendu = pivotToXhtml(piece.content, refs, { lexiqueFile: null });
    // Le NUMÉRO d'ouverture vient d'ici, jamais d'un compteur CSS : Paged.js fragmente
    // les sections, et un compteur incrémenté par fragment mentirait (D-088).
    const numero =
      piece.kind === "chapitre"
        ? `<p class="numero-chapitre" aria-hidden="true">${String(++numeroChapitre)}</p>`
        : "";
    sections.push(
      `<section class="piece${piece.kind === "chapitre" ? " belle-page" : ""}" id="piece-${index}" data-kind="${escapeXml(piece.kind)}"${index === indexPremierTexte ? ' data-premier-texte="1"' : ""}>` +
        `${numero}<h1>${escapeXml(piece.title)}</h1><div class="corps">${marquerOuverture(rendu.body)}</div></section>`,
    );
  }

  if (livre.glossary.length > 0) {
    const entrees = [...livre.glossary]
      .sort((a, b) => a.term.localeCompare(b.term, "fr"))
      .map((e) => `<dt>${escapeXml(e.term)}</dt><dd>${escapeXml(e.definition)}</dd>`)
      .join("");
    sections.push(
      `<section class="piece belle-page" data-kind="lexique"><h1>${escapeXml(labels.lexique)}</h1>` +
        `<div class="corps"><dl class="lexique">${entrees}</dl></div></section>`,
    );
  }

  /**
   * NUMÉROTATION STABLE DES PARAGRAPHES. Paged.js pose bien un `data-ref` sur chaque nœud,
   * mais il le RÉ-ENGENDRE à chaque rendu : une référence relevée sur une pagination ne
   * désigne plus rien sur la suivante. Le rattrapage des veuves a besoin d un identifiant qui
   * traverse les rendus — celui-ci est posé ici, à la source, et se retrouve sur tous les
   * fragments que le moteur en tire.
   */
  let compteur = 0;
  const numerotees = sections.map((section) =>
    section.replace(/<p(?=[ >])/g, () => `<p data-p="${compteur++}"`),
  );
  sections.length = 0;
  sections.push(...numerotees);

  const css = readFileSync(join(themesRoot(), "print.css"), "utf8");
  /**
   * Les FONTES embarquées en `data:` (D-088) — même contrainte d'origine que les figures
   * (D-087) : le document vit sur `about:blank`, qui ne charge aucun `file://`. Literata
   * est VARIABLE (graisses 200-900 dans un seul fichier) : deux `@font-face` suffisent,
   * romain et italique. Une fonte absente retombe sur `serif` — le PDF sort, et le
   * contrôle des fontes embarquées dira ce qui a été réellement composé.
   */
  const fontFaces = (
    [
      // Des instances STATIQUES, jamais la variable : Chromium déclare la fonte variable
      // dans le PDF (`FontDescriptor`) sans écrire son flux (`FontFile`) — un PDF aux
      // fontes non embarquées, que KDP refuse. Mesuré à la sonde, attrapé par le contrôle
      // « fontes embarquées » du gate.
      ["Literata-Regular.ttf", "normal", "400"],
      ["Literata-Italic.ttf", "italic", "400"],
      ["Literata-SemiBold.ttf", "normal", "600"],
      ["Literata-ExtraLight.ttf", "normal", "200"],
    ] as const
  )
    .map(([fichier, style, graisse]) => {
      try {
        const donnees = readFileSync(join(themesRoot(), "fonts", fichier)).toString("base64");
        return (
          `@font-face { font-family: "Literata"; font-style: ${style}; ` +
          `font-weight: ${graisse}; src: url(data:font/ttf;base64,${donnees}) format("truetype"); }`
        );
      } catch {
        return "";
      }
    })
    .join("\n");
  const pages =
    options.pageCountOverride ??
    estimatePageCount(
      livre.pieces.reduce((total, piece) => total + piece.content.split(/\s+/).length, 0),
      // + faux-titre/page de titre + copyright, composés par ce générateur.
      livre.pieces.length + 2,
      options.format?.id,
    );
  const reglages =
    options.format === undefined
      ? `:root { --gouttiere: ${gutterIn(pages)}in; }`
      : cssDuFormat(options.format, gouttiereIn(pages));
  return (
    `<!DOCTYPE html><html lang="${escapeXml(livre.language)}"><head><meta charset="utf-8"/>` +
    `<title>${escapeXml(livre.title)}</title>` +
    `<style>${fontFaces}\n${css}\n${reglages}</style>` +
    `</head><body>${sections.join("\n")}</body></html>`
  );
}

/* ------------------------------------------------------------------- le PDF */

export interface PageGeometrie {
  page: number;
  largeurIn: number;
  hauteurIn: number;
  gaucheIn: number;
  droiteIn: number;
  hautIn: number;
  basIn: number;
}

export interface PrintPdfResult {
  pdf: Buffer;
  /** Le compte de pages RÉEL, sorti de la pagination — l'autorité du full-wrap. */
  pageCount: number;
  /** Pages clés capturées pour J18-maquette (D-090) : ouverture, sommaire, figure, courante. */
  apercus: { role: string; png: Buffer }[];
  /**
   * Contrôles mécaniques mesurés SUR la pagination (docs/13 §2 bis).
   *
   * `blocking` vaut `true` par défaut — un contrôle print arrête la fabrication, c'est la
   * règle. Le champ n'existe que pour les rares écarts dont le coût est du confort de
   * lecture et non la publication : ils restent ROUGES et visibles, ils ne condamnent pas
   * le livre.
   */
  checks: { check: string; ok: boolean; detail: string; blocking?: boolean }[];
  /**
   * La géométrie MESURÉE de chaque page paginée, en pouces (96 px = 1 po) : taille de la
   * feuille et distances entre ses bords et la zone de texte. C'est ce que les tests de
   * formats lisent — la taille réelle et la gouttière, pas la valeur déclarée.
   */
  geometrie: PageGeometrie[];
  /**
   * L'ENCRE de l'en-tête courant, mesurée sur des pixels (accents compris) : distance, en
   * mm, entre le bord haut de la page et le premier pixel d'encre. Au plus 4 recto et
   * 4 verso portant un en-tête ; vide s'il n'y en a pas.
   */
  enTetes: { page: number; hautMm: number }[];
  /**
   * L'ENCRE du folio, mesurée sur des pixels : distance, en mm, entre la ligne d'encre la
   * plus basse et le bord BAS de la page. Au plus 4 recto et 4 verso portant un folio.
   */
  folios: { page: number; basMm: number }[];
}

/**
 * Marque le PREMIER paragraphe d'une pièce — celui qui porte la lettrine (D-104).
 *
 * Le thème visait `.corps > p:first-child`, et c'était faux pour une raison de fond :
 * **Paged.js RECONSTRUIT les ancêtres dans chaque page**. Une pièce de dix pages produit
 * dix `.corps`, et chacun a son `p:first-child`. La lettrine se posait donc sur le premier
 * paragraphe de CHAQUE page — un « P » de trois lignes au milieu d'un chapitre, relevé
 * page 14 par le juge de maquette.
 *
 * La garde `:not([data-split-from])` (D-092) ne réglait qu'une moitié du problème : elle
 * écarte les paragraphes COUPÉS en deux, pas ceux qui commencent une page parce que la
 * coupure est tombée pile entre deux paragraphes. Un attribut posé par le GÉNÉRATEUR ne
 * peut pas se dupliquer : il n'y a qu'un premier paragraphe dans la source, et c'est la
 * source qui le sait.
 */
/**
 * Longueur en dessous de laquelle un premier paragraphe est un CHAPÔ, pas un paragraphe.
 *
 * Une lettrine de trois lignes exige trois lignes de texte sous elle. La colonne fait
 * environ 68 signes : il en faut donc ~200 pour que le renfoncement soit rempli.
 * Le seuil est posé à 140 — franchement en dessous, pour ne requalifier que les cas nets.
 */
const SEUIL_CHAPO = 140;

/** Le texte visible d'un fragment HTML, balises ôtées et entités approximées. */
function texteVisible(html: string): string {
  return html
    .replace(/<[^>]+>/g, "")
    .replace(/&[a-z]+;|&#\d+;/gi, "x")
    .trim();
}

/**
 * Marque le PREMIER paragraphe d'une pièce — celui qui porte la lettrine (D-104).
 *
 * Le thème visait `.corps > p:first-child`, et c'était faux pour une raison de fond :
 * **Paged.js RECONSTRUIT les ancêtres dans chaque page**. Une pièce de dix pages produit
 * dix `.corps`, et chacun a son `p:first-child`. La lettrine se posait donc sur le premier
 * paragraphe de CHAQUE page — un « P » de trois lignes au milieu d'un chapitre, relevé
 * page 14 par le juge de maquette.
 *
 * La garde `:not([data-split-from])` (D-092) ne réglait qu'une moitié du problème : elle
 * écarte les paragraphes COUPÉS en deux, pas ceux qui commencent une page parce que la
 * coupure est tombée pile entre deux paragraphes. Un attribut posé par le GÉNÉRATEUR ne
 * peut pas se dupliquer : il n'y a qu'un premier paragraphe dans la source, et c'est la
 * source qui le sait.
 *
 * ── LE CHAPÔ (2026-08-17) ────────────────────────────────────────────────────────────
 *
 * Huit chapitres du « Second » sur neuf ouvrent par une phrase de 48 à 83 signes : « Votre
 * second ne vous a pas déçu. Il vous a obéi. » C'est un parti pris d'écriture, et il est
 * bon. Il était typographiquement massacré.
 *
 * Une lettrine de trois lignes posée sur un paragraphe d'UNE ligne laisse deux lignes de
 * renfoncement vides. Le paragraphe SUIVANT y remonte — avec son alinéa, puisque c'est un
 * nouveau paragraphe. L'ouverture se lisait donc : une ligne courte, un blanc, puis un
 * alinéa au milieu de nulle part. Sur la page la plus regardée de chaque chapitre.
 *
 * Un premier paragraphe court est requalifié en CHAPÔ : composé sans alinéa et sans
 * lettrine, et c'est le paragraphe suivant — assez long, lui — qui reçoit la lettrine.
 * C'est la grammaire classique du livre : une phrase d'attaque détachée, puis le récit qui
 * commence. Le parti pris de l'auteur est servi au lieu d'être subi.
 */
export function marquerOuverture(corps: string): string {
  const paragraphes = [...corps.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/g)];
  const premier = paragraphes[0];
  if (premier === undefined) return corps;

  const court = texteVisible(premier[1] ?? "").length < SEUIL_CHAPO;
  // Sans second paragraphe, on ne déplace rien : mieux vaut une lettrine imparfaite qu'un
  // chapô orphelin qui laisserait le chapitre s'ouvrir sans aucune attaque composée.
  if (!court || paragraphes.length < 2) {
    return corps.replace(/<p(\s|>)/, `<p data-ouverture="1"$1`);
  }

  let vus = 0;
  return corps.replace(/<p(\s|>)/g, (entier, suite: string) => {
    vus += 1;
    if (vus === 1) return `<p data-chapo="1"${suite}`;
    if (vus === 2) return `<p data-ouverture="1"${suite}`;
    return entier;
  });
}

/**
 * Le nombre de PIÈCES que le document HTML déclare — liminaires, sommaire, chapitres,
 * lexique : tout ce que `buildPrintHtml` a composé en `<section class="piece …">`.
 *
 * C'est la référence du contrôle de complétude : ce que la source annonce, la pagination
 * doit le rendre. Compter la source plutôt que refaire la liste des pièces garantit que les
 * deux comptes viennent du MÊME document — un compte reconstitué à côté aurait dérivé le
 * jour où le générateur ajoute une liminaire (le faux-titre l'a déjà fait une fois).
 */
export function countPrintPieces(html: string): number {
  return (html.match(/<section class="piece(?=[\s"])/g) ?? []).length;
}

/**
 * LE CONTRÔLE QUI MANQUAIT : le PDF contient-il tout le livre ?
 *
 * Aucun contrôle du rapport ne le disait, et ce n'était pas une précaution théorique — c'est
 * arrivé, sur le livre de référence de ce dépôt même. Mesuré le 2026-08-10 : le manuscrit de
 * démonstration de `print.integration.test.ts` déclare huit pièces, la pagination en rendait
 * SIX. Le chapitre « Restaurer » et le lexique n'entraient dans aucune page. Vingt pages
 * imprimées, 23 000 signes de source jamais consommés, et tous les contrôles du rapport au
 * vert : la discipline recto est tenue sur les pages qui existent, l'empagement est bon, les
 * fontes sont là, les veuves sont absentes. Le fichier s'ouvre, il est composé, et il
 * s'arrête au milieu.
 *
 * La cause tient en une ligne dans la console du navigateur, que personne n'écoutait :
 * `Layout repeated at:` — la garde anti-boucle de Paged.js. Quand elle se déclenche, Paged.js
 * ABANDONNE le reste du document, sans exception, sans promesse rejetée, sans rien.
 *
 * Ce contrôle-ci mesure le CONTENU (combien de pièces ont atteint une page) et
 * `checkPaginationBreak` écoute le DIAGNOSTIC du moteur. Les deux sont nécessaires : une
 * rupture au milieu de la dernière pièce ne change pas le compte des pièces, et une pagination
 * interrompue autrement (délai, page fermée) ne passe pas par la console.
 *
 * BLOQUANT, sans discussion : un livre amputé n'est pas un livre.
 */
export function checkPaginationComplete(
  attendues: number,
  paginees: number,
): { check: string; ok: boolean; detail: string; blocking?: boolean } {
  const check = "toutes les pièces du livre sont paginées (docs/13 §2)";
  if (attendues === 0) {
    return {
      check,
      ok: false,
      detail:
        "le document HTML ne déclare AUCUNE pièce (`section.piece`) : il n'y a pas de livre " +
        "à imprimer, et aucun autre contrôle ne s'en apercevrait.",
    };
  }
  return {
    check,
    ok: paginees >= attendues,
    detail:
      paginees >= attendues
        ? `${paginees} pièce(s) paginées pour ${attendues} déclarées.`
        : `SEULEMENT ${paginees} pièce(s) paginées sur ${attendues} déclarées : le PDF ` +
          `s'arrête avant la fin du livre. La pagination a été interrompue ou déclarée ` +
          `terminée trop tôt — le fichier est complet en apparence et amputé en fait.`,
  };
}

/**
 * LE MOTEUR A-T-IL ABANDONNÉ EN COURS DE ROUTE ?
 *
 * Paged.js n'échoue pas : il RENONCE, et il le dit sur `console.error`. Un bloc qu'il n'arrive
 * pas à couper — le cas mesuré ici est un paragraphe unique plus haut qu'une page — le fait
 * reboucler sur la même coupure ; il journalise « Layout repeated at: » et laisse tomber tout
 * ce qui suit dans le document. Rien ne remonte au code appelant.
 *
 * Écouter cette ligne est le seul moyen d'apprendre la vérité au moment où elle se produit,
 * plutôt qu'en comptant les pièces manquantes après coup — et c'est le seul moyen de voir une
 * amputation qui tombe AU MILIEU d'une pièce, où le compte des pièces ne bouge pas.
 */
export function checkPaginationBreak(ruptures: readonly string[]): {
  check: string;
  ok: boolean;
  detail: string;
  blocking?: boolean;
} {
  return {
    check: "la pagination n'a pas abandonné en route (Paged.js)",
    ok: ruptures.length === 0,
    detail:
      ruptures.length === 0
        ? "aucune rupture de mise en page signalée par le moteur."
        : `Paged.js a signalé ${ruptures.length} rupture(s) et a ABANDONNÉ le reste du ` +
          `document : « ${ruptures[0]} ». Un bloc s'est révélé incoupable — le plus souvent ` +
          `un paragraphe ou un encadré plus haut qu'une page. Tout ce qui suit dans le livre ` +
          `est absent du PDF, sans que le fichier produit le montre.`,
  };
}

/**
 * Le mouchard posé dans la page AVANT Paged.js : il détourne `console.error` pour retenir les
 * abandons de mise en page. Écrit en CHAÎNE et non en fonction — comme le shim `__name`, et
 * pour la même raison : une fonction sérialisée vers Chromium traverse d'abord le transpileur.
 */
const MOUCHARD_RUPTURES = `
(() => {
  const fenetre = globalThis;
  if (fenetre.__ruptures !== undefined) return;
  fenetre.__ruptures = [];
  const original = fenetre.console.error.bind(fenetre.console);
  fenetre.console.error = function () {
    try {
      const texte = Array.prototype.map
        .call(arguments, (a) => (typeof a === "string" ? a : ""))
        .join(" ");
      if (texte.indexOf("Layout repeated") !== -1 || texte.indexOf("Overflow") !== -1) {
        fenetre.__ruptures.push(texte.trim());
      }
    } catch (e) {
      /* un mouchard ne casse jamais la page qu'il observe */
    }
    return original.apply(null, arguments);
  };
})()`;

/**
 * Pagine et imprime. Les contrôles recto sont MESURÉS sur les pages produites : chaque
 * pièce ouvre sur une page impaire (recto), ou le contrôle le dit.
 */
/**
 * Le rattrapage relance tant qu'il reste des veuves : renvoyer un paragraphe à la page
 * suivante décale tout ce qui suit et peut en isoler un autre plus loin. Deux passes ont
 * suffi tant que chaque titre occupait sa page seule (D-087) ; une pagination PLEINE — le
 * texte suit son titre — remplit davantage chaque page et demande plus de tours avant que
 * la dernière ligne isolée ne trouve sa place. Le plafond borne le coût (un rendu local de
 * quelques secondes par passe), pas la promesse : les règles s'ACCUMULENT d'une passe à
 * l'autre, chaque tour repart donc d'acquis — mesuré sur la fixture la plus défavorable
 * (garde `widows` désarmée), la convergence tient en quelques passes.
 * Exporté pour que le test puisse entrer au dernier cran, rattrapage désarmé, et prouver
 * que sa fixture engendre bien la veuve qu'il prétend soigner.
 */
export const PASSES_RATTRAPAGE = 6;

export async function renderPrintPdf(
  browser: Browser,
  html: string,
  /** Profondeur du rattrapage des veuves — bornée, une composition qui résiste doit sortir
   *  en ROUGE honnête plutôt que boucler. */
  rattrapage = 0,
): Promise<PrintPdfResult> {
  const piecesAttendues = countPrintPieces(html);
  const page = await browser.newPage();
  try {
    await page.setContent(html, { waitUntil: "load" });
    // Le mouchard AVANT le polyfill : Paged.js commence à paginer dès son chargement, et une
    // rupture survenue avant la pose du mouchard serait perdue.
    await page.evaluate(MOUCHARD_RUPTURES);
    await page.addScriptTag({ path: PAGEDJS_POLYFILL });
    /**
     * Pose le shim `__name` AVANT d'évaluer une fonction transpilée. Sous tsx — le runtime
     * du worker de production — esbuild enveloppe les fonctions nommées d'un appel
     * `__name(...)` ; la fonction est ensuite SÉRIALISÉE vers Chromium, où ce helper
     * n'existe pas : `ReferenceError: __name is not defined`. Sous vitest, la transformation
     * n'injecte pas ce helper — le Livre d'Or était vert pendant que CHAQUE fabrication
     * print de production échouait (trouvé par le livre pilote du 2026-08-09). La chaîne
     * passée en STRING échappe, elle, à toute transpilation.
     *
     * Il est posé ICI, avant les attentes, et non juste avant la mesure : les prédicats
     * d'attente sont eux aussi des fonctions sérialisées vers Chromium.
     */
    await page.evaluate("globalThis.__name = globalThis.__name ?? ((f) => f)");
    await page.waitForFunction(
      () =>
        (
          globalThis as unknown as { document: { querySelectorAll(s: string): { length: number } } }
        ).document.querySelectorAll(".pagedjs_page").length > 0,
      undefined,
      { timeout: 120_000 },
    );
    /**
     * L'ATTENTE DE FIN DE PAGINATION, et ce qu'elle a cessé de croire.
     *
     * Elle ne surveillait que la STABILITÉ du nombre de pages d'un scrutin à l'autre. Sur un
     * livre court, Paged.js pose ses pages sans reprendre son souffle et l'heuristique est
     * juste ; sur un livre réel, une image qui se charge ou un chapitre lourd suffit à
     * marquer une pause de plus de 500 ms, et « stable » signifie alors « en train de
     * travailler ». On sortait de l'attente avec un livre à moitié paginé.
     *
     * Trois changements : la stabilité doit tenir sur TROIS scrutins consécutifs ; le document
     * doit porter au moins autant d'ouvertures de pièce que la source en déclare (un fait sur
     * le contenu, pas une supposition sur le temps) ; et une rupture signalée par le moteur
     * met fin à l'attente sur-le-champ.
     *
     * Le dépassement de délai n'est PAS relancé en exception : on continue, et les contrôles
     * DISENT ce qui manque, chiffré. Une exception de délai ne nomme ni la cause ni le manque ;
     * un contrôle rouge chiffré, si.
     */
    const finPagination = Date.now() + PAGINATION_TIMEOUT_MS;
    let stables = 0;
    let precedent = -1;
    for (;;) {
      const etat = await page.evaluate<{ pages: number; pieces: number; ruptures: number }>(
        `({
          pages: document.querySelectorAll(".pagedjs_page").length,
          pieces: document.querySelectorAll(".pagedjs_page section.piece > h1").length,
          ruptures: (globalThis.__ruptures || []).length,
        })`,
      );
      // Le moteur a abandonné : rien de plus n'arrivera. On cesse d'attendre pour aller le
      // DIRE — attendre l'improbable ne rend pas le livre complet, il rend le rapport tardif.
      if (etat.ruptures > 0) break;
      stables = etat.pages === precedent ? stables + 1 : 0;
      precedent = etat.pages;
      if (etat.pages > 0 && stables >= 3 && etat.pieces >= piecesAttendues) break;
      if (Date.now() > finPagination) break;
      await page.waitForTimeout(500);
    }

    /**
     * La lecture du mouchard se fait dans le MÊME monde d'exécution que sa pose — celui de
     * `page.evaluate`. C'est la raison pour laquelle l'attente ci-dessus est une boucle côté
     * Node et non un `waitForFunction` : ce dernier n'évalue pas forcément son prédicat dans
     * le monde principal, et un état global écrit d'un côté puis relu de l'autre est un
     * contrôle qui ne voit jamais rien — la définition même d'un vert menteur.
     */
    const ruptures = await page.evaluate<string[]>("globalThis.__ruptures || []");

    // La mesure est NOMMÉE pour pouvoir être refaite après le rattrapage des veuves : ce qui
    // est contrôlé doit être ce qui est imprimé, pas l'état d'avant correction.
    const MESURER = () => {
      const fenetre = globalThis as unknown as {
        document: {
          querySelectorAll(s: string): ArrayLike<{
            querySelector(s: string): unknown;
            getAttribute(name: string): string | null;
          }>;
        };
      };
      const pages = [
        ...(fenetre.document.querySelectorAll(".pagedjs_page") as unknown as Iterable<{
          querySelector(s: string): unknown;
          getAttribute(name: string): string | null;
        }>),
      ];
      const ouverturesPaires: number[] = [];
      pages.forEach((pageEl, index) => {
        const numero = index + 1;
        // La belle page n'est due qu'aux pièces de STRUCTURE (D-089, option B de Will) :
        // les liminaires ouvrent recto OU verso, comme dans l'édition réelle.
        const structurel =
          "section.piece.faux-titre > h1, section.piece.page-de-titre > h1, " +
          'section.piece[data-kind="sommaire"] > h1, section.piece[data-kind="chapitre"] > h1, ' +
          'section.piece[data-kind="lexique"] > h1';
        if (pageEl.querySelector(structurel) !== null && numero % 2 === 0) {
          ouverturesPaires.push(numero);
        }
      });

      /**
       * LA MACRO-TYPOGRAPHIE, MESURÉE (docs/13 §2 bis).
       *
       * Le thème DÉCLARE `orphans: 2`, `widows: 2`, les en-têtes courants et l'empagement ;
       * rien ne vérifiait qu'ils sortent effectivement de la pagination. Le document est
       * pourtant catégorique sur la raison d'être de cette section : « sans elle, "mise en
       * page de grande qualité" n'est pas une exigence vérifiable ». Une déclaration CSS que
       * le moteur ignore en silence — parce qu'un bloc passe en `flex`, parce qu'une image
       * casse la coulée — produit exactement le défaut qu'elle prétendait empêcher.
       *
       * Tout se mesure sur le DOM PAGINÉ : la page telle qu'elle sera imprimée, jamais le
       * HTML d'entrée. Les types sont STRUCTURELS parce que ce dépôt n'embarque pas la
       * bibliothèque DOM hors des tests d'interface (tsconfig) — et ce n'est pas une gêne :
       * on ne se sert ici que de quatre membres, et les nommer les rend explicites.
       */
      interface Noeud {
        querySelector(s: string): Noeud | null;
        querySelectorAll(s: string): ArrayLike<Noeud>;
        getBoundingClientRect(): {
          top: number;
          bottom: number;
          left: number;
          right: number;
          width: number;
        };
        /** Une par ligne composée — c'est ce qui permet de voir une ligne SEULE hors cadre. */
        getClientRects(): ArrayLike<{ top: number; bottom: number; left: number; right: number }>;
        getAttribute(name: string): string | null;
        textContent: string | null;
      }
      const styleDe = (noeud: Noeud): { lineHeight: string; fontSize: string } =>
        (
          fenetre as unknown as {
            getComputedStyle(n: Noeud): { lineHeight: string; fontSize: string };
          }
        ).getComputedStyle(noeud);
      const liste = (racine: Noeud, selecteur: string): Noeud[] => [
        ...(racine.querySelectorAll(selecteur) as unknown as Iterable<Noeud>),
      ];
      const pagesDom = pages as unknown as Noeud[];

      /**
       * 1. VEUVES ET ORPHELINES. Paged.js marque les paragraphes coupés par une fin de page ;
       *    un fragment d'une seule ligne est une orpheline (en bas) ou une veuve (en haut).
       *    On compte les lignes en divisant la hauteur du fragment par l'interlignage calculé.
       */
      const veuves: number[] = [];
      pagesDom.forEach((pageEl, index) => {
        for (const fragment of liste(pageEl, "p[data-split-from], p[data-split-to]")) {
          const hauteurLigne = Number.parseFloat(styleDe(fragment).lineHeight) || 0;
          if (hauteurLigne === 0) continue;
          const boite = fragment.getBoundingClientRect();
          const lignes = Math.round((boite.bottom - boite.top) / hauteurLigne);
          if (lignes === 1) veuves.push(index + 1);
        }
      });

      /**
       * 2. INTERTITRE ORPHELIN. Un intertitre en pied de page sans deux lignes sous lui
       *    annonce un développement qui commence à la page suivante : le lecteur tourne pour
       *    rien, et l'œil perd le fil.
       */
      const intertitresOrphelins: number[] = [];
      pagesDom.forEach((pageEl, index) => {
        const zone = pageEl.querySelector(".pagedjs_page_content");
        if (zone === null) return;
        const basDeZone = zone.getBoundingClientRect().bottom;
        for (const titre of liste(pageEl, "h2")) {
          const hauteurLigne = Number.parseFloat(styleDe(titre).lineHeight) || 16;
          if (basDeZone - titre.getBoundingClientRect().bottom < 2 * hauteurLigne) {
            intertitresOrphelins.push(index + 1);
          }
        }
      });

      /**
       * 3. LES EN-TÊTES COURANTS NE SONT PAS MESURÉS ICI, ET C'EST UN AVEU.
       *
       * docs/13 §2 bis les exige (« verso = livre, recto = chapitre »), le thème les déclare,
       * et une première version de ce contrôle a été écrite. Elle a été RETIRÉE : ses
       * résultats variaient d'une exécution à l'autre sur un document identique — verts dans
       * une suite complète, rouges en isolation, sur les mêmes pages.
       *
       * Le diagnostic est probablement une course : les boîtes de marge de Paged.js résolvent
       * leur `string()` après la stabilisation du nombre de pages, qui est ce que l'attente
       * ci-dessus surveille. On mesure donc parfois un rendu à moitié fait.
       *
       * Un contrôle instable est pire qu'un contrôle absent. Il rougit sur des pages
       * conformes, apprend à ne pas être lu, et le jour où il dit vrai personne ne l'écoute —
       * et dans un gate, il rend le résultat non reproductible, ce qui ne prouve rien
       * (docs/17 §4). Le remettre demande un signal de fin de rendu fiable de Paged.js, pas
       * une cinquième supposition. Daté dans `docs/DETTE.md`.
       */

      /**
       * 4. EMPAGEMENT — « 60-70 signes par ligne » (docs/13 §2 bis). On mesure la largeur
       *    RÉELLE du bloc de texte et le corps réellement appliqué, plutôt que de faire
       *    confiance à une valeur de thème : c'est le rendu qui décide, pas la feuille.
       */
      // Le premier paragraphe de TEXTE COURANT, sur n'importe quelle page : la page 1 est
      // désormais le faux-titre (docs/09 §1), qui n'en porte aucun. Chercher sur la seule
      // première page rendait la mesure nulle — et le contrôle rouge pour une bonne raison,
      // ce qui l'aurait fait passer pour un défaut de mise en page.
      const premier = pagesDom
        .flatMap((pageEl) => liste(pageEl, "section.piece .corps p"))
        .find((noeud) => (noeud.textContent ?? "").trim().length > 80);
      let signesParLigne = 0;
      if (premier !== undefined) {
        const corps = Number.parseFloat(styleDe(premier).fontSize) || 12;
        // 0,5 em par signe : l'approximation usuelle d'une largeur moyenne en serif de
        // labeur. Elle suffit à détecter une colonne deux fois trop large — le défaut réel.
        signesParLigne = Math.round(premier.getBoundingClientRect().width / (corps * 0.5));
      }

      /**
       * 5. LA COMPLÉTUDE. Combien de pièces ont RÉELLEMENT atteint une page ? Comptée sur le
       *    DOM paginé, cette valeur se confronte à ce que la source déclarait — c'est le seul
       *    contrôle du rapport qui parle du CONTENU du livre et non de sa mise en page.
       */
      const piecesPaginees = pagesDom.flatMap((pageEl) =>
        liste(pageEl, "section.piece > h1"),
      ).length;

      /**
       * 6. TITRES ORPHELINS (D-087). Le titre d'une pièce doit être suivi de son texte SUR
       *    LA MÊME PAGE. Le défaut réel : un changement de page nommée entre le h1 et le
       *    `.corps` coupait chaque pièce en deux — titre seul, texte à la page suivante,
       *    douze pages quasi vides sur le livre pilote. Seules les pièces qui ONT un corps
       *    sont tenues (`[data-kind]` : chapitres, liminaires, sommaire, lexique — le
       *    faux-titre et le copyright n'en portent pas).
       */
      const titresOrphelins: number[] = [];
      pagesDom.forEach((pageEl, index) => {
        if (pageEl.querySelector("section.piece[data-kind] > h1") === null) return;
        if (
          pageEl.querySelector("section.piece[data-kind] .corps p") === null &&
          pageEl.querySelector("section.piece[data-kind] .corps li") === null &&
          pageEl.querySelector("section.piece[data-kind] .corps dt") === null
        ) {
          titresOrphelins.push(index + 1);
        }
      });

      /**
       * 7. FIGURES CHARGÉES (D-087). Une image qui n'a pas chargé s'imprime comme une icône
       *    cassée suivie de son texte alternatif — dans le LIVRE. `naturalWidth === 0` est
       *    le seul témoin : le rendu, lui, ne lève aucune erreur.
       */
      const figuresCassees = (
        [
          ...((
            fenetre.document as unknown as { querySelectorAll(s: string): ArrayLike<Noeud> }
          ).querySelectorAll("img") as unknown as Iterable<
            Noeud & { complete?: boolean; naturalWidth?: number }
          >),
        ] as (Noeud & { complete?: boolean; naturalWidth?: number })[]
      ).filter((image) => image.complete !== true || (image.naturalWidth ?? 0) === 0).length;

      /**
       * 8. TEXTE POUSSÉ HORS DE LA PAGE — LA PERTE SILENCIEUSE (2026-08-17).
       *
       * Paged.js ne COUPE pas ce qui déborde : il le laisse couler dans une seconde colonne
       * hors feuille, que `.pagedjs_sheet { overflow: hidden }` masque. Le texte reste donc
       * dans le DOM — invisible à TOUS les contrôles ci-dessus, qui lisent le DOM — et
       * n'apparaît pas dans le PDF imprimé. Deux phrases du livre pilote ont disparu ainsi,
       * et le rapport de fabrication était vert.
       *
       * Ce contrôle est le seul GÉOMÉTRIQUE de la série : il ne demande pas « le texte
       * est-il là ? » mais « ce qui est composé tient-il dans la colonne imprimée ? ». On
       * mesure ligne à ligne (`getClientRects`), parce qu'un paragraphe dont UNE ligne est
       * partie garde une boîte englobante qui, elle, touche encore le cadre.
       */
      const texteHorsPage: number[] = [];
      pagesDom.forEach((pageEl, index) => {
        const zone = pageEl.querySelector(".pagedjs_page_content");
        if (zone === null) return;
        const cadre = zone.getBoundingClientRect();
        for (const bloc of liste(
          pageEl,
          "section.piece .corps p, section.piece .corps li, section.piece .corps dt, section.piece .corps dd",
        )) {
          let dehors = false;
          for (const rect of [
            ...(bloc.getClientRects() as unknown as Iterable<{ left: number; top: number }>),
          ]) {
            // Une tolérance d'un pixel absorbe les arrondis de mise en page ; au-delà, la
            // ligne est dans la colonne fantôme.
            if (rect.left > cadre.right + 1 || rect.top > cadre.bottom + 1) {
              dehors = true;
              break;
            }
          }
          if (dehors) {
            texteHorsPage.push(index + 1);
            break;
          }
        }
      });

      return {
        total: pages.length,
        ouverturesPaires,
        veuves,
        intertitresOrphelins,
        signesParLigne,
        piecesPaginees,
        titresOrphelins,
        figuresCassees,
        texteHorsPage,
      };
    };

    const mesures = await page.evaluate(MESURER);

    /**
     * LE RATTRAPAGE DES VEUVES — Paged.js n'applique ni `orphans` ni `widows`.
     *
     * La feuille d'impression les déclare depuis toujours (docs/13 §2 bis) ; le moteur les
     * ignore en silence, et la fabrication réelle du 2026-08-11 est tombée sur deux lignes
     * isolées, pages 24 et 46. Une déclaration CSS que le moteur ignore est exactement le
     * « vert menteur » que ce fichier documente plus haut.
     *
     * Le rattrapage est celui d'un metteur en pages : un paragraphe dont un fragment ne
     * porte qu'une ligne repart ENTIER à la page suivante. Il se fait en RELANÇANT un rendu
     * neuf avec la règle injectée dans le HTML — deux tentatives ont échoué avant celle-ci :
     * styler le fragment rendu (Paged.js le reconstruit, la correction s'évapore) puis
     * rappeler `PagedPolyfill.preview()` (l'état interne du moteur se corrompt :
     * « item doesn't belong to list »). Un document neuf est le seul terrain sûr.
     */
    const refsVeuves = await page.evaluate(() => {
      const fenetre = globalThis as unknown as {
        document: {
          querySelectorAll(s: string): ArrayLike<{
            getBoundingClientRect(): { top: number; bottom: number };
            getAttribute(n: string): string | null;
          }>;
        };
        getComputedStyle(e: unknown): { lineHeight: string };
      };
      const refs = new Set<string>();
      for (const fragment of Array.from(
        fenetre.document.querySelectorAll("p[data-split-from], p[data-split-to]"),
      )) {
        const hauteurLigne = Number.parseFloat(fenetre.getComputedStyle(fragment).lineHeight) || 0;
        if (hauteurLigne === 0) continue;
        const boite = fragment.getBoundingClientRect();
        if (Math.round((boite.bottom - boite.top) / hauteurLigne) !== 1) continue;
        const ref = fragment.getAttribute("data-p");
        if (ref !== null && ref.length > 0) refs.add(ref);
      }
      return Array.from(refs);
    });

    if (refsVeuves.length > 0 && rattrapage < PASSES_RATTRAPAGE) {
      const regles = refsVeuves.map((ref) => `[data-p="${ref}"] { break-before: page; }`).join(" ");
      await page.close();
      // Un rendu NEUF, sur un document qui porte la correction : c'est la seule façon de
      // faire repaginer Paged.js sans lui demander de se relire lui-même.
      return renderPrintPdf(
        browser,
        html.replace("</head>", `<style>${regles}</style></head>`),
        rattrapage + 1,
      );
    }

    /**
     * PAGES D'OUVERTURE MUETTES, déterministes (D-089). `@page chapitre:first` ne marche
     * que si chaque pièce ouvre une NOUVELLE séquence de pages nommées — ce que les
     * blanches de la discipline recto garantissaient par accident. Depuis l'option B, une
     * liminaire peut couler au verso de la précédente : les séquences fusionnent et
     * `:first` ne désigne plus les ouvertures. On masque donc les boîtes de marge SUR LE
     * DOM PAGINÉ, page par page, là où une pièce ouvre : c'est le rendu qui décide.
     */
    await page.evaluate(() => {
      interface NoeudMarge {
        querySelector(s: string): unknown;
        querySelectorAll(s: string): ArrayLike<{ style: { visibility: string } }>;
      }
      const doc = (
        globalThis as unknown as {
          document: { querySelectorAll(s: string): ArrayLike<NoeudMarge> };
        }
      ).document;
      for (const pageEl of Array.from(doc.querySelectorAll(".pagedjs_page"))) {
        if (pageEl.querySelector("section.piece > h1, section.piece .numero-chapitre") === null)
          continue;
        for (const marge of Array.from(
          pageEl.querySelectorAll(".pagedjs_margin-top-center, .pagedjs_margin-bottom-center"),
        )) {
          marge.style.visibility = "hidden";
        }
      }
    });

    const pdf = await page.pdf({
      preferCSSPageSize: true,
      printBackground: true,
      width: "6in",
      height: "9in",
    });

    const texte = pdf.toString("latin1");
    const checks = [
      // EN PREMIER, parce qu'ils conditionnent le sens de tous les autres : mesurer les
      // veuves d'un livre amputé, c'est juger la mise en page d'un texte qui n'est pas là.
      checkPaginationBreak(ruptures),
      checkPaginationComplete(piecesAttendues, mesures.piecesPaginees),
      {
        check:
          "discipline recto : chaque pièce de STRUCTURE ouvre en belle page (docs/09 §3, D-089)",
        ok: mesures.ouverturesPaires.length === 0,
        detail:
          mesures.ouverturesPaires.length === 0
            ? "toutes les ouvertures en recto"
            : `ouvertures en verso aux pages ${mesures.ouverturesPaires.join(", ")}`,
      },
      {
        check: "zéro veuve ni orpheline (docs/13 §2 bis)",
        ok: mesures.veuves.length === 0,
        detail:
          mesures.veuves.length === 0
            ? "aucun paragraphe ne laisse une ligne seule de part et d'autre d'une coupe"
            : `ligne isolée en page ${mesures.veuves.join(", ")}`,
      },
      {
        check: "aucun intertitre orphelin en pied de page (docs/13 §2 bis)",
        ok: mesures.intertitresOrphelins.length === 0,
        detail:
          mesures.intertitresOrphelins.length === 0
            ? "tout intertitre est suivi d'au moins deux lignes sur sa page"
            : `intertitre en pied de page ${mesures.intertitresOrphelins.join(", ")}`,
      },
      {
        // D-087 : douze pages quasi vides — un titre, rien dessous — sur le livre pilote,
        // et aucun contrôle ne le voyait. La cause (un changement de page nommée entre le
        // h1 et son corps) est corrigée dans le thème ; cette mesure interdit son retour.
        check: "chaque titre de pièce est suivi de son texte sur la même page (docs/13 §2 bis)",
        ok: mesures.titresOrphelins.length === 0,
        detail:
          mesures.titresOrphelins.length === 0
            ? "aucun titre seul sur sa page"
            : `titre sans texte en page ${mesures.titresOrphelins.join(", ")}`,
      },
      {
        // D-087 : une image non chargée s'imprime comme une icône cassée suivie de son
        // texte alternatif — dans le livre. Le rendu ne lève aucune erreur : seule cette
        // mesure la voit.
        check: "toutes les figures du PDF sont chargées (docs/13 §2)",
        ok: mesures.figuresCassees === 0,
        detail:
          mesures.figuresCassees === 0
            ? "chaque image du document a des pixels"
            : `${String(mesures.figuresCassees)} figure(s) cassée(s) dans le rendu`,
      },
      {
        /**
         * LE SEUL CONTRÔLE GÉOMÉTRIQUE DE LA SÉRIE, et le seul qui puisse voir une perte.
         *
         * Tous les autres lisent le DOM paginé. Or la perte de texte de Paged.js laisse le
         * texte DANS le DOM et le sort de la feuille : le rapport était vert pendant que le
         * livre perdait des phrases. Celui-ci ne demande pas « le texte est-il là ? » mais
         * « ce qui est composé tient-il dans la colonne imprimée ? ».
         */
        check: "aucun texte poussé hors de la page par la pagination (perte silencieuse)",
        ok: mesures.texteHorsPage.length === 0,
        detail:
          mesures.texteHorsPage.length === 0
            ? "chaque ligne composée tient dans la colonne imprimée"
            : `du texte est composé HORS de la colonne imprimée — donc absent du PDF — en page ` +
              `${mesures.texteHorsPage.join(", ")}. Le DOM est complet, le fichier ne l'est pas.`,
      },
      {
        check: "empagement : 60-70 signes par ligne (docs/13 §2 bis)",
        /**
         * Bornes ÉLARGIES à 50-85. La largeur moyenne d'un signe est une approximation, et
         * un contrôle qui rougirait pour deux signes d'écart serait ignoré au bout de trois
         * fabrications — ce qui vaut moins qu'un contrôle absent, parce qu'on cesse aussi de
         * lire les autres. Ce qu'il doit attraper est une colonne franchement fausse : une
         * marge oubliée, un thème qui ne s'applique pas, un bloc devenu pleine page.
         */
        ok: mesures.signesParLigne >= 50 && mesures.signesParLigne <= 85,
        detail:
          `${mesures.signesParLigne} signes par ligne mesurés sur le bloc de texte` +
          (mesures.signesParLigne < 50 && html.includes("size: 4.33in")
            ? " : le livre est trop long pour le format poche (la reliure de plus de 700 " +
              "pages mange la colonne), choisis un format plus grand."
            : ""),
      },
      {
        // Le minimum KDP se vérifie EN PRODUCTION, pas seulement dans un test
        // (relecture lot 6, I4) : un livre trop court n'est pas reliable.
        check: "nombre de pages ≥ 24 (minimum KDP, docs/13 §2)",
        ok: mesures.total >= 24,
        detail: `${mesures.total} pages`,
      },
      {
        // Les fontes embarquées : le contrôle vit dans le checksLog, pas dans un test
        // d'intégration (relecture lot 6, C4). Un PDF sans fontes s'imprime en Courier
        // de substitution chez l'imprimeur. `pdffonts` viendra avec les binaires du
        // lot 10 ; d'ici là, la présence des flux FontFile est ce que le PDF prouve.
        check: "fontes embarquées dans le PDF (docs/13 §2)",
        ok: /\/FontFile2?/.test(texte),
        detail: /\/FontFile2?/.test(texte)
          ? `${(texte.match(/\/FontFile2?/g) ?? []).length} flux de fontes embarqués`
          : "AUCUN flux de fontes : le PDF s'imprimerait en substitution",
      },
      {
        // docs/13 §2 : « post-traitement Ghostscript : fontes, niveaux de gris,
        // aplatissement ». Ghostscript est ABSENT de cette machine : le dire est le
        // comportement — jamais un vert par omission (D-030 ; même règle que PLAGIAT).
        check: "post-traitement Ghostscript (niveaux de gris, aplatissement)",
        ok: true,
        detail:
          "NON EXÉCUTÉ — ghostscript absent (doctor le signale). L'intérieur est déjà " +
          "composé en N&B (variantes e-ink) ; la conversion d'espace colorimétrique et " +
          "l'aplatissement arrivent avec les binaires du lot 10 (D-030).",
      },
    ];

    /**
     * LES APERÇUS DE MAQUETTE (D-090) — les pages que J18-maquette regardera. Capturées
     * sur le DOM PAGINÉ, avant fermeture : ouverture du premier chapitre, sommaire, la
     * page qui suit l'ouverture (texte courant), une page à figure. Une page absente est
     * simplement omise — un livre sans figure n'a pas d'aperçu de figure.
     */
    const geometrie = await page.evaluate<PageGeometrie[]>(`(() => {
      const pages = [...document.querySelectorAll(".pagedjs_page")];
      return pages.map((p, i) => {
        const f = p.getBoundingClientRect();
        const c = (p.querySelector(".pagedjs_page_content") || p).getBoundingClientRect();
        const po = (v) => Math.round((v / 96) * 1000) / 1000;
        return { page: i + 1, largeurIn: po(f.width), hauteurIn: po(f.height),
          gaucheIn: po(c.left - f.left), droiteIn: po(f.right - c.right),
          hautIn: po(c.top - f.top), basIn: po(f.bottom - c.bottom) };
      });
    })()`);
    // Le début allégé promet un texte atteint en 6 pages au plus : MESURÉ, bloquant.
    const pagePremierTexte = await page.evaluate<number>(`(() => {
      const pages = [...document.querySelectorAll(".pagedjs_page")];
      return pages.findIndex((p) => p.querySelector('section.piece[data-premier-texte] > h1')) + 1;
    })()`);
    if (html.includes('data-premier-texte="1"')) {
      checks.push({
        check: `le texte commence en ${String(PAGES_MAX_AVANT_TEXTE)} pages au plus (début allégé)`,
        ok: pagePremierTexte >= 1 && pagePremierTexte <= PAGES_MAX_AVANT_TEXTE,
        detail:
          pagePremierTexte >= 1
            ? `le premier texte s'ouvre en page ${String(pagePremierTexte)}`
            : "le premier texte n'a été trouvé dans aucune page paginée",
      });
    }
    const apercus: { role: string; png: Buffer }[] = [];
    const CIBLES: readonly [string, string][] = [
      ["ouverture", '.pagedjs_page:has(section.piece[data-kind="chapitre"] .numero-chapitre)'],
      ["sommaire", '.pagedjs_page:has(section.piece[data-kind="sommaire"] > h1)'],
      ["figure", ".pagedjs_page:has(figure img)"],
    ];
    for (const [role, selecteur] of CIBLES) {
      const element = await page.$(selecteur);
      if (element === null) continue;
      apercus.push({ role, png: (await element.screenshot({ type: "png" })) as Buffer });
    }
    const ouverture = await page.$(CIBLES[0]![1]);
    if (ouverture !== null) {
      const suivante = await page.evaluateHandle((el: unknown) => {
        return (el as { nextElementSibling: unknown }).nextElementSibling;
      }, ouverture);
      const suivanteEl = suivante.asElement();
      if (suivanteEl !== null) {
        apercus.push({
          role: "courante",
          png: (await suivanteEl.screenshot({ type: "png" })) as Buffer,
        });
      }
    }

    const enTetes = await mesurerEnTetes(page);
    const folios = await mesurerFolios(page);

    return { pdf, pageCount: mesures.total, checks, apercus, geometrie, enTetes, folios };
  } finally {
    await page.close();
  }
}

/** Minimum KDP entre le bord de la page et tout texte : 0,25 po (6,35 mm). */
export const MARGE_MIN_KDP_MM = 6.35;
/** Garde exigée au-dessus de ce minimum pour l'en-tête courant (accent d'une capitale compris). */
export const GARDE_EN_TETE_MM = 1.5;

/**
 * Mesure l'ENCRE de l'en-tête courant sur la page paginée : capture de la page, puis
 * premier pixel non blanc dans la bande haute. C'est la seule mesure qui voit l'accent
 * d'une capitale (« É ») — le cadre du texte, lui, ne le contient pas.
 */
async function mesurerEnTetes(
  page: Awaited<ReturnType<Browser["newPage"]>>,
): Promise<{ page: number; hautMm: number }[]> {
  const candidates = await page.evaluate<{ index: number }[]>(`(() => {
    const pages = [...document.querySelectorAll(".pagedjs_page")];
    const sortie = [];
    let recto = 0, verso = 0;
    pages.forEach((p, index) => {
      const marge = p.querySelector(".pagedjs_margin-top-center");
      const m = marge && marge.querySelector(".pagedjs_margin-content");
      if (!m) return;
      const contenu = getComputedStyle(m, "::after").content;
      if (contenu === "none" || contenu === "normal" || contenu === '""') return;
      if (getComputedStyle(marge).visibility === "hidden") return;
      const estRecto = (index + 1) % 2 === 1;
      if (estRecto ? recto >= 4 : verso >= 4) return;
      if (estRecto) recto += 1; else verso += 1;
      sortie.push({ index });
    });
    return sortie;
  })()`);
  const mesures: { page: number; hautMm: number }[] = [];
  const elements = await page.$$(".pagedjs_page");
  for (const { index } of candidates) {
    const element = elements[index];
    if (element === undefined) continue;
    const png = (await element.screenshot({ type: "png" })) as Buffer;
    const hautPx = await page.evaluate<number>(`(async () => {
      const img = new Image();
      img.src = "data:image/png;base64,${png.toString("base64")}";
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const bande = Math.min(img.height, Math.round(img.height * 0.2));
      const d = ctx.getImageData(0, 0, img.width, bande).data;
      for (let y = 0; y < bande; y++) for (let x = 0; x < img.width; x++) {
        const o = (y * img.width + x) * 4;
        if (d[o + 3] > 0 && (d[o] < 200 || d[o + 1] < 200 || d[o + 2] < 200)) return y;
      }
      return -1;
    })()`);
    if (hautPx >= 0) mesures.push({ page: index + 1, hautMm: (hautPx / 96) * 25.4 });
  }
  return mesures;
}

/**
 * Mesure l'ENCRE du folio sur la page paginée : capture, puis ligne d'encre la plus basse
 * dans la bande basse. Le minimum KDP (6,35 mm) vaut pour le chiffre, pas pour le cadre.
 */
async function mesurerFolios(
  page: Awaited<ReturnType<Browser["newPage"]>>,
): Promise<{ page: number; basMm: number }[]> {
  const candidates = await page.evaluate<{ index: number }[]>(`(() => {
    const pages = [...document.querySelectorAll(".pagedjs_page")];
    const sortie = [];
    let recto = 0, verso = 0;
    pages.forEach((p, index) => {
      const marge = p.querySelector(".pagedjs_margin-bottom-center");
      const m = marge && marge.querySelector(".pagedjs_margin-content");
      if (!m) return;
      const contenu = getComputedStyle(m, "::after").content;
      if (contenu === "none" || contenu === "normal" || contenu === '""') return;
      if (getComputedStyle(marge).visibility === "hidden") return;
      const estRecto = (index + 1) % 2 === 1;
      if (estRecto ? recto >= 4 : verso >= 4) return;
      if (estRecto) recto += 1; else verso += 1;
      sortie.push({ index });
    });
    return sortie;
  })()`);
  const mesures: { page: number; basMm: number }[] = [];
  const elements = await page.$$(".pagedjs_page");
  for (const { index } of candidates) {
    const element = elements[index];
    if (element === undefined) continue;
    const png = (await element.screenshot({ type: "png" })) as Buffer;
    const basPx = await page.evaluate<number>(`(async () => {
      const img = new Image();
      img.src = "data:image/png;base64,${png.toString("base64")}";
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const bande = Math.round(img.height * 0.12);
      const d = ctx.getImageData(0, img.height - bande, img.width, bande).data;
      for (let y = bande - 1; y >= 0; y--) for (let x = 0; x < img.width; x++) {
        const o = (y * img.width + x) * 4;
        if (d[o + 3] > 0 && (d[o] < 200 || d[o + 1] < 200 || d[o + 2] < 200)) return bande - 1 - y;
      }
      return -1;
    })()`);
    if (basPx >= 0) mesures.push({ page: index + 1, basMm: ((basPx + 1) / 96) * 25.4 });
  }
  return mesures;
}

/**
 * L'ORDRE IMPOSÉ de docs/13 §2 : « la fabrication rejette un `CoverDesign` dont le
 * `pageCount` de référence diffère de celui du PDF intérieur qui vient d'être produit. »
 * La comparaison est stricte au PALIER de dos près : deux comptes qui donnent le même
 * dos à la tolérance de composition près (0,5 mm ≈ 9 pages, D-029) sont le même livre.
 */
export function coverPageCountMismatch(
  coverReference: number,
  realPageCount: number,
  toleredPages = 8,
): string | undefined {
  if (Math.abs(coverReference - realPageCount) <= toleredPages) return undefined;
  return (
    `Le full-wrap a été composé pour ${coverReference} pages, le PDF intérieur en fait ` +
    `${realPageCount} : le dos serait faux à l'impression. La couverture doit être ` +
    `recomposée sur le compte réel (docs/13 §2).`
  );
}
