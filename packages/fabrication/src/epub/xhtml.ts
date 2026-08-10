/**
 * Conversion du Markdown pivot en XHTML sémantique (docs/13 §1) — le cœur du générateur
 * EPUB maison : « chaque balise a son rendu », et chaque balise CONSOMMÉE est comptée,
 * parce que la validation bloquante exige « balises pivot toutes consommées » — une
 * balise ignorée serait un `{{aretenir}}` imprimé tel quel dans le livre.
 *
 * Le Markdown des nœuds texte passe par `marked`, bridé à un rendu XHTML strict :
 * epubcheck est le filet, mais un filet ne dispense pas de viser juste.
 */

import { Marked } from "marked";
import { parsePivot, type PivotNode } from "@bookforge/shared";

/* --------------------------------------------------------------- échappement */

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Ancre stable d'un terme de lexique : `sauvegarde incrémentale` → `lexique-sauvegarde-incrementale`. */
export function lexiqueAnchor(term: string): string {
  return `lexique-${term
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}`;
}

/* ------------------------------------------------------------------ markdown */

/**
 * Les éléments HTML SANS contenu. En HTML on les écrit `<hr>` ; en XHTML — qui est du XML —
 * une balise non refermée est une erreur FATALE d'analyse, pas une tolérance.
 *
 * La liste sert de FILET : `createXhtmlMarked` couvre nommément ceux que `marked` sait
 * produire, et `findUnclosedVoidElements` relit le rendu pour attraper tout autre qui
 * apparaîtrait — une version de `marked`, une extension, un jour où le pivot admettra les
 * tableaux (`<col>`). Une liste sans relecture n'aurait servi qu'une fois.
 */
export const VOID_ELEMENTS = [
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
] as const;

/**
 * `marked` configuré pour du XHTML : `<br/>` et `<hr/>` auto-fermés, HTML brut ÉCHAPPÉ (le
 * pivot n'en contient pas — s'il en contenait, l'échapper est le seul comportement sûr),
 * typographie laissée à W6 (aucune transformation « smart »).
 *
 * LE `<hr>`, ET CE QU'IL A COÛTÉ. `marked` rend une séparation Markdown `---` en `<hr>`,
 * sans barre oblique — parfaitement valide en HTML5, FATAL en XHTML. Le manuscrit de
 * démonstration n'en contenait aucune, et rien dans la chaîne ne pouvait le montrer : un
 * modèle qui écrit une séparation de section (la ponctuation la plus banale d'un texte long)
 * produisait un EPUB refusé par epubcheck avec « The element type "hr" must be terminated by
 * the matching end-tag », c'est-à-dire un livre entier non fabricable pour trois tirets.
 * Mesuré contre le vrai epubcheck le 2026-08-10.
 */
function createXhtmlMarked(): Marked {
  const marked = new Marked({ gfm: false, breaks: false, async: false });
  marked.use({
    renderer: {
      html: ({ text }) => escapeXml(text),
      br: () => "<br/>",
      hr: () => "<hr/>",
      // Les images Markdown n'existent pas dans le pivot ({{fig:…}} est la seule voie) :
      // en rencontrer une est une dérive amont, rendue inoffensive en texte.
      image: ({ text }) => escapeXml(text ?? ""),
    },
  });
  return marked;
}

/**
 * Les éléments vides écrits SANS auto-fermeture dans un corps rendu — le défaut qui rend
 * l'XHTML non analysable, donc l'EPUB non publiable.
 *
 * Le contrôle porte sur la SORTIE du convertisseur et non sur son entrée : c'est la seule
 * façon d'attraper ce que la bibliothèque de rendu produit, y compris ce qu'elle produira
 * demain. Rend les balises fautives, telles quelles, pour que le message nomme le coupable.
 */
export function findUnclosedVoidElements(xhtmlBodies: readonly string[]): string[] {
  const motif = new RegExp(`<(${VOID_ELEMENTS.join("|")})\\b[^>]*?>`, "gi");
  const fautives: string[] = [];
  for (const corps of xhtmlBodies) {
    for (const balise of corps.match(motif) ?? []) {
      // `<br/>` et `<br />` sont conformes ; `<br>` ne l'est pas.
      if (!/\/\s*>$/.test(balise)) fautives.push(balise);
    }
  }
  return fautives;
}

const MARKED = createXhtmlMarked();

export function markdownToXhtml(markdown: string): string {
  return (MARKED.parse(markdown) as string).trim();
}

/* ------------------------------------------------------------------ figures */

/** Ce que le convertisseur doit savoir d'une figure pour l'inscrire dans la page. */
export interface FigureRef {
  figKey: string;
  /** Chemin DANS l'EPUB, ex. `images/schema-regle-3-2-1.png`. */
  href: string;
  altText: string;
  caption: string;
}

export interface XhtmlResult {
  body: string;
  /** figKeys réellement posées — la validation les recoupe avec le plan. */
  figuresUsed: string[];
  /** Termes de lexique liés. */
  lexiqueTermsUsed: string[];
  /** Balises pivot consommées, par type — « toutes consommées » se prouve en comptant. */
  tagsConsumed: Record<string, number>;
}

/**
 * Convertit le contenu pivot d'UNE pièce en corps XHTML.
 *
 * Une figure référencée mais inconnue LÈVE : le livre aurait un trou d'image muet, le
 * défaut exact que docs/13 §1 charge la validation d'empêcher.
 *
 * Le point délicat est l'INLINE : un `{{lexique:terme}}` vit AU MILIEU d'une phrase. Le
 * rendu fusionne donc les suites contiguës texte/lexique en un seul Markdown où chaque
 * lien est un jeton opaque (des séparateurs invisibles U+2063 qu'aucun texte de livre ne
 * contient), remplacé après conversion — le lien revient DANS son paragraphe.
 */
