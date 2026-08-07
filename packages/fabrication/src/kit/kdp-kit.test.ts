/**
 * Le kit KDP empaqueté (docs/13 §3) et son mode d'emploi.
 *
 * Deux zones sont testées durement, pour deux raisons différentes :
 *
 * - **Les redevances** (zone ARGENT, CLAUDE.md) : le kit RECOUPE les prix stockés avec le
 *   calcul refait sur le poids réel du fichier. Un chiffre périmé imprimé dans un document
 *   « prêt à coller » se recopie tel quel dans KDP, et personne ne le rattrape.
 * - **L'écriture sur disque** : elle se fait dans un dossier temporaire, JAMAIS sous la
 *   racine de données réelle. `writeKdpKit` reçoit son répertoire ; il ne le compose pas.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildExportChecklist } from "./checklist.js";
import {
  renderBioAuthorCentralMarkdown,
  renderCitationsMarkdown,
  renderDeclarationIaMarkdown,
  renderMetadonneesMarkdown,
  renderPlanDeLancementMarkdown,
  kdpKitInputSchema,
  verifyPrices,
  writeKdpKit,
  type KdpKitInput,
} from "./kdp-kit.js";

/* ------------------------------------------------------------------ fixtures */

/** 2 Mo pile : 0,12 €/Mo sur fr, 0,15 $/Mo sur com (annexe 99 K.3). */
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

const motsClesAvecStatut = () => [
  ...MOTS_CLES.slice(0, 4).map((phrase) => ({
    status: "attested" as const,
    phrase,
    source: {
      phrase,
      prefix: "intelligence artificielle",
      marketplace: "amazon.fr" as const,
      rank: 3,
      observedAt: "2026-07-30",
    },
  })),
  ...MOTS_CLES.slice(4).map((phrase) => ({
    status: "proposed" as const,
    phrase,
    rationale: "expression du champ sémantique du livre, non observée.",
  })),
];

