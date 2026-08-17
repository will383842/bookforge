/**
 * Le paquet web (docs/13 §3 bis) : `exports/<bookId>/<edition>/paquet-web/`.
 *
 * BookForge **ne publie pas** la page du site — ADR-1 le veut local et mono-utilisateur, et
 * le périmètre V1 exclut le cloud. Ce qu'il produit est un paquet CONSOMMABLE, pour que la
 * mise en ligne soit une reprise de fichiers et non une re-saisie manuelle à chaque titre.
 *
 * Deux points portent tout le fichier.
 *
 * **Le piège d'ordonnancement (docs/13 §3 bis).** L'ASIN et l'URL Amazon n'existent pas au
 * moment de la fabrication : Amazon les attribue à la publication. Le paquet sort donc avec
 * ces champs VIDES — `null`, jamais une chaîne vide ni une URL devinée — et il DIT qu'il est
 * incomplet, dans le JSON et dans un fichier `INCOMPLET.md` qu'on ne peut pas ne pas voir.
 * « Visible plutôt que silencieux : une page produit sans lien d'achat est une vente perdue
 * qu'aucun test automatique ne détectera » (docs/15 §2 bis).
 *
 * **L'identité d'auteur (docs/13 §3 ter).** Le nom doit être rigoureusement identique,
 * caractère pour caractère, entre les livres, Author Central et le site. Le JSON-LD lie donc
 * le `Book` à un `Person` portant un `@id` STABLE, dérivé du persona et non du livre : c'est
 * ce `@id` qui permet aux moteurs et aux modèles de rapprocher les titres d'un même auteur.
 * Un `Person` anonyme réinventé à chaque livre ne rapproche rien.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { z } from "zod";
import {
  campaignCodeSchema,
  isWebPackageComplete,
  parsePivot,
  publicationFeedbackSchema,
  retainedKeywordSchema,
  shareableQuotesSchema,
  type PivotNode,
} from "@bookforge/shared";
import { cheminDansDossier, purgerFichiersGeres } from "./dossier.js";

/* --------------------------------------------------------------------- slugs */

/**
 * Slug d'URL. Le `@id` d'un auteur en dépend : il doit donc être STABLE et sans surprise —
 * pas d'accent, pas de casse, pas de ponctuation. La normalisation NFD sépare les
 * diacritiques de leur lettre pour que « é » devienne « e » et non un caractère perdu.
 */
export function webSlug(valeur: string): string {
  const slug = valeur
    .toLowerCase()
    .normalize("NFD")
    // Les diacritiques combinants U+0300–U+036F, ÉCRITS EN ÉCHAPPEMENT : posés en clair, ils
    // sont invisibles dans le source, se collent au crochet précédent dans un diff, et une
    // normalisation d'éditeur suffit à les effacer sans que personne ne le voie.
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug === "") {
    throw new Error(
      `Impossible de dériver un slug d'URL de « ${valeur} » : aucun caractère latin.`,
    );
  }
  return slug;
}

/* ------------------------------------------------------------------- JSON-LD */

/** Le `Person` auteur, partagé par TOUS les livres du même persona (docs/13 §3 ter). */
const jsonLdPersonSchema = z
  .object({
    "@type": z.literal("Person"),
    /** L'ancre stable du rapprochement. Elle ne contient JAMAIS l'identifiant du livre. */
    "@id": z.string().url(),
    name: z.string().min(1),
    url: z.string().url(),
    /**
     * Profils publics de la MÊME personne. C'est le second mécanisme de consolidation
     * d'entité après le `@id`, et il ne vaut que RÉCIPROQUE : une page qui ne pointe pas en
     * retour n'atteste de rien. Omis quand la liste est vide, plutôt qu'émis à `[]` — un
     * tableau vide affirme « aucun profil », l'absence n'affirme rien.
     */
    sameAs: z.array(z.string().url()).min(1).optional(),
  })
  .strict();

const jsonLdOrganizationSchema = z
  .object({ "@type": z.literal("Organization"), name: z.string().min(1) })
  .strict();

/**
 * Le bloc `Book` prêt à poser sur la page. `offers` et `identifier` n'apparaissent QUE si
 * l'ASIN et l'URL sont revenus : un `offers` sans `url` serait un balisage qui promet un
 * achat impossible, et les moteurs le lisent comme tel.
 */