/** Libellés localisés du rendu (casseur lot 6, B8 : un livre EN partait truffé de FR). */
export const XHTML_LABELS: Record<
  string,
  { aretenir: string; aretenirAria: string; actionAria: string }
> = {
  fr: { aretenir: "À retenir", aretenirAria: "À retenir", actionAria: "Passez à l'action" },
  en: { aretenir: "Key takeaways", aretenirAria: "Key takeaways", actionAria: "Take action" },
};

export function xhtmlLabels(language: string): (typeof XHTML_LABELS)[string] {
  return XHTML_LABELS[language.slice(0, 2)] ?? XHTML_LABELS.fr!;
}

export function pivotToXhtml(
  content: string,
  figures: ReadonlyMap<string, FigureRef>,
  options: { lexiqueFile?: string | null; language?: string } = {},
): XhtmlResult {
  // `null` = AUCUNE page lexique dans ce livre (docs/09 : « le lexique n'apparaît qu'à
  // partir de 6 termes ») : le terme se rend en emphase, jamais en lien mort — le
  // premier Livre d'Or fabriqué a payé cette leçon en erreur epubcheck.
  const lexiqueFile = options.lexiqueFile === undefined ? "lexique.xhtml" : options.lexiqueFile;
  const libelles = xhtmlLabels(options.language ?? "fr");
  const figuresUsed: string[] = [];
  const lexiqueTermsUsed: string[] = [];
  const tagsConsumed: Record<string, number> = {};
  const compter = (tag: string): void => {
    tagsConsumed[tag] = (tagsConsumed[tag] ?? 0) + 1;
  };

  const rendre = (nodes: readonly PivotNode[]): string => {
    const morceaux: string[] = [];
    let fusion: string[] = [];
    let jetons = new Map<string, { html: string; href: string }>();

    const purger = (): void => {
      if (fusion.length === 0) return;
      const brut = fusion.join("");
      fusion = [];
      const enCours = jetons;
      jetons = new Map();
      if (brut.trim().length === 0) return;
      let html = markdownToXhtml(brut);
      for (const [jeton, valeur] of enCours) {
        html = html.replaceAll(jeton, valeur.html);
        // `marked` percent-encode les URL : une balise lexique posée en DESTINATION de
        // lien Markdown ressortait en `href="%E2%81%A3LEX0%E2%81%A3"` que le
        // remplacement brut ne voyait plus — lien poubelle imprimé (casseur lot 6, B5).
        // La forme encodée est remplacée par la SEULE chose qui ait un sens là : l'URL
        // du lexique.
        html = html.replaceAll(encodeURIComponent(jeton), valeur.href);
      }
      morceaux.push(html);
    };

    for (const node of nodes) {
      switch (node.type) {
        case "text":
          // U+2063 est le séparateur des jetons internes : un texte d'auteur qui le
          // contiendrait (collage exotique) entrerait en collision avec eux — il est
          // INVISIBLE et sans valeur typographique, le retirer est sans perte
          // (casseur lot 6, B4).
          fusion.push(node.value.replace(/⁣/g, ""));
          break;

        case "lexique": {
          compter("lexique");
          lexiqueTermsUsed.push(node.term);
          const jeton = `⁣LEX${jetons.size}⁣`;
          const href = lexiqueFile === null ? "#" : `${lexiqueFile}#${lexiqueAnchor(node.term)}`;
          jetons.set(jeton, {
            html:
              lexiqueFile === null
                ? `<em class="lexique">${escapeXml(node.term)}</em>`
                : `<a class="lexique" href="${escapeXml(href)}">${escapeXml(node.term)}</a>`,
            href: escapeXml(href),
          });
          fusion.push(jeton);
          break;
        }

        case "fig": {
          compter("fig");
          purger();
          const figure = figures.get(node.figKey);
          if (figure === undefined) {
            throw new Error(
              `La figure « ${node.figKey} » est appelée par le texte mais absente des ` +
                `visuels rendus : le livre partirait avec un trou d'image.`,
            );
          }
          figuresUsed.push(node.figKey);
          morceaux.push(
            `<figure id="fig-${escapeXml(node.figKey)}">` +
              `<img src="${escapeXml(figure.href)}" alt="${escapeXml(figure.altText)}"/>` +
              `<figcaption>${escapeXml(figure.caption)}</figcaption></figure>`,
          );
          break;
        }

        case "aretenir":
          compter("aretenir");
          purger();
          morceaux.push(
            `<aside class="aretenir" role="note" aria-label="${escapeXml(libelles.aretenirAria)}">` +
              `<p class="aretenir-titre">${escapeXml(libelles.aretenir)}</p>\n${rendre(node.children)}</aside>`,
          );
          break;

        case "action":
          compter("action");
          purger();
          morceaux.push(
            `<aside class="action" role="note" aria-label="${escapeXml(libelles.actionAria)}">` +
              `${rendre(node.children)}</aside>`,
          );
          break;

        case "encadre": {
          compter(`encadre:${node.variant}`);
          purger();
          const balise = node.variant === "citation" ? "blockquote" : "aside";
          morceaux.push(
            `<${balise} class="encadre encadre-${node.variant}">` +
              `${rendre(node.children)}</${balise}>`,
          );
          break;
        }
      }
    }
    purger();
    return morceaux.join("\n");
  };

  const body = rendre(parsePivot(content));
  return { body, figuresUsed, lexiqueTermsUsed, tagsConsumed };
}
