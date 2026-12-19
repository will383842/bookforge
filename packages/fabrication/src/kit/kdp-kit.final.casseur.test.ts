/**
 * RELECTURE ADVERSARIALE FINALE — LE KIT KDP (docs/17 §5, audit du PRODUIT, lot 10).
 *
 * Le kit est le DERNIER document que l'utilisateur lit avant de recopier des chiffres dans
 * le formulaire d'Amazon. Ce qui y est écrit est saisi tel quel : une devise fausse, une
 * ligne en double ou une section forgée par un titre hostile ne sont pas des défauts
 * d'affichage — ce sont des saisies fausses sur un compte marchand.
 *
 * Écriture disque : `mkdtempSync` uniquement, jamais sous la racine de données réelle.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildExportChecklist } from "./checklist.js";
import {
  renderMetadonneesMarkdown,
  kdpKitInputSchema,
  verifyPrices,
  writeKdpKit,
} from "./kdp-kit.js";
import type { KdpKitInput } from "./kdp-kit.js";

const DEUX_MO = 2 * 1024 * 1024;

const MOTS_CLES = [
  "intelligence artificielle entreprise",
  "transformation numérique",
  "management IA",
  "productivité équipe",
  "automatisation métier",
  "guide dirigeant",
  "IA générative pro",
];

/** Prix France cohérent : 0,12 €/Mo × 2 Mo = 0,24 ; 0,7 × (9,99 − 0,24) = 6,825 → 6,83. */
const prixFrJuste = {
  marketplace: "fr" as const,
  listPrice: 9.99,
  currency: "EUR",
  royaltyRate: 0.7 as const,
  deliveryCost: 0.24,
  netRoyalty: 6.83,
};

const kitContrat = (surcharge: Record<string, unknown> = {}) => ({
  descriptionHtml: "<h4>Déployez l'IA</h4><p>Un plan en 12 semaines.</p>",
  keywords: MOTS_CLES,
  categories: ["Livres > Entreprise et Bourse > Management"],
  prices: [prixFrJuste],
  aiDisclosure: {
    text: "ai-generated" as const,
    images: "ai-generated" as const,
    translation: "none" as const,
    statement: "Texte et images générés par IA sous supervision éditoriale humaine.",
  },
  kdpSelect: false,
  gpsrResponsible: "SAS AXION-IA, 1 rue de l'Exemple, 75000 Paris",
  ...surcharge,
});

/**
 * La racine autorisée pour les pièces sources. Elle est CRÉÉE, et distincte du répertoire
 * temporaire général : un fichier « hostile » posé sous `tmpdir()` serait sinon à
 * l'intérieur de la racine, et le test de confinement passerait sans rien prouver.
 */
const RACINE_SOURCES = mkdtempSync(join(tmpdir(), "bf-racine-donnees-"));

const entree = (surcharge: Partial<KdpKitInput> = {}): KdpKitInput => ({
  book: {
    title: "Déployer l'IA sans y laisser son équipe",
    author: "Claire Vasseur",
    publisher: "SAS AXION-IA",
    language: "fr",
    editionLabel: "1.0",
    publishedDate: "2026-08-04",
  },
  kit: kitContrat(),
  keywords: [],
  epubSizeBytes: DEUX_MO,
  checklist: buildExportChecklist({
    epub: { epubcheck: { errors: 0, warnings: 0 }, sizeBytes: DEUX_MO, accessibility: true },
    cover: { ebookJpg: true, fullWrapPdf: true },
    metadata: {
      keywordCount: 7,
      categoryCount: 3,
      descriptionHtml: true,
      pricesComputed: true,
      keywordsAttested: true,
    },
    aiDisclosurePrepared: true,
    visualsBlackAndWhite: true,
  }),
  artifacts: [],
  // Les pièces sources doivent venir de cette racine : le confinement de `sourcePath` est
  // l'un des contrats que ce fichier vérifie (D-037).
  sourceRoot: RACINE_SOURCES,
  ...surcharge,
});

const rendre = (surcharge: Partial<KdpKitInput> = {}): string =>
  renderMetadonneesMarkdown(kdpKitInputSchema.parse(entree(surcharge)));

/* ==================================================================== devises */

