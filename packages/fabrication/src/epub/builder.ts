/**
 * Le générateur EPUB 3 maison (docs/13 §1 — décision ferme, pas de pandoc) : XHTML par
 * pièce, OPF, nav, thème, zip conforme. « La validation epubcheck systématique est le
 * filet de sécurité de ce choix. »
 *
 * Déterminisme : AUCUN `Date.now()` ici — l'horodatage vient de l'appelant (la date du
 * run), et les entrées du zip sont datées d'une époque fixe. docs/16 exige des golden
 * files ; un EPUB qui change à contenu égal n'est pas comparable.
 */

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import JSZip from "jszip";
import { z } from "zod";
import {
  lexiqueAnchor,
  escapeXml,
  findUnclosedVoidElements,
  pivotToXhtml,
  type FigureRef,
} from "./xhtml.js";

/** Libellés du paratexte par langue (casseur lot 6, B8) — jamais de FR en dur dans un livre EN. */
const BUILDER_LABELS: Record<
  string,
  { lexique: string; sommaire: string; reperes: string; debut: string; couverture: string }
> = {
  fr: {
    lexique: "Lexique",
    sommaire: "Sommaire",
    reperes: "Repères",
    debut: "Début de la lecture",
    couverture: "Couverture",
  },
  en: {
    lexique: "Glossary",
    sommaire: "Table of contents",
    reperes: "Landmarks",
    debut: "Start reading",
    couverture: "Cover",
  },
};

const require = createRequire(import.meta.url);

/* ------------------------------------------------------------------- thèmes */

/** Racine des thèmes CSS (docs/13 §1.2) — résolue depuis le paquet, jamais en dur. */
export function themesRoot(): string {
  return join(dirname(require.resolve("@bookforge/fabrication/package.json")), "themes");
}

/** Le CSS du livre : thème par défaut, PLUS la surcouche fiches si le moule la demande. */
export function loadTheme(options: { artifactCards: boolean; exerciseBoxes?: boolean }): string {
  const racine = themesRoot();
  let css = readFileSync(join(racine, "default.css"), "utf8");
  if (options.artifactCards) css += `\n${readFileSync(join(racine, "fiches.css"), "utf8")}`;
  // Le jumeau de `artifactCards`, resté lettre morte jusqu'au 2026-08-11 (D-055 : « un
  // drapeau qui ne décide de rien ») : c'est LUI qui charge le style des encadrés
  // d'exercice promis par les moules guide et workbook.
  if (options.exerciseBoxes) css += `\n${readFileSync(join(racine, "exercices.css"), "utf8")}`;
  return css;
}

/* ------------------------------------------------------------------ entrées */

const pieceSchema = z
  .object({
    position: z.number().int().finite(),
    kind: z.string().min(1),
    title: z.string().min(1),
    content: z.string().min(1),
  })
  .strict();

const epubInputSchema = z
  .object({
    /** Identifiant STABLE du livre (dc:identifier) — le cuid du Book fait l'affaire. */
    identifier: z.string().min(1),
    title: z.string().min(1),
    subtitle: z.string().optional(),
    author: z.string().min(1),
    language: z.string().min(2),
    description: z.string().min(1),
    publisher: z.string().min(1),
    /** Date de publication (AAAA-MM-JJ) — celle du run, jamais `new Date()`. */
    publishedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** Horodatage dcterms:modified (ISO, secondes) — celui du run. */
    modifiedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/),
    series: z.string().optional(),
    isbn: z.string().optional(),
    pieces: z.array(pieceSchema).min(1),
    glossary: z.array(
      z.object({ term: z.string().min(1), definition: z.string().min(1) }).strict(),
    ),
    css: z.string().min(1),
  })
  .strict()
  .superRefine((livre, ctx) => {
    // Deux pièces à la même position produisaient LE MÊME nom de fichier : JSZip écrasait
    // la première en silence, et le spine déclarait deux items au même id — perte de
    // contenu muette (casseur lot 6, B6). REFUSÉ à la frontière.
    const positions = new Set<number>();
    for (const piece of livre.pieces) {
      if (positions.has(piece.position)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["pieces"],
          message: `Deux pièces à la position ${piece.position} : la seconde écraserait la première.`,
        });
      }
      positions.add(piece.position);
    }
    // Deux termes de glossaire qui NORMALISENT vers la même ancre (« Café »/« cafe »)
    // produisaient deux <dt> au même id — EPUB invalide, découvert en bout de chaîne par
    // epubcheck seulement (casseur lot 6, B7). Ce sont deux graphies d'un même terme :
    // l'amont doit les unifier, la fabrication refuse.
    const ancres = new Map<string, string>();
    for (const entree of livre.glossary) {
      const ancre = lexiqueAnchor(entree.term);
      const deja = ancres.get(ancre);
      if (deja !== undefined && deja !== entree.term) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["glossary"],
          message: `« ${deja} » et « ${entree.term} » normalisent vers la même ancre (${ancre}) : unifiez le terme.`,
        });
      }
      ancres.set(ancre, entree.term);
    }
  });

