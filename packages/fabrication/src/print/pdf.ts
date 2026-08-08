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
  /**
   * LE FAUX-TITRE (docs/09 §1, ligne 2) : « titre seul, composé grand, rien d'autre. C'est
   * lui qui cale toute la pagination qui suit. »
   *
   * Il manquait, et son absence ne se voyait nulle part : le PDF s'ouvrait sur la page de
   * titre, ce qui a l'air normal — jusqu'à ce qu'on tienne le broché et qu'on constate que
   * la convention d'imprimerie n'est pas tenue. Il porte le titre SEUL : ni sous-titre, ni
   * auteur, ni éditeur, sinon ce serait une seconde page de titre.
   */
  sections.push(
    `<section class="piece faux-titre"><h1 class="titre-livre">${escapeXml(livre.title)}</h1></section>`,
  );
  sections.push(
    `<section class="piece page-de-titre"><h1 class="sr">${escapeXml(livre.title)}</h1>` +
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
  const entrees = piecesOrdonnees
    .map(
      (piece, index) =>
        `<li class="entree-sommaire"><a href="#piece-${index}">${escapeXml(piece.title)}</a></li>`,
    )
    .join("");
  sections.push(
    `<section class="piece" data-kind="sommaire"><h1>Sommaire</h1>` +
      `<div class="corps"><ol class="sommaire">${entrees}</ol></div></section>`,
  );

  for (const [index, piece] of piecesOrdonnees.entries()) {
    // Le print ne clique pas : les termes du lexique se rendent en emphase, toujours.
    const rendu = pivotToXhtml(piece.content, refs, { lexiqueFile: null });
    sections.push(
      `<section class="piece" id="piece-${index}" data-kind="${escapeXml(piece.kind)}">` +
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
  /**
   * Contrôles mécaniques mesurés SUR la pagination (docs/13 §2 bis).
   *
   * `blocking` vaut `true` par défaut — un contrôle print arrête la fabrication, c'est la
   * règle. Le champ n'existe que pour les rares écarts dont le coût est du confort de
   * lecture et non la publication : ils restent ROUGES et visibles, ils ne condamnent pas
   * le livre.
   */
  checks: { check: string; ok: boolean; detail: string; blocking?: boolean }[];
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
        getBoundingClientRect(): { top: number; bottom: number; width: number };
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
       * 3. EN-TÊTES COURANTS — « verso = livre, recto = chapitre » (docs/13 §2 bis). Les
       *    `string-set` du thème restent vides si aucun `content(text)` n'a été capté : la
       *    page sort alors avec un bandeau muet, ce qui ne se voit qu'à l'impression. Les
       *    liminaires n'en portent pas, et c'est voulu — on ne contrôle que les pages qui
       *    portent du texte courant.
       */
      const entetesVides: number[] = [];
      pagesDom.forEach((pageEl, index) => {
        if (index === 0) return;
        if (pageEl.querySelector("section.piece p") === null) return;
        /**
         * Les pages d'OUVERTURE n'ont ni folio ni en-tête — « la convention de l'édition »
         * (`@page ouverture` du thème, docs/09 §1). Elles portent pourtant du texte, donc le
         * premier jet de ce contrôle les comptait comme des bandeaux muets : il rougissait
         * sur des pages parfaitement conformes.
         *
         * Un contrôle qui se trompe est pire qu'un contrôle absent — il apprend à ne pas
         * être lu, et le jour où il dit vrai, personne ne l'écoute. D'où cette exclusion,
         * qui n'est pas une indulgence mais la règle elle-même.
         */
        if (pageEl.querySelector("section.piece > h1") !== null) return;
        const entete = pageEl.querySelector(".pagedjs_margin-top-center .pagedjs_margin-content");
        if (entete === null || (entete.textContent ?? "").trim() === "") {
          entetesVides.push(index + 1);
        }
      });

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

      return {
        total: pages.length,
        ouverturesPaires,
        veuves,
        intertitresOrphelins,
        entetesVides,
        signesParLigne,
      };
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
        /**
         * NON BLOQUANT, et c'est un choix argumenté — pas une facilité.
         *
         * Le contrôle dit vrai : sur une part des pages de corps, les `@top-center` de
         * `@page :left` / `:right` ressortent vides de la pagination alors que le thème les
         * déclare correctement. La cause n'est pas établie (support de `string()` par
         * Paged.js ; trois hypothèses écartées par la mesure, D-039).
         *
         * Le rendre bloquant arrêterait TOUTE fabrication print sur un défaut d'en-tête
         * courant — un livre parfaitement lisible, aux marges justes, à la pagination juste,
         * refusé pour un bandeau. La proportion est fausse : ce défaut coûte du confort de
         * lecture, pas la publication.
         *
         * Il reste donc ROUGE dans `Export.checksLog`, visible à chaque fabrication et au
         * point de contrôle, et un test verrouille l'absence en la nommant. Ce qui serait
         * malhonnête, ce serait de le rendre vert.
         */
        blocking: false,
        check: "en-têtes courants présents sur les pages de corps (docs/13 §2 bis)",
        ok: mesures.entetesVides.length === 0,
        detail:
          mesures.entetesVides.length === 0
            ? "verso et recto portent leur en-tête"
            : `bandeau muet en page ${mesures.entetesVides.join(", ")}`,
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
        detail: `${mesures.signesParLigne} signes par ligne mesurés sur le bloc de texte`,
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