describe("la devise stockée n'est JAMAIS confrontée au marché", () => {
  it("la devise imprimée est celle du MARCHÉ, jamais celle qu'on a stockée", () => {
    // `verifyPrices` (kdp-kit.ts:214-221) recalcule la redevance avec la table du MARCHÉ
    // (fr ⇒ EUR, 0,12 €/Mo) mais recopie la devise STOCKÉE dans son résultat, et
    // `renderMetadonneesMarkdown` (kdp-kit.ts:254-255) colle cette devise à côté du
    // montant recalculé. Le kit écrit alors « 9,99 USD | 6,83 USD » sur une ligne `fr`.
    // L'utilisateur saisit 9,99 dans le champ EUR d'amazon.fr en croyant lire du dollar :
    // c'est un prix décidé sur une devise qui n'est pas celle du marché.
    const prix = verifyPrices(
      kitContrat({ prices: [{ ...prixFrJuste, currency: "USD" }] }) as never,
      DEUX_MO,
    );
    expect(() => prix).not.toThrow();
    // Le contrat : la devise rendue doit être celle du marché, ou le recoupement doit
    // refuser — comme il refuse déjà une redevance périmée de plus d'un demi-centime.
    expect(prix[0]?.currency).toBe("EUR");
  });

  it("une devise fantaisiste est refusée avant d'atteindre le document collé", () => {
    // `currency: z.string().min(1)` (packages/shared/src/schemas/fabrication.ts:37) n'est
    // adossé à aucun référentiel : « bitcoin » est un nom de devise valide pour le schéma.
    // Le refus est descendu d'un étage : `kdpPriceSchema` exige désormais la devise du
    // marché, donc « bitcoin » n'atteint plus le rendu — il n'entre même plus dans le kit.
    expect(() =>
      rendre({ kit: kitContrat({ prices: [{ ...prixFrJuste, currency: "bitcoin" }] }) as never }),
    ).toThrow(/EUR/);
  });

  it("un seul prix par marché : le document prêt à coller ne fait jamais deviner", () => {
    // Le tableau « prêt à coller » affichait deux prix pour amazon.fr sans dire lequel
    // vaut : l'utilisateur en saisissait un au hasard, dans le document même qui existe
    // pour lui éviter d'avoir à choisir. Le doublon est refusé à la frontière.
    expect(() =>
      rendre({
        kit: kitContrat({
          prices: [
            prixFrJuste,
            { ...prixFrJuste, listPrice: 4.99, deliveryCost: 0.24, netRoyalty: 3.33 },
          ],
        }) as never,
      }),
    ).toThrow(/Deux prix/);
  });
});

/* ============================================================ entrées absurdes */