export const jsonLdBookSchema = z
  .object({
    "@context": z.literal("https://schema.org"),
    "@type": z.literal("Book"),
    "@id": z.string().url(),
    url: z.string().url(),
    name: z.string().min(1),
    alternativeHeadline: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    inLanguage: z.string().min(2),
    bookEdition: z.string().min(1),
    bookFormat: z.enum(["https://schema.org/EBook", "https://schema.org/Paperback"]),
    datePublished: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    author: jsonLdPersonSchema,
    publisher: jsonLdOrganizationSchema,
    isbn: z.string().min(1).optional(),
    identifier: z
      .array(
        z
          .object({
            "@type": z.literal("PropertyValue"),
            propertyID: z.string().min(1),
            value: z.string().min(1),
          })
          .strict(),
      )
      .optional(),
    offers: z
      .object({
        "@type": z.literal("Offer"),
        url: z.string().url(),
        availability: z.literal("https://schema.org/InStock"),
      })
      .strict()
      .optional(),
  })
  .strict();
export type JsonLdBook = z.output<typeof jsonLdBookSchema>;

/* --------------------------------------------------------- `metadonnees.json` */

/**
 * Le contrat du fichier `metadonnees.json`.
 *
 * ⚠ Ce schéma vit dans `packages/fabrication` et non dans `packages/shared` : le fichier
 * n'est pas le miroir d'une colonne `Json` de Prisma (le registre `JSON_FIELD_SCHEMAS` n'a
 * donc pas à le connaître), et `packages/shared` est une zone à écrivain unique (docs/17
 * §4 bis). Le jour où axion-ia.com ou le Studio devront LIRE ce fichier, sa place sera dans
 * le paquet partagé — c'est signalé, pas oublié.
 */
export const webMetadataSchema = z
  .object({
    title: z.string().min(1),
    subtitle: z.string().min(1).nullable(),
    /** Le nom d'auteur, tel quel. La même chaîne que la page de titre et Author Central. */
    author: z.string().min(1),
    authorId: z.string().url(),
    language: z.string().min(2),
    edition: z.string().min(1),
    publishedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    publisher: z.string().min(1),
    /** `null` tant qu'Amazon ne l'a pas attribué — JAMAIS une chaîne vide (docs/13 §3 bis). */
    asin: z.string().min(1).nullable(),
    amazonUrl: z.string().url().nullable(),
    printIsbn: z.string().min(1).nullable(),
    categories: z.array(z.string().min(1)).default([]),
    keywords: z
      .array(
        z.object({ phrase: z.string().min(1), status: z.enum(["attested", "proposed"]) }).strict(),
      )
      .default([]),
    campaignCode: z.string().min(1).nullable(),
    /**
     * Faux tant que l'ASIN manque. C'est le champ que la page produit doit lire AVANT
     * d'afficher son bouton d'achat.
     */
    complete: z.boolean(),
    /** Ce qui manque, en français, pour que l'écran n'ait pas à le deviner. */
    incompleteReasons: z.array(z.string().min(1)).default([]),
    jsonLd: jsonLdBookSchema,
  })
  .strict()
  .superRefine((valeur, ctx) => {
    // Un paquet déclaré complet sans ASIN est exactement le mensonge que docs/15 §2 bis
    // interdit : la page afficherait un bouton d'achat sans destination.
    if (valeur.complete && valeur.asin === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["complete"],
        message:
          "Paquet déclaré complet sans ASIN : le bouton d'achat n'aurait pas de destination.",
      });
    }
    if (!valeur.complete && valeur.incompleteReasons.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["incompleteReasons"],
        message: "Paquet incomplet sans motif : l'écran ne saurait pas quoi demander.",
      });
    }
  });
export type WebMetadata = z.output<typeof webMetadataSchema>;

/* -------------------------------------------------------------------- entrées */