const kitContrat = (surcharge: Record<string, unknown> = {}) => ({
  descriptionHtml: "<h4>Déployez l'IA</h4><p>Un plan en 12 semaines.</p>",
  keywords: MOTS_CLES,
  categories: [
    "Livres > Entreprise et Bourse > Management",
    "Livres > Informatique > Intelligence artificielle",
    "Books > Business & Money > Management",
  ],
  prices: [
    {
      marketplace: "fr" as const,
      listPrice: 9.99,
      currency: "EUR",
      royaltyRate: 0.7 as const,
      deliveryCost: 0.24,
      netRoyalty: 6.83,
    },
  ],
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

const planZ6 = () => ({
  days: Array.from({ length: 7 }, (_, index) => ({
    day: index + 1,
    goal: `Objectif du jour ${index + 1}`,
    actions: [`Action ${index + 1}`],
  })),
  prices: [
    {
      marketplace: "amazon.fr" as const,
      currency: "EUR",
      launchPrice: 2.99,
      regularPrice: 9.99,
      switchOnDay: 5,
    },
  ],
  reviewRequestEmail: { subject: "Un mot sur le livre ?", body: "Bonjour…" },
  socialPosts: [
    { network: "linkedin" as const, body: "Le livre est sorti.", charCount: 20, day: 1 },
  ],
  adsSeed: [{ phrase: MOTS_CLES[0]!, status: "attested" as const, matchType: "exact" as const }],
  caveats: ["Un calendrier n'est pas une prévision de ventes."],
});

const pageZ7 = (nom = "Claire Vasseur") => ({
  authorName: nom,
  bioLong: "Claire Vasseur accompagne des équipes sur des projets d'IA appliquée.",
  bioLongCharCount: 68,
  bioShort: "Claire Vasseur, praticienne de l'IA appliquée.",
  bioShortCharCount: 45,
  claims: [{ claim: "accompagne des équipes", sourceField: "background" }],
  omitted: ["diplôme non fourni par la fiche persona"],
});

const citationsZ5 = () => ({
  quotes: Array.from({ length: 20 }, (_, index) => {
    const retenue = index < 10;
    return {
      text: `Phrase brute numéro ${index + 1} du manuscrit.`,
      sourceLocation: `chapitre ${index + 1}`,
      standalone: `Phrase autonome numéro ${index + 1}.`,
      charCount: 30,
      selected: retenue,
      highlightability: 8,
      ...(retenue ? { placement: `fin du chapitre ${index + 1}` } : {}),
    };
  }),
});

const entree = (surcharge: Partial<KdpKitInput> = {}): KdpKitInput => ({
  book: {
    title: "Déployer l'IA sans y laisser son équipe",
    subtitle: "Un plan en 12 semaines",
    author: "Claire Vasseur",
    publisher: "SAS AXION-IA",
    language: "fr",
    editionLabel: "1.0",
    publishedDate: "2026-08-04",
    campaignCode: "abcdefghjk",
  },
  kit: kitContrat(),
  keywords: motsClesAvecStatut(),
  epubSizeBytes: DEUX_MO,
  sourceRoot: tmpdir(),
  launchPlan: planZ6(),
  authorPage: pageZ7(),
  quotes: citationsZ5(),
  checklist: buildExportChecklist({
    epub: { epubcheck: { errors: 0, warnings: 1 }, sizeBytes: DEUX_MO, accessibility: true },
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
  ...surcharge,
});

const parse = (surcharge: Partial<KdpKitInput> = {}) => kdpKitInputSchema.parse(entree(surcharge));

/* ------------------------------------------------------- la frontière d'entrée */

describe("kdpKitInputSchema — ce que le kit refuse d'empaqueter", () => {
  it("accepte l'entrée complète", () => {
    expect(() => parse()).not.toThrow();
  });

  it("REFUSE deux listes de mots-clés qui divergent — le kit dirait deux choses", () => {
    const divergent = entree();
    divergent.kit = kitContrat({ keywords: [...MOTS_CLES.slice(0, 6), "un mot-clé fantôme"] });
    expect(() => kdpKitInputSchema.parse(divergent)).toThrow(/divergent/);
  });

  it("accepte un contrat sans mots-clés statués : le statut est alors « inconnu », pas inventé", () => {
    const sansStatut = entree({ keywords: [] });
    expect(() => kdpKitInputSchema.parse(sansStatut)).not.toThrow();
    expect(renderMetadonneesMarkdown(kdpKitInputSchema.parse(sansStatut))).toContain(
      "statut inconnu",
    );
  });

  it("REFUSE une capture sans nom de fichier — elles s'écraseraient l'une l'autre", () => {
    expect(() =>
      kdpKitInputSchema.parse(
        entree({
          artifacts: [
            { role: "capture", sourcePath: "/a/page1.png" },
            { role: "capture", sourcePath: "/b/page2.png" },
          ],
        }),
      ),
    ).toThrow(/fileName/);
  });

  it("REFUSE une clé inconnue : un réglage que le kit ignorerait en silence", () => {
    expect(() =>
      kdpKitInputSchema.parse({ ...entree(), couleurDeLaCouverture: "bleu" } as never),
    ).toThrow();
  });
});

/* -------------------------------------------------------------- zone ARGENT */

describe("verifyPrices — le recoupement des redevances (zone ARGENT)", () => {
  it("recalcule la livraison et la redevance sur le poids RÉEL du fichier", () => {
    const [prix] = verifyPrices(kdpKitInputSchema.parse(entree()).kit, DEUX_MO);
    expect(prix?.deliveryCost).toBeCloseTo(0.24, 2);
    expect(prix?.netRoyalty).toBeCloseTo(6.83, 2);
    expect(prix?.plan).toBe(70);
  });

  it("LÈVE si la redevance stockée ne retombe pas sur le recalcul", () => {
    const perime = kdpKitInputSchema.parse(
      entree({ kit: kitContrat({ prices: [{ ...kitContrat().prices[0]!, netRoyalty: 6.99 }] }) }),
    );
    expect(() => verifyPrices(perime.kit, DEUX_MO)).toThrow(/périmée/);
  });

  it("un fichier deux fois plus lourd fait chuter la redevance : le kit REFUSE", () => {
    const kit = kdpKitInputSchema.parse(entree()).kit;
    // 4 Mo : la livraison passe de 0,24 à 0,48 € et la redevance de 6,83 à 6,66.
    expect(() => verifyPrices(kit, 4 * 1024 * 1024)).toThrow(/Redevance nette périmée/);
  });

  it("LÈVE aussi sur le seul coût de livraison, même quand la redevance retombe juste", () => {
    // Redevance correcte pour 4 Mo, livraison restée à la valeur des 2 Mo : c'est le
    // symptôme d'une grille recalculée à moitié.
    const boiteux = kdpKitInputSchema.parse(
      entree({
        kit: kitContrat({
          prices: [{ ...kitContrat().prices[0]!, deliveryCost: 0.24, netRoyalty: 6.66 }],
        }),
      }),
    );
    expect(() => verifyPrices(boiteux.kit, 4 * 1024 * 1024)).toThrow(/livraison périmé/);
  });

  it("REFUSE un prix hors fourchette 70 % — et le refus est désormais À LA FRONTIÈRE", () => {
    /**
     * Ce test assertait que `verifyPrices` lève. Le lot 10 a fait descendre la règle d'un
     * étage : `kdpPriceSchema` refuse maintenant un plan 70 % hors fourchette, donc rien
     * d'invalide n'atteint plus le calcul. Le contrat est le même — « jamais un chiffre
     * calculé sur un plan inéligible » — mais il est tenu plus tôt, et il l'est aussi pour
     * tout ce qui ÉCRIT `Edition.kdpKit` sans passer par le kit.
     */
    const horsBande = entree({
      kit: kitContrat({
        prices: [{ ...kitContrat().prices[0]!, listPrice: 14.99, netRoyalty: 10.32 }],
      }),
    });
    expect(() => kdpKitInputSchema.parse(horsBande)).toThrow(/70 %/);
  });

  it("un kit sans prix décidé ne calcule rien et ne lève pas", () => {
    const sansPrix = kdpKitInputSchema.parse(entree({ kit: kitContrat({ prices: [] }) }));
    expect(verifyPrices(sansPrix.kit, DEUX_MO)).toEqual([]);
    expect(renderMetadonneesMarkdown(sansPrix)).toContain("aucun prix décidé");
  });
});

/* ----------------------------------------------------------------- les rendus */

describe("renderMetadonneesMarkdown — ce qui se colle dans les champs KDP", () => {
  const rendu = renderMetadonneesMarkdown(parse());

  it("porte les sept mots-clés AVEC leur statut et la preuve des attestés (docs/07 §4 bis)", () => {
    expect(rendu).toContain("**attesté**");
    expect(rendu).toContain("préfixe « intelligence artificielle »");
    expect(rendu).toContain("observé le 2026-07-30");
    expect(rendu).toContain("**proposé**");
    for (const mot of MOTS_CLES) expect(rendu).toContain(mot);
  });

  it("recopie la description HTML telle quelle — jamais reformulée", () => {
    expect(rendu).toContain("<h4>Déployez l'IA</h4>");
  });

  it("affiche la redevance NETTE par marché, pas seulement le prix", () => {
    expect(rendu).toContain("6.83 EUR");
    expect(rendu).toContain("0.24");
  });

  it("rappelle la contrainte d'identité du nom d'auteur (docs/13 §3 ter)", () => {
    expect(rendu).toContain("caractère pour caractère");
  });

  it("porte le code de campagne du QR — « le code figure dans le kit KDP » (docs/09 §6)", () => {
    expect(rendu).toContain("abcdefghjk");
  });

  it("dit que le GPSR est NON RENSEIGNÉ quand il l'est", () => {
    const sansGpsr = kitContrat();
    delete (sansGpsr as Record<string, unknown>).gpsrResponsible;
    expect(renderMetadonneesMarkdown(parse({ kit: sansGpsr }))).toContain("NON RENSEIGNÉ");
  });
});

describe("renderDeclarationIaMarkdown — annexe 99 K.1", () => {
  it("rend les trois cases distinctes de la soumission", () => {
    const rendu = renderDeclarationIaMarkdown(parse().kit);
    expect(rendu).toContain("Texte généré par IA");
    expect(rendu).toContain("Images générées par IA");
    expect(rendu).toContain("Traduction générée par IA");
    expect(rendu).toContain("**IA — à déclarer**");
  });

  it("porte la formulation exacte proposée à la soumission", () => {
    expect(renderDeclarationIaMarkdown(parse().kit)).toContain("supervision éditoriale humaine");
  });
});

describe("renderPlanDeLancementMarkdown — Z6 atteint enfin l'utilisateur (D-014)", () => {
  it("déroule les 7 jours, les prix, l'e-mail, les posts et l'amorce Ads", () => {
    const rendu = renderPlanDeLancementMarkdown(parse());
    for (let jour = 1; jour <= 7; jour += 1) expect(rendu).toContain(`### Jour ${jour}`);
    expect(rendu).toContain("Un mot sur le livre ?");
    expect(rendu).toContain("linkedin");
    expect(rendu).toContain("**attested**");
    expect(rendu).toContain("Ce que ce plan ne garantit pas");
  });

  it("DIT que le plan n'a pas été produit plutôt que de livrer un fichier vide", () => {
    const sansPlan = entree();
    delete sansPlan.launchPlan;
    expect(renderPlanDeLancementMarkdown(kdpKitInputSchema.parse(sansPlan))).toContain(
      "NON PRODUIT",
    );
  });
});

describe("renderBioAuthorCentralMarkdown — la contrainte d'identité, vérifiée", () => {
  it("ALERTE quand le nom de Z7 diffère de celui du livre (docs/13 §3 ter)", () => {
    const rendu = renderBioAuthorCentralMarkdown(parse({ authorPage: pageZ7("Claire Vasseure") }));
    expect(rendu).toContain("diffère de celui du livre");
    expect(rendu).toContain("caractère pour caractère");
  });

  it("n'alerte pas quand les deux noms sont identiques", () => {
    expect(renderBioAuthorCentralMarkdown(parse())).not.toContain("diffère de celui du livre");
  });

  it("affiche ce que la bio a REFUSÉ d'affirmer faute de source (N.14)", () => {
    expect(renderBioAuthorCentralMarkdown(parse())).toContain("diplôme non fourni");
  });
});

describe("renderCitationsMarkdown — les 20 phrases, les 10 retenues signalées", () => {
  const rendu = renderCitationsMarkdown(parse());

  it("liste les vingt candidates", () => {
    expect(rendu).toContain("20. ");
    expect(rendu).toContain("Phrase autonome numéro 20.");
  });

  it("signale exactement dix retenues", () => {
    expect(rendu.match(/\*\*\[retenue\]\*\*/g)).toHaveLength(10);
  });
});

/* --------------------------------------------------------------- l'écriture */

describe("writeKdpKit — dans un dossier TEMPORAIRE, jamais sous la racine de données", () => {
  let racine = "";
  let sources = "";

  beforeEach(() => {
    racine = mkdtempSync(join(tmpdir(), "bookforge-kit-"));
    sources = join(racine, "sources");
    mkdirSync(sources, { recursive: true });
    writeFileSync(join(sources, "livre.epub"), "PK-faux-epub");
    writeFileSync(join(sources, "couverture.jpg"), "jpg");
    writeFileSync(join(sources, "page-01.png"), "png");
  });
  afterEach(() => rmSync(racine, { recursive: true, force: true }));

  const kit = () => join(racine, "kit-kdp");
  const lire = (nom: string): string => readFileSync(join(kit(), nom), "utf8");

  it("écrit les huit documents du kit", () => {
    const manifeste = writeKdpKit(kit(), entree());
    for (const nom of [
      "README.md",
      "metadonnees.md",
      "declaration-ia.md",
      "checklist-publication.md",
      "plan-de-lancement.md",
      "bio-author-central.md",
      "citations.md",
      join("contenu-a-plus", "blocs.md"),
    ]) {
      expect(manifeste.files).toContain(join(kit(), nom));
      expect(lire(nom).length).toBeGreaterThan(50);
    }
  });

  it("COPIE les pièces fabriquées sous leur nom stable, sans les régénérer", () => {
    writeKdpKit(kit(), {
      ...entree(),
      artifacts: [
        { role: "epub", sourcePath: join(sources, "livre.epub") },
        { role: "cover-ebook", sourcePath: join(sources, "couverture.jpg") },
        { role: "capture", sourcePath: join(sources, "page-01.png"), fileName: "page-01.png" },
      ],
    });
    expect(lire("livre.epub")).toBe("PK-faux-epub");
    expect(lire("couverture-ebook.jpg")).toBe("jpg");
    expect(lire(join("captures", "page-01.png"))).toBe("png");
  });

  it("ÉCRIT ce qui manque dans le README plutôt que de livrer un dossier amputé (D-014)", () => {
    const manifeste = writeKdpKit(kit(), entree());
    expect(manifeste.missing.map((manque) => manque.what)).toContain("l'EPUB final (`livre.epub`)");
    const readme = lire("README.md");
    expect(readme).toContain("Ce que ce kit ne contient PAS");
    expect(readme).toContain("aucun EPUB fabriqué");
  });

  it("signale une pièce dont le fichier source a disparu, sans faire échouer le kit", () => {
    const manifeste = writeKdpKit(kit(), {
      ...entree(),
      artifacts: [{ role: "epub", sourcePath: join(sources, "absent.epub") }],
    });
    expect(manifeste.missing.some((manque) => manque.why.includes("introuvable"))).toBe(true);
    expect(lire("metadonnees.md")).toContain("Métadonnées KDP");
  });

  it("le README donne l'ORDRE des onglets KDP et nomme les fichiers à téléverser", () => {
    writeKdpKit(kit(), {
      ...entree(),
      artifacts: [
        { role: "epub", sourcePath: join(sources, "livre.epub") },
        { role: "cover-ebook", sourcePath: join(sources, "couverture.jpg") },
      ],
    });
    const readme = lire("README.md");
    expect(readme.indexOf("Détails du livre")).toBeLessThan(readme.indexOf("Contenu du livre"));
    expect(readme.indexOf("Contenu du livre")).toBeLessThan(readme.indexOf("Droits et prix"));
    expect(readme).toContain("`livre.epub`");
    expect(readme).toContain("`couverture-ebook.jpg`");
  });

  it("le README rappelle les étapes de MISE À JOUR Amazon (docs/15 §2)", () => {
    writeKdpKit(kit(), entree());
    const readme = lire("README.md");
    expect(readme).toContain("Mettre à jour une édition");
    expect(readme).toContain("Modifier le contenu du livre");
    // Les deux points de docs/15 §2, mot pour mot dans l'esprit.
    expect(readme).toMatch(/mises à jour ne comptent PAS dans la limite des 3 nouveaux titres/);
    expect(readme).toContain("numéro de version");
    expect(readme).toContain("L'ASIN ne change pas");
  });

  it("le README renvoie à la saisie de l'ASIN, sans quoi le paquet web reste incomplet", () => {
    writeKdpKit(kit(), entree());
    expect(lire("README.md")).toContain("paquet web");
    expect(lire("README.md")).toContain("incomplet");
  });

  it("n'annonce PAS de section broché quand l'édition est ebook seul", () => {
    writeKdpKit(kit(), entree());
    expect(lire("README.md")).toContain("cette édition est ebook seul");
  });

  it("la checklist écrite est celle des données, cases comprises", () => {
    writeKdpKit(kit(), entree());
    const checklist = lire("checklist-publication.md");
    expect(checklist).toContain("[x] EPUB : zéro erreur epubcheck");
    expect(checklist).toContain("à faire à la main");
  });

  /* ------------------------------------------------- la traversée de chemin */

  describe("un `fileName` ne sort JAMAIS du kit", () => {
    /**
     * `join(targetDir, nom)` résout les `..` sans se plaindre : un nom de fichier remontant
     * d'un cran écrivait À CÔTÉ du kit, et le manifeste annonçait le chemin échappé comme
     * faisant partie du kit. L'évasion testée reste dans le dossier temporaire — on ne
     * démontre pas une écriture hors racine en l'exécutant réellement.
     */
    it("REFUSE un `fileName` qui remonte d'un dossier, et n'écrit rien à côté du kit", () => {
      expect(() =>
        writeKdpKit(
          kit(),
          entree({
            artifacts: [
              {
                role: "epub",
                sourcePath: join(sources, "livre.epub"),
                fileName: "../evade.epub",
              },
            ],
          }),
        ),
      ).toThrow(/hors du kit/i);
      expect(existsSync(join(racine, "evade.epub"))).toBe(false);
    });

    it("REFUSE une capture dont le nom remonte hors du sous-dossier `captures`", () => {
      expect(() =>
        writeKdpKit(
          kit(),
          entree({
            artifacts: [
              {
                role: "capture",
                sourcePath: join(sources, "page-01.png"),
                fileName: "../evade.png",
              },
            ],
          }),
        ),
      ).toThrow(/hors du kit/i);
      expect(existsSync(join(kit(), "evade.png"))).toBe(false);
    });

    it("REFUSE un `fileName` absolu, qui ignorerait le dossier du kit tout entier", () => {
      const absolu = join(racine, "absolu.epub");
      expect(() =>
        writeKdpKit(
          kit(),
          entree({
            artifacts: [
              { role: "epub", sourcePath: join(sources, "livre.epub"), fileName: absolu },
            ],
          }),
        ),
      ).toThrow(/hors du kit/i);
      expect(existsSync(absolu)).toBe(false);
    });
  });

  /* --------------------------------------------------- la RÉGÉNÉRATION */

  describe("une régénération ne laisse aucun fichier de l'édition précédente", () => {
    /**
     * Le cycle normal réécrit dans LE MÊME dossier (docs/15 §2 : une mise à jour ne crée pas
     * un nouveau titre). Un `beforeEach` qui recrée le dossier à chaque test masque
     * exactement ce cas : les deux écritures doivent avoir lieu dans le même test.
     */
    it("retire le `livre.epub` périmé quand la nouvelle édition n'en fabrique pas", () => {
      writeKdpKit(kit(), {
        ...entree(),
        artifacts: [{ role: "epub", sourcePath: join(sources, "livre.epub") }],
      });
      expect(lire("livre.epub")).toBe("PK-faux-epub");

      const manifeste = writeKdpKit(kit(), entree());
      // Le README dit « aucun EPUB fabriqué » : le fichier ne doit pas le contredire, c'est
      // celui qu'on téléverse chez Amazon.
      expect(lire("README.md")).toContain("aucun EPUB fabriqué");
      expect(existsSync(join(kit(), "livre.epub"))).toBe(false);
      expect(manifeste.files).not.toContain(join(kit(), "livre.epub"));
    });

    it("retire aussi les captures et la couverture de l'édition précédente", () => {
      writeKdpKit(kit(), {
        ...entree(),
        artifacts: [
          { role: "cover-ebook", sourcePath: join(sources, "couverture.jpg") },
          { role: "capture", sourcePath: join(sources, "page-01.png"), fileName: "page-01.png" },
        ],
      });
      expect(existsSync(join(kit(), "captures", "page-01.png"))).toBe(true);

      writeKdpKit(kit(), entree());
      expect(existsSync(join(kit(), "captures", "page-01.png"))).toBe(false);
      expect(existsSync(join(kit(), "couverture-ebook.jpg"))).toBe(false);
    });
  });

  /* ------------------------------------- un bilan de checklist qui ment */

  it("le README ne relaie PAS un `publishable` forgé qui contredit les lignes", () => {
    const saine = entree().checklist;
    const menteuse = {
      ...saine,
      items: saine.items.map((item) =>
        item.key === "epubcheck"
          ? { ...item, status: "failed" as const, detail: "9 erreur(s)." }
          : item,
      ),
      // Le bilan reste celui de la checklist SAINE : c'est la contradiction.
      publishable: true,
      blockingFailures: [],
    };
    writeKdpKit(kit(), entree({ checklist: menteuse }));
    const readme = lire("README.md");
    expect(readme).not.toContain("Tous les contrôles bloquants ont tourné et sont verts");
    expect(readme).toContain("L'outil n'a PAS validé la publication");
  });
});