describe("titre et description hostiles — le Markdown « prêt à coller » est forgeable", () => {
  it("un titre porteur de sauts de ligne ne peut plus forger de section", () => {
    /**
     * `title: z.string().min(1)` n'interdisait ni les sauts de ligne ni les caractères de
     * contrôle, et le rendu interpole le titre dans `## Titre\n\n${title}`. Un titre
     * contenant « \n\n## Auteur\n\nQuelqu'un d'autre » ajoutait donc une SECONDE section
     * « Auteur » dans un document dont la consigne est « copiez-collez, ne reformulez
     * pas » — deux sections du même nom, et c'est la mauvaise qui est saisie.
     *
     * Le champ est refusé à la frontière plutôt qu'échappé au rendu : ce n'est pas un titre
     * qu'il faut nettoyer, c'est un titre qu'on n'aurait pas dû recevoir, et KDP le
     * refuserait de toute façon.
     */
    expect(() =>
      rendre({ book: { ...entree().book, title: "Vrai titre\n\n## Auteur\n\nUsurpateur" } }),
    ).toThrow(/saut de ligne|contrôle/i);
  });

  it("un caractère de contrôle dans le titre est REFUSÉ, pas recopié", () => {
    // Un U+0000 ou un U+000B venu d'un collage traverse zod et finit dans le fichier —
    // KDP refuse ces octets dans un champ de métadonnées, et le document ne le dit pas.
    // (le caractère est construit par code, jamais écrit brut dans la source)
    const titre = `Titre${String.fromCharCode(0)}piégé`;
    expect(() => rendre({ book: { ...entree().book, title: titre } })).toThrowError();
  });

  it("une description contenant ``` ne casse pas le bloc que l'utilisateur copie", () => {
    // `renderMetadonneesMarkdown` enferme `descriptionHtml` dans une clôture ```html
    // (kdp-kit.ts:273). Une description qui contient elle-même trois accents graves
    // referme le bloc au milieu : tout ce qui suit sort du bloc, et l'utilisateur qui
    // sélectionne « le bloc » ne copie qu'une PARTIE de sa description dans KDP.
    const html = "<p>Début</p>\n```\n<p>Fin jamais collée</p>";
    const md = rendre({ kit: kitContrat({ descriptionHtml: html }) as never });
    // La clôture s'allonge d'un accent grave de plus que la plus longue suite du contenu :
    // le bloc que l'utilisateur sélectionne contient donc sa description ENTIÈRE, accents
    // graves compris. On le vérifie sur le RÉSULTAT, pas sur un compte de délimiteurs.
    const bloc = /\n(`{4,})html\n([\s\S]*?)\n\1\n/.exec(md);
    expect(bloc, "aucun bloc de description trouvé").not.toBeNull();
    expect(bloc?.[2]).toBe(html);
    expect(bloc?.[2]).toContain("Fin jamais collée");
  });

  it("un titre au-delà de la limite KDP est refusé plutôt que tronqué en silence", () => {
    // KDP coupe le champ Titre à 200 caractères. Le kit ne borne rien et ne prévient pas :
    // le titre du livre, celui de la page de titre et celui de la fiche divergeront.
    const titre = "T".repeat(10_000);
    expect(() => rendre({ book: { ...entree().book, title: titre } })).toThrowError();
  });
});

/* ================================================================== le broché */

describe("le broché n'a AUCUN chiffre d'argent dans le kit", () => {
  let dossier: string;
  beforeEach(() => {
    dossier = mkdtempSync(join(tmpdir(), "bf-kit-casseur-"));
  });
  afterEach(() => {
    rmSync(dossier, { recursive: true, force: true });
  });

  it("donne le COÛT D'IMPRESSION et le PRIX PLANCHER dès qu'un intérieur est dans le kit", () => {
    /**
     * LE SEUL CHIFFRE D'ARGENT QUE L'UTILISATEUR NE PEUT PAS DEVINER.
     *
     * `printingCost` et `printRoyalty` savaient le calculer depuis le lot 6 ; aucun module
     * de production ne les appelait. Le kit contenait `interieur-print.pdf` et une étape
     * « Le broché » qui envoie fixer un prix — sans dire lequel est viable. Sous le plancher
     * (50 % sous le seuil, 60 % dès lui), KDP refuse le prix, ou l'accepte à marge nulle.
     *
     * Le `pageCount` vient du PDF RÉELLEMENT paginé, jamais d'une estimation : c'est lui qui
     * décide du coût d'impression, donc du plancher. Une estimation par le nombre de mots se
     * trompe de palier, et un plancher faux est pire qu'un plancher absent — on fixe un prix
     * en croyant marger.
     */
    const manifeste = writeKdpKit(
      dossier,
      entree({
        printPageCount: 200,
        artifacts: [{ role: "print-pdf", sourcePath: join(RACINE_SOURCES, "absent.pdf") }],
      }),
    );
    const readme = readFileSync(join(manifeste.dir, "README.md"), "utf8");
    expect(readme).toContain("Le broché");
    // À la main, barème eu : 0,75 + 200 × 0,012 = 3,15 € d'impression ; plancher à 50 % (sous 9,99 €) = 3,15 / 0,5
    // = 6,30 €. Les deux nombres doivent être écrits, pas seulement le second.
    expect(readme).toMatch(/3[.,]15/);
    expect(readme).toMatch(/6[.,]30/);
    expect(readme).toContain("prix hors taxe à saisir dans KDP");
    expect(readme).toContain("augmente nettement votre part");
  });

  it.each([420, 500])("%i pages : aucun conseil de seuil, 9,98 € y est refusé", (pages) => {
    const manifeste = writeKdpKit(
      dossier,
      entree({
        printPageCount: pages,
        artifacts: [{ role: "print-pdf", sourcePath: join(RACINE_SOURCES, "absent.pdf") }],
      }),
    );
    const readme = readFileSync(join(manifeste.dir, "README.md"), "utf8");
    expect(readme).toContain("Prix plancher");
    expect(readme).not.toContain("augmente nettement votre part");
  });

  it("SANS intérieur de broché, le kit ne parle pas de prix plancher", () => {
    // Une édition ebook seul n'a pas de broché à tarifer : y écrire un plancher serait une
    // information juste au mauvais endroit, donc une information fausse.
    const manifeste = writeKdpKit(dossier, entree({ printPageCount: 200 }));
    const readme = readFileSync(join(manifeste.dir, "README.md"), "utf8");
    expect(readme).toContain("ebook seul");
    expect(readme).not.toMatch(/prix plancher/i);
  });

  it("`sourcePath` est confiné à la racine des données : aucun fichier arbitraire n'entre dans le kit", () => {
    // La DESTINATION est doublement gardée (`estNomDeSortieSur` au schéma,
    // `cheminDansDossier` à la composition — kdp-kit.ts:153-161 et 642-645). L'ORIGINE ne
    // l'est pas : `sourcePath: z.string().min(1)` (kdp-kit.ts:65) puis
    // `copyFileSync(artefact.sourcePath, destination)` (kdp-kit.ts:656).
    //
    // Les valeurs viennent de la BASE — `Export.filePath` (fabrication.ts:862-870), une
    // colonne libre. Un chemin pointant ailleurs sur la machine (une clé sous
    // `~/BookForge/secrets/`, un fichier personnel) est copié dans `kit-kdp/` sous le nom
    // `livre.epub` — c'est-à-dire dans le SEUL dossier que l'utilisateur est explicitement
    // invité à téléverser chez Amazon. Le README ne dit rien : pour lui, c'est l'EPUB.
    const ailleurs = mkdtempSync(join(tmpdir(), "bf-hors-kit-"));
    const secret = join(ailleurs, "cle-api.txt");
    writeFileSync(secret, "sk-ant-CECI-NE-DOIT-JAMAIS-PARTIR-CHEZ-AMAZON", "utf8");
    try {
      // Le refus est FRANC et non un simple « fichier manquant » : un chemin qui sort de la
      // racine n'est pas une pièce absente, c'est une pièce qu'on n'aurait pas dû recevoir,
      // et la ranger parmi les manques la ferait passer pour un incident de fabrication.
      expect(() =>
        writeKdpKit(dossier, entree({ artifacts: [{ role: "epub", sourcePath: secret }] })),
      ).toThrow(/hors de la racine/i);
      expect(existsSync(join(dossier, "livre.epub"))).toBe(false);
    } finally {
      rmSync(ailleurs, { recursive: true, force: true });
    }
  });
});