export const webPackageInputSchema = z
  .object({
    /** Base du site qui hébergera la page (axion-ia.com). Jamais en dur : c'est un réglage. */
    siteBaseUrl: z.string().url(),
    book: z
      .object({
        title: z.string().min(1),
        subtitle: z.string().min(1).optional(),
        /** Slug de la page produit. Dérivé du titre si absent. */
        slug: z.string().min(1).optional(),
        language: z.string().min(2),
        editionLabel: z.string().min(1),
        publishedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        publisher: z.string().min(1),
      })
      .strict(),
    author: z
      .object({
        /** La SEULE source du nom (docs/13 §3 ter) : `AuthorPersona`, jamais un gabarit. */
        name: z.string().min(1),
        /**
         * Slug stable du persona. Il gouverne le `@id` du `Person` : le changer casserait
         * le rapprochement entre tous les livres déjà publiés du même auteur. À défaut, il
         * est dérivé du nom — ce qui tient, puisque le nom lui-même ne doit jamais changer.
         */
        slug: z.string().min(1).optional(),
        /**
         * URL ABSOLUE de la page d'autorité de l'auteur sur le site, quand elle existe.
         *
         * Elle l'emporte sur le slug, et c'est le point de la chose. Le `@id` était dérivé
         * en `{base}/auteurs/{slug}` — une convention que le site n'applique pas : sa fiche
         * fondateur vit sous `/fr/equipe/{slug}`. Le livre déclarait donc un `Person` dont
         * l'URL ne résolvait sur rien, impossible à fusionner avec celui du site. Deux
         * identifiants pour une personne ne s'additionnent pas, ils se divisent.
         *
         * Absente, le comportement dérivé d'origine s'applique tel quel.
         */
        pageUrl: z.string().url().optional(),
        /** Profils publics de la même personne, repris en `sameAs` (docs/13 §3 ter). */
        sameAs: z.array(z.string().url()).default([]),
      })
      .strict(),
    /** Retour de publication (docs/15 §2 bis). Vide à la fabrication, et c'est normal. */
    publication: publicationFeedbackSchema.default({}),
    campaignCode: campaignCodeSchema.optional(),
    /** Accroche ≤ 150 mots — LA MÊME que la 4e de couverture (docs/11 §4). */
    hook: z.string().min(1).optional(),
    /** Résumé long : l'élément 8 de docs/09 §1, 150-250 mots. */
    longSummary: z.string().min(1).optional(),
    /** Bio auteur (Z7). */
    authorBio: z.string().min(1).optional(),
    /** « Ce qui change » de l'édition (docs/15 §2). */
    changelog: z.string().min(1).optional(),
    /**
     * Les deux extraits citables, en Markdown pivot : le préambule (E0) et « L'essentiel du
     * livre » (E9). Ce sont eux qui rendent la page citable (docs/13 §3 ter) — une page qui
     * ne montre qu'une couverture et un lien d'achat n'apporte rien à l'indexation.
     */
    excerpts: z
      .object({
        preamble: z.string().min(1).optional(),
        essential: z.string().min(1).optional(),
      })
      .strict()
      .default({}),
    quotes: shareableQuotesSchema.optional(),
    categories: z.array(z.string().min(1)).default([]),
    keywords: z.array(retainedKeywordSchema).default([]),
  })
  .strict();
export type WebPackageInput = z.input<typeof webPackageInputSchema>;
type WebPackageInputParsed = z.output<typeof webPackageInputSchema>;

/* ------------------------------------------------------------------ jaquettes */

/** Largeurs de jaquette du site (docs/13 §3 bis : vignette, carte, page produit). */
export const WEB_JACKET_WIDTHS = { vignette: 160, carte: 480, produit: 960 } as const;
export const WEB_JACKET_FORMATS = ["webp", "avif"] as const;
export type WebJacketFormat = (typeof WEB_JACKET_FORMATS)[number];

/**
 * Le redimensionneur d'image, INJECTÉ.
 *
 * Il n'est pas importé ici, et c'est délibéré : `sharp` est un binaire natif que
 * `packages/fabrication` ne déclare pas en dépendance de production. L'injecter garde ce
 * module testable sans binaire, et laisse l'appelant (qui a déjà `sharp`) fournir la même
 * chaîne que le reste de la fabrication. Sans redimensionneur, les jaquettes sont déclarées
 * NON PRODUITES — jamais fabriquées autrement, sinon le site et KDP montreraient deux
 * couvertures différentes.
 */