export type EpubInput = z.input<typeof epubInputSchema>;

/** Une image embarquée : la référence du texte + les octets. */
export interface EpubImage extends FigureRef {
  data: Buffer;
  mediaType: "image/png" | "image/jpeg";
}

export interface EpubBuildReport {
  files: string[];
  tagsConsumed: Record<string, number>;
  figuresUsed: string[];
  lexiqueTermsUsed: string[];
  /** Résidus `{{…}}` retrouvés dans les corps rendus — un texte, pas une balise vivante. */
  unconsumedTags: string[];
  /**
   * Éléments vides écrits sans auto-fermeture (`<hr>` au lieu de `<hr/>`) dans les fichiers
   * XHTML produits. Un seul suffit à rendre l'EPUB non analysable : XHTML est du XML, et un
   * analyseur XML n'a pas de mode indulgent.
   */
  malformedXhtml: string[];
  /** Vrai si une page lexique est embarquée et que les termes pointent vers elle. */
  lexiqueLinked: boolean;
  /** Ancres internes déclarées (fichier#ancre) — la validation les recoupe. */
  anchors: string[];
  bytes: number;
}

/** Date fixe des entrées zip : le déterminisme des golden files (docs/16). */
const EPOQUE_ZIP = new Date("2026-01-01T00:00:00Z");

/**
 * `createFolders: false` : sans lui, JSZip ajoute des entrées de dossier datées de l'HEURE
 * COURANTE. Deux constructions à cheval sur deux secondes rendaient alors deux fichiers
 * différents (l'échec intermittent du test de déterminisme). Un EPUB n'a pas besoin de ces entrées.
 */
const ENTREE_ZIP = { date: EPOQUE_ZIP, createFolders: false } as const;

const slug = (valeur: string): string =>
  valeur
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

function xhtmlDocument(titre: string, corps: string, langue: string): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<!DOCTYPE html>\n` +
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" ` +
    `xml:lang="${escapeXml(langue)}" lang="${escapeXml(langue)}">\n<head>\n` +
    `<meta charset="utf-8"/>\n<title>${escapeXml(titre)}</title>\n` +
    `<link rel="stylesheet" type="text/css" href="styles/theme.css"/>\n` +
    `</head>\n<body>\n${corps}\n</body>\n</html>\n`
  );
}

/**
 * Construit l'EPUB complet. Rend le zip ET son rapport — la validation (poids, ancres,
 * balises consommées) travaille sur le rapport et sur le fichier, jamais sur la foi.
 */
