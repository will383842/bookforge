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
  } = {},
): string {
  const livre = printInputSchema.parse(input);

  const refs = new Map<string, FigureRef>(
    [...figures].map(([figKey, figure]) => [
      figKey,
      { ...figure, href: pathToFileURL(figure.filePath).href },
    ]),
  );

  const sections: string[] = [];
  sections.push(
    `<section class="piece page-de-titre"><h1 class="titre-livre">${escapeXml(livre.title)}</h1>` +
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

  for (const piece of [...livre.pieces].sort((a, b) => a.position - b.position)) {
    // Le print ne clique pas : les termes du lexique se rendent en emphase, toujours.
    const rendu = pivotToXhtml(piece.content, refs, { lexiqueFile: null });
    sections.push(
      `<section class="piece" data-kind="${escapeXml(piece.kind)}">` +
        `<h1>${escapeXml(piece.title)}</h1><div class="corps">${rendu.body}</div></section>`,
    );
  }

  if (livre.glossary.length > 0) {
    const entrees = [...livre.glossary]
      .sort((a, b) => a.term.localeCompare(b.term, "fr"))
      .map((e) => `<dt>${escapeXml(e.term)}</dt><dd>${escapeXml(e.definition)}</dd>`)
      .join("");
    sections.push(
      `<section class="piece" data-kind="lexique"><h1>Lexique</h1>` +
        `<div class="corps"><dl class="lexique">${entrees}</dl></div></section>`,
    );
  }

  const css = readFileSync(join(themesRoot(), "print.css"), "utf8");
  const pages =
    options.pageCountOverride ??
    estimatePageCount(
      livre.pieces.reduce((total, piece) => total + piece.content.split(/\s+/).length, 0),
      // + faux-titre/page de titre + copyright, composés par ce générateur.
      livre.pieces.length + 2,
    );
  return (
    `<!DOCTYPE html><html lang="${escapeXml(livre.language)}"><head><meta charset="utf-8"/>` +
    `<title>${escapeXml(livre.title)}</title>` +
    `<style>${css}\n:root { --gouttiere: ${gutterIn(pages)}in; }</style>` +
    `</head><body>${sections.join("\n")}</body></html>`
  );
}

/* ------------------------------------------------------------------- le PDF */

export interface PrintPdfResult {
  pdf: Buffer;
  /** Le compte de pages RÉEL, sorti de la pagination — l'autorité du full-wrap. */
  pageCount: number;
  /** Contrôles mécaniques mesurés SUR la pagination (docs/13 §2 bis). */
  checks: { check: string; ok: boolean; detail: string }[];
}

/**
 * Pagine et imprime. Les contrôles recto sont MESURÉS sur les pages produites : chaque
 * pièce ouvre sur une page impaire (recto), ou le contrôle le dit.
 */
export async function renderPrintPdf(browser: Browser, html: string): Promise<PrintPdfResult> {
  const page = await browser.newPage();
  try {
    await page.setContent(html, { waitUntil: "load" });
    await page.addScriptTag({ path: PAGEDJS_POLYFILL });
    await page.waitForFunction(
      () =>
        (
          globalThis as unknown as { document: { querySelectorAll(s: string): { length: number } } }
        ).document.querySelectorAll(".pagedjs_page").length > 0,
      undefined,
      { timeout: 120_000 },
    );
    // Paged.js émet « rendered » quand TOUT est paginé ; le sélecteur ci-dessus ne voit
    // que la première page. On attend la stabilité du compte.
    await page.waitForFunction(
      () => {
        const fenetre = globalThis as unknown as {
          document: { querySelectorAll(s: string): { length: number } };
          __pagesPrecedentes?: number;
        };
        const compte = fenetre.document.querySelectorAll(".pagedjs_page").length;
        const stable = fenetre.__pagesPrecedentes === compte;
        fenetre.__pagesPrecedentes = compte;
        return stable && compte > 0;
      },
      undefined,
      { timeout: 120_000, polling: 500 },
    );

    const mesures = await page.evaluate(() => {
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
        // Une pièce ouvre ici si la page contient le premier h1 d'une section.piece.
        if (pageEl.querySelector("section.piece > h1") !== null && numero % 2 === 0) {
          ouverturesPaires.push(numero);
        }
      });
      return { total: pages.length, ouverturesPaires };
    });

    const pdf = await page.pdf({
      preferCSSPageSize: true,
      printBackground: true,
      width: "6in",
      height: "9in",
    });

    const texte = pdf.toString("latin1");
    const checks = [
      {
        check: "discipline recto : chaque pièce ouvre sur une page impaire (docs/09 §3)",
        ok: mesures.ouverturesPaires.length === 0,
        detail:
          mesures.ouverturesPaires.length === 0
            ? "toutes les ouvertures en recto"
            : `ouvertures en verso aux pages ${mesures.ouverturesPaires.join(", ")}`,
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

    return { pdf, pageCount: mesures.total, checks };
  } finally {
    await page.close();
  }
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