export type JacketResizer = (
  source: Buffer,
  width: number,
  format: WebJacketFormat,
) => Promise<Buffer>;

/* ------------------------------------------------------------------- calculs */

/**
 * Une pièce du paquet qui n'a pas pu être produite.
 *
 * `blocking` sépare deux absences que rien ne distinguait, et les confondre coûtait cher dans
 * les deux sens : une jaquette absente laissait le paquet se déclarer COMPLET (une page
 * produit sans image de couverture, publiée telle quelle), tandis que compter le full-wrap
 * d'un livre sans broché comme un manque interdirait à jamais le bouton d'achat d'un ebook
 * seul. Bloquant = la page ne peut pas être mise en ligne telle quelle.
 */
export interface WebPackageMissing {
  what: string;
  why: string;
  blocking: boolean;
}

/**
 * Ce qui manque pour que la page produit soit publiable telle quelle.
 *
 * `missing` porte ce que l'ÉCRITURE a constaté (jaquettes, full-wrap, extraits) : ces
 * absences-là ne se déduisent pas de l'entrée, et les ignorer était précisément le défaut —
 * un paquet sans une seule jaquette se déclarait complet.
 */
export function webIncompleteReasons(
  input: WebPackageInputParsed,
  missing: readonly WebPackageMissing[] = [],
): string[] {
  const raisons: string[] = [];
  if (input.publication.asin === undefined) {
    raisons.push(
      "ASIN inconnu : Amazon ne l'attribue qu'à la publication. Le bouton d'achat de la page " +
        "produit n'a pas de destination tant qu'il n'est pas saisi (docs/15 §2 bis).",
    );
  }
  if (input.publication.amazonUrl === undefined) {
    raisons.push("URL de la fiche Amazon inconnue : à saisir après la mise en ligne.");
  }
  if (input.hook === undefined) {
    raisons.push("Accroche absente : la page produit n'a pas de texte de vente.");
  }
  if (input.longSummary === undefined) {
    raisons.push("Résumé long absent : la page n'a rien à faire lire aux moteurs.");
  }
  if (input.excerpts.preamble === undefined && input.excerpts.essential === undefined) {
    raisons.push(
      "Aucun extrait citable : sans le préambule ni « L'essentiel du livre », la page est une " +
        "vignette, pas du contenu (docs/13 §3 ter).",
    );
  }
  for (const manque of missing) {
    if (manque.blocking) raisons.push(`${manque.what} — ${manque.why}`);
  }
  return raisons;
}

/**
 * L'URL de la page d'autorité de l'auteur — LA source du `@id` de son nœud `Person`.
 *
 * Une page déclarée l'emporte sur toute dérivation : c'est la seule façon de faire porter au
 * livre l'identifiant que le site porte DÉJÀ. À défaut, on retombe sur `{base}/auteurs/{slug}`,
 * la convention d'origine, pour ne rien changer aux livres publiés sans page déclarée.
 *
 * L'URL déclarée est reprise telle quelle, sa barre finale ôtée : `…/williams` et
 * `…/williams/` sont la même page pour un humain et deux entités pour un moteur.
 */
function urlDeLAuteur(
  base: string,
  author: { name: string; slug?: string | undefined; pageUrl?: string | undefined },
): string {
  if (author.pageUrl !== undefined) return author.pageUrl.replace(/\/+$/, "");
  return `${base}/auteurs/${author.slug ?? webSlug(author.name)}`;
}