export async function buildEpub(
  input: EpubInput,
  images: readonly EpubImage[],
  cover?: { data: Buffer; mediaType: "image/jpeg" },
): Promise<{ epub: Buffer; report: EpubBuildReport }> {
  const livre = epubInputSchema.parse(input);
  const figures = new Map<string, FigureRef>(images.map((image) => [image.figKey, image]));

  const zip = new JSZip();
  // La conformité EPUB à l'octet près : `mimetype` en PREMIÈRE entrée, NON compressée.
  zip.file("mimetype", "application/epub+zip", { compression: "STORE", ...ENTREE_ZIP });
  zip.file(
    "META-INF/container.xml",
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n` +
      `<rootfiles><rootfile full-path="OEBPS/package.opf" ` +
      `media-type="application/oebps-package+xml"/></rootfiles>\n</container>\n`,
    ENTREE_ZIP,
  );

  const libelles = BUILDER_LABELS[livre.language.slice(0, 2)] ?? BUILDER_LABELS.fr!;

  const rapport: EpubBuildReport = {
    files: [],
    tagsConsumed: {},
    figuresUsed: [],
    lexiqueTermsUsed: [],
    unconsumedTags: [],
    malformedXhtml: [],
    lexiqueLinked: livre.glossary.length > 0,
    anchors: [],
    bytes: 0,
  };
  const manifest: { id: string; href: string; mediaType: string; properties?: string }[] = [];
  const spine: string[] = [];
  const tocEntrees: { href: string; title: string }[] = [];

  const ajouter = (chemin: string, contenu: string | Buffer): void => {
    zip.file(`OEBPS/${chemin}`, contenu, ENTREE_ZIP);
    rapport.files.push(`OEBPS/${chemin}`);
    // Le contrôle porte sur le fichier TEL QU'IL ENTRE dans le zip — pas sur le Markdown
    // d'entrée, pas sur un corps intermédiaire. C'est cette chaîne d'octets qu'epubcheck
    // analysera, et c'est la seule dont la conformité prouve quelque chose.
    if (typeof contenu === "string" && chemin.endsWith(".xhtml")) {
      rapport.malformedXhtml.push(...findUnclosedVoidElements([contenu]));
    }
  };

  // ------------------------------------------------------------------- pièces
  const pieces = [...livre.pieces].sort((a, b) => a.position - b.position);
  for (const piece of pieces) {
    const nom = `${String(piece.position).padStart(3, "0")}-${slug(piece.kind)}.xhtml`;
    // Sans page lexique embarquée (moins de 6 termes approuvés, docs/09), les termes se
    // rendent en emphase — jamais un lien vers un fichier qui n'existe pas.
    const rendu = pivotToXhtml(piece.content, figures, {
      lexiqueFile: livre.glossary.length > 0 ? "lexique.xhtml" : null,
      language: livre.language,
    });
    for (const [tag, compte] of Object.entries(rendu.tagsConsumed)) {
      rapport.tagsConsumed[tag] = (rapport.tagsConsumed[tag] ?? 0) + compte;
    }
    rapport.figuresUsed.push(...rendu.figuresUsed);
    rapport.lexiqueTermsUsed.push(...rendu.lexiqueTermsUsed);
    rapport.unconsumedTags.push(...(rendu.body.match(/\{\{[^}]*\}\}/g) ?? []));
    for (const figKey of rendu.figuresUsed) rapport.anchors.push(`${nom}#fig-${figKey}`);

    const corps = `<section epub:type="chapter">\n<h1>${escapeXml(piece.title)}</h1>\n${rendu.body}\n</section>`;
    ajouter(nom, xhtmlDocument(piece.title, corps, livre.language));
    const id = `piece-${piece.position}`;
    manifest.push({ id, href: nom, mediaType: "application/xhtml+xml" });
    spine.push(id);
    tocEntrees.push({ href: nom, title: piece.title });
  }

  // ------------------------------------------------------------------ lexique
  if (livre.glossary.length > 0) {
    const entrees = [...livre.glossary]
      .sort((a, b) => a.term.localeCompare(b.term, livre.language))
      .map((entree) => {
        const ancre = lexiqueAnchor(entree.term);
        rapport.anchors.push(`lexique.xhtml#${ancre}`);
        return (
          `<dt id="${ancre}">${escapeXml(entree.term)}</dt>` +
          `<dd>${escapeXml(entree.definition)}</dd>`
        );
      })
      .join("\n");
    const corps =
      `<section epub:type="glossary">\n<h1>${escapeXml(libelles.lexique)}</h1>\n` +
      `<dl class="lexique">\n${entrees}\n</dl>\n</section>`;
    ajouter("lexique.xhtml", xhtmlDocument(libelles.lexique, corps, livre.language));
    manifest.push({ id: "lexique", href: "lexique.xhtml", mediaType: "application/xhtml+xml" });
    spine.push("lexique");
    tocEntrees.push({ href: "lexique.xhtml", title: libelles.lexique });
  }

  // ------------------------------------------------------------------- images
  for (const image of images) {
    ajouter(image.href, image.data);
    manifest.push({
      id: `img-${slug(image.figKey)}`,
      href: image.href,
      mediaType: image.mediaType,
    });
  }

  // ---------------------------------------------------------------- couverture
  if (cover !== undefined) {
    ajouter("images/couverture.jpg", cover.data);
    manifest.push({
      id: "cover-image",
      href: "images/couverture.jpg",
      mediaType: cover.mediaType,
      properties: "cover-image",
    });
    // Pas de `role` ici : `doc-cover` n'existe pas dans le vocabulaire ARIA que
    // epubcheck applique — le premier EPUB construit l'a appris en erreur bloquante.
    const corps =
      `<section epub:type="cover">` +
      `<img src="images/couverture.jpg" alt="${escapeXml(`${libelles.couverture} — ${livre.title}`)}"/></section>`;
    ajouter("couverture.xhtml", xhtmlDocument(livre.title, corps, livre.language));
    manifest.push({
      id: "cover-page",
      href: "couverture.xhtml",
      mediaType: "application/xhtml+xml",
    });
    spine.unshift("cover-page");
  }

  // --------------------------------------------------------------------- nav
  const navLis = tocEntrees
    .map((entree) => `<li><a href="${entree.href}">${escapeXml(entree.title)}</a></li>`)
    .join("\n");
  const premierChapitre = tocEntrees[0]?.href ?? "lexique.xhtml";
  const nav =
    `<nav epub:type="toc" role="doc-toc" aria-label="${escapeXml(libelles.sommaire)}">\n` +
    `<h1>${escapeXml(libelles.sommaire)}</h1>\n<ol>\n${navLis}\n</ol>\n</nav>\n` +
    `<nav epub:type="landmarks" aria-label="${escapeXml(libelles.reperes)}" hidden="hidden">\n<ol>\n` +
    `<li><a epub:type="toc" href="nav.xhtml">${escapeXml(libelles.sommaire)}</a></li>\n` +
    `<li><a epub:type="bodymatter" href="${premierChapitre}">${escapeXml(libelles.debut)}</a></li>\n` +
    `</ol>\n</nav>`;
  ajouter("nav.xhtml", xhtmlDocument(libelles.sommaire, nav, livre.language));
  manifest.push({
    id: "nav",
    href: "nav.xhtml",
    mediaType: "application/xhtml+xml",
    properties: "nav",
  });

  // -------------------------------------------------------------------- style
  ajouter("styles/theme.css", livre.css);
  manifest.push({ id: "css", href: "styles/theme.css", mediaType: "text/css" });

  // ---------------------------------------------------------------------- OPF
  const titreComplet =
    livre.subtitle === undefined ? livre.title : `${livre.title} — ${livre.subtitle}`;
  const items = manifest
    .map(
      (item) =>
        `<item id="${item.id}" href="${item.href}" media-type="${item.mediaType}"` +
        `${item.properties === undefined ? "" : ` properties="${item.properties}"`}/>`,
    )
    .join("\n");
  // `nav` entre dans le spine en non-linéaire : le repère « Sommaire » des landmarks le
  // référence, et epubcheck refuse un repère vers une ressource hors spine.
  const itemrefs = [
    ...spine.map((id) => `<itemref idref="${id}"/>`),
    `<itemref idref="nav" linear="no"/>`,
  ].join("\n");
  const opf =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" ` +
    `xml:lang="${escapeXml(livre.language)}">\n` +
    `<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n` +
    `<dc:identifier id="pub-id">urn:bookforge:${escapeXml(livre.identifier)}</dc:identifier>\n` +
    `<dc:title>${escapeXml(titreComplet)}</dc:title>\n` +
    `<dc:creator>${escapeXml(livre.author)}</dc:creator>\n` +
    `<dc:language>${escapeXml(livre.language)}</dc:language>\n` +
    `<dc:description>${escapeXml(livre.description)}</dc:description>\n` +
    `<dc:publisher>${escapeXml(livre.publisher)}</dc:publisher>\n` +
    `<dc:date>${livre.publishedDate}</dc:date>\n` +
    (livre.isbn === undefined ? "" : `<dc:source>urn:isbn:${escapeXml(livre.isbn)}</dc:source>\n`) +
    (livre.series === undefined
      ? ""
      : `<meta property="belongs-to-collection">${escapeXml(livre.series)}</meta>\n`) +
    `<meta property="dcterms:modified">${livre.modifiedAt}</meta>\n` +
    // Métadonnées d'accessibilité (docs/13 §1.3, N.17 — EAA) : déclarées ET tenues, la
    // validation vérifie alts et navigation, sinon la déclaration serait un mensonge.
    `<meta property="schema:accessMode">textual</meta>\n` +
    `<meta property="schema:accessMode">visual</meta>\n` +
    `<meta property="schema:accessModeSufficient">textual</meta>\n` +
    `<meta property="schema:accessibilityFeature">alternativeText</meta>\n` +
    `<meta property="schema:accessibilityFeature">tableOfContents</meta>\n` +
    `<meta property="schema:accessibilityFeature">readingOrder</meta>\n` +
    `<meta property="schema:accessibilityHazard">none</meta>\n` +
    `<meta property="schema:accessibilitySummary">Structure de titres navigable, texte ` +
    `alternatif sur chaque figure, ordre de lecture linéaire.</meta>\n` +
    (cover === undefined ? "" : `<meta name="cover" content="cover-image"/>\n`) +
    `</metadata>\n<manifest>\n${items}\n</manifest>\n<spine>\n${itemrefs}\n</spine>\n</package>\n`;
  ajouter("package.opf", opf);

  const epub = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 9 },
  });
  rapport.bytes = epub.byteLength;
  return { epub, report: rapport };
}