/** Le bloc JSON-LD `Book`, lié au `Person` auteur stable (docs/13 §3 bis et §3 ter). */
export function buildJsonLdBook(input: WebPackageInputParsed): JsonLdBook {
  const base = input.siteBaseUrl.replace(/\/+$/, "");
  const bookSlug = input.book.slug ?? webSlug(input.book.title);
  const authorUrl = urlDeLAuteur(base, input.author);
  const bookUrl = `${base}/livres/${bookSlug}`;
  const description = input.longSummary ?? input.hook;

  return jsonLdBookSchema.parse({
    "@context": "https://schema.org",
    "@type": "Book",
    "@id": `${bookUrl}#book`,
    url: bookUrl,
    name: input.book.title,
    ...(input.book.subtitle === undefined ? {} : { alternativeHeadline: input.book.subtitle }),
    ...(description === undefined ? {} : { description }),
    inLanguage: input.book.language,
    bookEdition: input.book.editionLabel,
    // L'ebook est la sortie de base de tout livre (docs/10 §1) ; le broché est une seconde
    // fiche Amazon, décrite par son propre balisage le jour où le site la publie.
    bookFormat: "https://schema.org/EBook",
    datePublished: input.book.publishedDate,
    author: {
      "@type": "Person",
      "@id": `${authorUrl}#person`,
      name: input.author.name,
      url: authorUrl,
      ...(input.author.sameAs.length === 0 ? {} : { sameAs: input.author.sameAs }),
    },
    publisher: { "@type": "Organization", name: input.book.publisher },
    ...(input.publication.printIsbn === undefined ? {} : { isbn: input.publication.printIsbn }),
    ...(input.publication.asin === undefined
      ? {}
      : {
          identifier: [
            { "@type": "PropertyValue", propertyID: "ASIN", value: input.publication.asin },
          ],
        }),
    ...(input.publication.amazonUrl === undefined
      ? {}
      : {
          offers: {
            "@type": "Offer",
            url: input.publication.amazonUrl,
            availability: "https://schema.org/InStock",
          },
        }),
  });
}

/** `metadonnees.json` en entier — validé par son schéma avant d'être écrit. */
export function buildWebMetadata(
  input: WebPackageInput,
  missing: readonly WebPackageMissing[] = [],
): WebMetadata {
  const entree = webPackageInputSchema.parse(input);
  const base = entree.siteBaseUrl.replace(/\/+$/, "");
  const raisons = webIncompleteReasons(entree, missing);

  return webMetadataSchema.parse({
    title: entree.book.title,
    subtitle: entree.book.subtitle ?? null,
    author: entree.author.name,
    authorId: `${urlDeLAuteur(base, entree.author)}#person`,
    language: entree.book.language,
    edition: entree.book.editionLabel,
    publishedDate: entree.book.publishedDate,
    publisher: entree.book.publisher,
    asin: entree.publication.asin ?? null,
    amazonUrl: entree.publication.amazonUrl ?? null,
    printIsbn: entree.publication.printIsbn ?? null,
    categories: entree.categories,
    // Le statut du mot-clé voyage jusque dans le paquet web : la page du site est LA surface
    // indexable (docs/13 §3 ter), et y poser un mot-clé « proposé » en le croyant observé
    // reproduirait le mensonge que docs/07 §4 bis démonte.
    keywords: entree.keywords.map((mot) => ({ phrase: mot.phrase, status: mot.status })),
    campaignCode: entree.campaignCode ?? null,
    complete: isWebPackageComplete({ asin: entree.publication.asin }) && raisons.length === 0,
    incompleteReasons: raisons,
    jsonLd: buildJsonLdBook(entree),
  });
}

/* -------------------------------------------------------------------- rendus */

/**
 * Texte propre d'un extrait — « le préambule (E0) et "L'essentiel du livre" (E9), en texte
 * propre » (docs/13 §3 bis).
 *
 * ⚠ `pivotToPlainText` (packages/shared) ne convient PAS ici, et le piège est silencieux :
 * il ne conserve que les nœuds `text`, si bien qu'un `{{lexique:quota}}` — dont le terme vit
 * dans le nœud lui-même — disparaît du texte. « Le quota est limité » deviendrait « Le  est
 * limité » sur la page publique, sans erreur ni avertissement. La fonction de `shared` sert
 * au comptage de mots, où ce trou est négligeable ; ici il est publié. On marche donc
 * l'arbre soi-même : le terme du lexique RESTE (c'est un mot du livre), la figure part (elle
 * n'est pas publiée), et les blocs deviennent des paragraphes.
 */
export function excerptToPlainText(pivot: string): string {
  const morceaux: string[] = [];
  const visiter = (nodes: readonly PivotNode[]): void => {
    for (const node of nodes) {
      switch (node.type) {
        case "text":
          morceaux.push(node.value);
          break;
        case "lexique":
          morceaux.push(node.term);
          break;
        case "fig":
          // Un visuel du livre n'est pas republié sur la page produit : il porte la charte
          // et son droit d'usage est celui du livre. Le paragraphe se referme, c'est tout.
          morceaux.push("\n");
          break;
        default:
          morceaux.push("\n");
          visiter(node.children);
          morceaux.push("\n");
      }
    }
  };
  visiter(parsePivot(pivot));
  return morceaux
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** `textes.md` — accroche, résumé long, bio, changelog (docs/13 §3 bis). */
export function renderWebTextsMarkdown(input: WebPackageInputParsed): string {
  const absent = (quoi: string): string => `_NON PRODUIT — ${quoi}._`;
  return (
    `# Textes de la page produit — ${input.book.title}\n\n` +
    `Édition ${input.book.editionLabel}, ${input.book.publishedDate}.\n\n` +
    `## Accroche (≤ 150 mots — LA MÊME que la 4e de couverture)\n\n` +
    `${input.hook ?? absent("l'étape I6 n'a pas rendu de texte de 4e")}\n\n` +
    `## Résumé long (docs/09 §1, élément 8)\n\n` +
    `${input.longSummary ?? absent("l'étape Z3 n'a pas rendu de résumé intérieur")}\n\n` +
    `## Bio auteur\n\n${input.authorBio ?? absent("l'étape Z7 n'a rien rendu")}\n\n` +
    `## Ce qui change dans cette édition\n\n` +
    `${input.changelog ?? "Première édition."}\n`
  );
}

/** `citations.md` du paquet web — les seules citations RETENUES sont publiables. */
export function renderWebCitationsMarkdown(input: WebPackageInputParsed): string {
  const retenues = input.quotes?.quotes.filter((citation) => citation.selected) ?? [];
  if (retenues.length === 0) {
    return `# Citations\n\n_NON PRODUITES — l'étape Z5 n'a rien rendu pour cette édition._\n`;
  }
  return (
    `# Citations à poser sur la page\n\n` +
    `Extraites du livre, dans leur version autonome. Elles sont publiables telles quelles : ` +
    `elles donnent envie sans déflorer.\n\n` +
    retenues.map((citation) => `> « ${citation.standalone} »`).join("\n\n") +
    "\n"
  );
}

/**
 * `INCOMPLET.md` — le fichier qu'on ne peut pas ne pas voir. docs/15 §2 bis : « Visible
 * plutôt que silencieux ». Il n'est écrit que si le paquet est réellement incomplet, sinon
 * il deviendrait un décor qu'on cesse de lire.
 */
export function renderIncompletMarkdown(raisons: readonly string[]): string {
  return (
    `# ⚠ Paquet web INCOMPLET — ne pas mettre la page en ligne telle quelle\n\n` +
    raisons.map((raison) => `- ${raison}`).join("\n") +
    `\n\n## Ce qu'il faut faire\n\n` +
    `1. Publier le livre sur KDP (voir \`../kit-kdp/README.md\`).\n` +
    `2. Saisir l'**ASIN** et l'**URL de la fiche** dans l'écran « Publication » de l'édition.\n` +
    `3. Régénérer ce paquet : \`metadonnees.json\` portera alors le bloc \`offers\` du JSON-LD, ` +
    `et le bouton d'achat de la page produit aura une destination.\n\n` +
    `Le QR de la page 5 du livre, lui, n'est PAS concerné : il pointe vers une URL de campagne ` +
    `maîtrisée, jamais vers Amazon — précisément parce que l'URL Amazon est inconnue à ` +
    `l'impression, et qu'un QR imprimé ne se corrige pas (docs/09 §6).\n`
  );
}

/* ------------------------------------------------------------------- écriture */

/** Nom d'une jaquette web, dérivé de la largeur et du format — une seule source. */
function nomJaquette(taille: string, format: WebJacketFormat): string {
  return `jaquette-${taille}.${format}`;
}

/**
 * Les entrées que le paquet GÈRE, retirées avant chaque régénération.
 *
 * `INCOMPLET.md` est le cas qui a motivé cette liste : le cycle normal régénère dans le même
 * dossier APRÈS la saisie de l'ASIN, et le fichier en majuscules restait à côté d'un
 * `metadonnees.json` disant `complete: true`. De deux fichiers contradictoires, c'est celui
 * qui crie que l'humain croit — il attendait un ASIN déjà saisi.
 */
const ENTREES_GEREES_WEB: readonly string[] = [
  ...Object.keys(WEB_JACKET_WIDTHS).flatMap((taille) =>
    WEB_JACKET_FORMATS.map((format) => nomJaquette(taille, format)),
  ),
  "full-wrap.pdf",
  "textes.md",
  "citations.md",
  "extrait-preambule.md",
  "extrait-essentiel.md",
  "metadonnees.json",
  "INCOMPLET.md",
];

export interface WebPackageManifest {
  dir: string;
  files: string[];
  missing: WebPackageMissing[];
  /** Faux tant que l'ASIN manque — l'UI lit ce booléen (docs/15 §2 bis). */
  complete: boolean;
  metadata: WebMetadata;
}

export interface WebPackageAssets {
  /**
   * Le JPG de couverture ebook — LE MÊME fichier que celui du kit KDP. Les jaquettes web en
   * sont dérivées par redimensionnement : une re-génération ferait diverger la couverture du
   * site de celle vendue sur Amazon (docs/13 §3 bis).
   */
  coverEbookJpgPath?: string;
  /** Le full-wrap déplié, pour la page détaillée. Copié tel quel, jamais recomposé. */
  fullWrapPdfPath?: string;
  resizeJacket?: JacketResizer;
}

/**
 * Écrit le paquet web dans `targetDir`. Le répertoire est reçu, jamais composé ici :
 * `packages/shared/paths.ts` reste le seul module qui compose un chemin de données
 * utilisateur (docs/02 §4).
 */
export async function writeWebPackage(
  targetDir: string,
  input: WebPackageInput,
  assets: WebPackageAssets = {},
): Promise<WebPackageManifest> {
  const entree = webPackageInputSchema.parse(input);
  mkdirSync(targetDir, { recursive: true });
  // Purge avant toute écriture : voir `ENTREES_GEREES_WEB`. Une pièce que cette génération ne
  // produit plus ne doit pas survivre en contredisant `metadonnees.json`.
  purgerFichiersGeres(targetDir, ENTREES_GEREES_WEB);

  const files: string[] = [];
  const missing: WebPackageMissing[] = [];
  const ecrire = (nom: string, contenu: string): void => {
    // Composition vérifiée comme dans le kit : aucun nom n'est ici fourni par l'appelant,
    // mais la règle « rien ne s'écrit hors du dossier reçu » ne doit pas dépendre de ce
    // qu'un futur appelant se permettra.
    const chemin = cheminDansDossier(targetDir, nom);
    writeFileSync(chemin, contenu, "utf8");
    files.push(chemin);
  };

  const MANQUE_JAQUETTES = "les jaquettes web (vignette, carte, page produit)";

  // ------------------------------------------------------------- les jaquettes
  const sourceJaquette = assets.coverEbookJpgPath;
  if (sourceJaquette === undefined || !existsSync(sourceJaquette)) {
    missing.push({
      what: MANQUE_JAQUETTES,
      why:
        sourceJaquette === undefined
          ? "aucune couverture ebook fournie : les jaquettes se DÉRIVENT du fichier du kit, jamais d'une nouvelle génération."
          : `couverture ebook introuvable : ${sourceJaquette}`,
      blocking: true,
    });
  } else if (assets.resizeJacket === undefined) {
    missing.push({
      what: MANQUE_JAQUETTES,
      why: "NON EXÉCUTÉ — aucun redimensionneur d'image fourni à la fabrication.",
      blocking: true,
    });
  } else {
    // Les six jaquettes sont TOUT OU RIEN, et la boucle ne peut pas faire échouer le paquet.
    //
    // Deux chemins réels menaient au même dégât. Un redimensionneur qui rend un tampon vide
    // (format non supporté, image source illisible) écrivait six fichiers de 0 octet, listés
    // au manifeste comme des livrables : la page produit affichait six images cassées. Un
    // redimensionneur qui JETTE — `sharp` sur un binaire natif absent, une mémoire épuisée —
    // interrompait la fonction après avoir écrit deux ou trois jaquettes, laissant un dossier
    // sans `metadonnees.json` ni `INCOMPLET.md` : un paquet à moitié écrit qui ne dit RIEN.
    // Dans les deux cas on retire ce qui a été produit, on l'écrit dans `missing`, et le
    // paquet continue jusqu'à ses métadonnées — c'est la doctrine « ce qui manque est écrit ».
    const produites: string[] = [];
    try {
      const source = readFileSync(sourceJaquette);
      for (const [taille, largeur] of Object.entries(WEB_JACKET_WIDTHS)) {
        for (const format of WEB_JACKET_FORMATS) {
          const tampon = await assets.resizeJacket(source, largeur, format);
          if (tampon.length === 0) {
            throw new Error(
              `le redimensionneur a rendu un fichier VIDE pour ${nomJaquette(taille, format)} ` +
                `(${largeur} px). Une jaquette de 0 octet est une image cassée sur la page produit.`,
            );
          }
          const chemin = cheminDansDossier(targetDir, nomJaquette(taille, format));
          writeFileSync(chemin, tampon);
          produites.push(chemin);
        }
      }
      files.push(...produites);
    } catch (cause) {
      for (const chemin of produites) rmSync(chemin, { force: true });
      missing.push({
        what: MANQUE_JAQUETTES,
        why: `échec du redimensionnement : ${cause instanceof Error ? cause.message : String(cause)}`,
        blocking: true,
      });
    }
  }

  if (assets.fullWrapPdfPath !== undefined && existsSync(assets.fullWrapPdfPath)) {
    const chemin = cheminDansDossier(targetDir, "full-wrap.pdf");
    copyFileSync(assets.fullWrapPdfPath, chemin);
    files.push(chemin);
  } else {
    // Bloquant SEULEMENT si un full-wrap a été annoncé et n'a pas été trouvé. Aucun chemin
    // fourni = édition ebook seul, qui n'a pas de full-wrap et dont la page produit est
    // parfaitement publiable : en faire un manque bloquant priverait tous les ebooks de leur
    // bouton d'achat.
    missing.push({
      what: "le full-wrap déplié de la page détaillée",
      why:
        assets.fullWrapPdfPath === undefined
          ? "aucun PDF full-wrap fourni (édition sans broché)."
          : `PDF full-wrap introuvable : ${assets.fullWrapPdfPath}`,
      blocking: assets.fullWrapPdfPath !== undefined,
    });
  }

  // ---------------------------------------------------------------- les textes
  ecrire("textes.md", renderWebTextsMarkdown(entree));
  ecrire("citations.md", renderWebCitationsMarkdown(entree));

  if (entree.excerpts.preamble === undefined) {
    // Non bloquant pris isolément : docs/13 §3 ter demande AU MOINS un extrait citable, et
    // c'est `webIncompleteReasons` qui refuse le paquet quand les deux manquent.
    missing.push({
      what: "l'extrait « préambule » (E0)",
      why: "la pièce n'existe pas dans le manuscrit assemblé.",
      blocking: false,
    });
  } else {
    ecrire(
      "extrait-preambule.md",
      `# Préambule\n\n${excerptToPlainText(entree.excerpts.preamble)}\n`,
    );
  }
  if (entree.excerpts.essential === undefined) {
    missing.push({
      what: "l'extrait « L'essentiel du livre » (E9)",
      why: "la pièce n'existe pas dans le manuscrit assemblé.",
      blocking: false,
    });
  } else {
    ecrire(
      "extrait-essentiel.md",
      `# L'essentiel du livre\n\n${excerptToPlainText(entree.excerpts.essential)}\n`,
    );
  }

  // ----------------------------------------------------------- les métadonnées
  // `missing` est passé aux métadonnées : ce que l'écriture a constaté (une jaquette qui n'a
  // pas pu être produite) est aussi une raison pour laquelle la page n'est pas publiable. Le
  // calcul se fait donc APRÈS les pièces, jamais avant.
  const metadata = buildWebMetadata(input, missing);
  ecrire("metadonnees.json", `${JSON.stringify(metadata, null, 2)}\n`);
  if (!metadata.complete) {
    ecrire("INCOMPLET.md", renderIncompletMarkdown(metadata.incompleteReasons));
  }

  return { dir: targetDir, files, missing, complete: metadata.complete, metadata };
}
