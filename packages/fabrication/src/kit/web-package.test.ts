/**
 * Le paquet web (docs/13 §3 bis) — « le piège d'ordonnancement, à ne pas rater ».
 *
 * Le cœur de ce fichier de test est le cas NORMAL de la fabrication : l'ASIN n'existe pas
 * encore. Il faut que le paquet sorte quand même, qu'il sorte avec des champs VIDES (et non
 * devinés), et qu'il dise à voix haute qu'il est incomplet. Un paquet qui se déclarerait
 * complet sans ASIN produirait une page produit dont le bouton d'achat ne mène nulle part —
 * « une vente perdue qu'aucun test automatique ne détectera » (docs/15 §2 bis). Celui-ci la
 * détecte.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildJsonLdBook,
  buildWebMetadata,
  excerptToPlainText,
  webMetadataSchema,
  webPackageInputSchema,
  webSlug,
  writeWebPackage,
  type JacketResizer,
  type WebPackageInput,
} from "./web-package.js";

/* ------------------------------------------------------------------ fixtures */

const ASIN = "B0ABCDEFGH";
const URL_AMAZON = "https://www.amazon.fr/dp/B0ABCDEFGH";

const entree = (surcharge: Partial<WebPackageInput> = {}): WebPackageInput => ({
  siteBaseUrl: "https://axion-ia.com",
  book: {
    title: "Déployer l'IA sans y laisser son équipe",
    subtitle: "Un plan en 12 semaines",
    language: "fr",
    editionLabel: "1.0",
    publishedDate: "2026-08-04",
    publisher: "SAS AXION-IA",
  },
  author: { name: "Claire Vasseur" },
  hook: "Un plan de douze semaines pour déployer l'IA sans casser l'équipe.",
  longSummary: "Ce livre déroule un plan en douze semaines, semaine par semaine.",
  authorBio: "Claire Vasseur accompagne des équipes sur des projets d'IA appliquée.",
  excerpts: {
    preamble: "Ce livre existe parce que trop d'équipes ont été cassées par un outil.",
    essential: "L'essentiel tient en trois gestes.",
  },
  categories: ["Livres > Entreprise et Bourse > Management"],
  keywords: [
    {
      status: "attested",
      phrase: "intelligence artificielle entreprise",
      source: {
        phrase: "intelligence artificielle entreprise",
        prefix: "intelligence",
        marketplace: "amazon.fr",
        observedAt: "2026-07-30",
      },
    },
    { status: "proposed", phrase: "management IA", rationale: "champ sémantique du livre." },
  ],
  campaignCode: "abcdefghjk",
  ...surcharge,
});

const publie = (): WebPackageInput =>
  entree({ publication: { asin: ASIN, amazonUrl: URL_AMAZON, printIsbn: "978-2-1234-5680-3" } });

/* ---------------------------------------------------------------- les slugs */

describe("webSlug — l'ancre stable des URL d'auteur et de livre", () => {
  it("retire accents, casse et ponctuation", () => {
    expect(webSlug("Claire Vasseur")).toBe("claire-vasseur");
    expect(webSlug("Déployer l'IA !")).toBe("deployer-l-ia");
  });

  it("refuse une chaîne dont on ne peut rien tirer — un `@id` vide casserait le rapprochement", () => {
    expect(() => webSlug("上海")).toThrow(/slug/);
  });
});

/* -------------------------------------------------- le piège d'ordonnancement */

describe("buildWebMetadata — l'ASIN n'existe pas à la fabrication (docs/13 §3 bis)", () => {
  const metadata = buildWebMetadata(entree());

  it("sort avec les champs Amazon VIDES — `null`, jamais une chaîne vide ni une URL devinée", () => {
    expect(metadata.asin).toBeNull();
    expect(metadata.amazonUrl).toBeNull();
    expect(metadata.printIsbn).toBeNull();
  });

  it("se déclare INCOMPLET et dit pourquoi, en français", () => {
    expect(metadata.complete).toBe(false);
    expect(metadata.incompleteReasons.join(" ")).toContain("ASIN inconnu");
    expect(metadata.incompleteReasons.join(" ")).toContain("bouton d'achat");
  });

  it("n'invente NI `offers` NI `identifier` dans le JSON-LD tant que rien n'est revenu", () => {
    expect(metadata.jsonLd.offers).toBeUndefined();
    expect(metadata.jsonLd.identifier).toBeUndefined();
  });

  it("devient complet, avec son `offers`, une fois l'ASIN et l'URL saisis", () => {
    const apres = buildWebMetadata(publie());
    expect(apres.complete).toBe(true);
    expect(apres.incompleteReasons).toEqual([]);
    expect(apres.asin).toBe(ASIN);
    expect(apres.jsonLd.offers?.url).toBe(URL_AMAZON);
    expect(apres.jsonLd.identifier?.[0]?.value).toBe(ASIN);
    // L'ISBN saisi avec des tirets est normalisé par le schéma partagé, clé vérifiée.
    expect(apres.jsonLd.isbn).toBe("9782123456803");
  });

  it("reste INCOMPLET si les extraits citables manquent — une vignette n'est pas du contenu", () => {
    const sansExtraits = buildWebMetadata({ ...publie(), excerpts: {} });
    expect(sansExtraits.complete).toBe(false);
    expect(sansExtraits.incompleteReasons.join(" ")).toContain("Aucun extrait citable");
  });

  it("le schéma REFUSE un paquet déclaré complet sans ASIN", () => {
    const menteur = { ...buildWebMetadata(publie()), asin: null };
    expect(() => webMetadataSchema.parse(menteur)).toThrow(/bouton d'achat/);
  });

  it("le schéma REFUSE un paquet incomplet sans motif", () => {
    const muet = { ...buildWebMetadata(entree()), incompleteReasons: [] };
    expect(() => webMetadataSchema.parse(muet)).toThrow(/motif/);
  });
});

/* -------------------------------------------------------- l'identité d'auteur */

describe("buildJsonLdBook — un `Book` lié à un `Person` STABLE (docs/13 §3 ter)", () => {
  const jsonLd = buildJsonLdBook(webPackageInputSchema.parse(entree()));

  it("porte le contexte et le type attendus par les moteurs", () => {
    expect(jsonLd["@context"]).toBe("https://schema.org");
    expect(jsonLd["@type"]).toBe("Book");
  });

  it("donne à l'auteur un `@id` qui ne contient PAS le livre", () => {
    expect(jsonLd.author["@id"]).toBe("https://axion-ia.com/auteurs/claire-vasseur#person");
    expect(jsonLd.author["@id"]).not.toContain("deployer");
  });

  it("le MÊME auteur garde le MÊME `@id` d'un livre à l'autre — c'est tout l'enjeu", () => {
    const autreLivre = buildJsonLdBook(
      webPackageInputSchema.parse(
        entree({
          book: {
            title: "Un tout autre titre",
            language: "fr",
            editionLabel: "1.0",
            publishedDate: "2026-09-01",
            publisher: "SAS AXION-IA",
          },
        }),
      ),
    );
    expect(autreLivre.author["@id"]).toBe(jsonLd.author["@id"]);
    expect(autreLivre["@id"]).not.toBe(jsonLd["@id"]);
  });

  it("recopie le nom d'auteur SANS le retoucher — caractère pour caractère", () => {
    const accentue = buildJsonLdBook(
      webPackageInputSchema.parse(entree({ author: { name: "Éloïse Nguyễn" } })),
    );
    expect(accentue.author.name).toBe("Éloïse Nguyễn");
  });

  it("accepte un slug de persona imposé — celui de `AuthorPersona`, qui ne bouge pas", () => {
    const impose = buildJsonLdBook(
      webPackageInputSchema.parse(entree({ author: { name: "Claire Vasseur", slug: "cv-2024" } })),
    );
    expect(impose.author["@id"]).toBe("https://axion-ia.com/auteurs/cv-2024#person");
  });

  /**
   * D-158. Le `@id` dérivé produisait `{site}/auteurs/{slug}` — une convention que le site
   * n'applique pas : sa fiche fondateur vit sous `/fr/equipe/{slug}`. Le livre déclarait donc
   * un `Person` dont l'URL ne résolvait sur rien, impossible à fusionner avec celui du site.
   * Deux identifiants pour une personne ne s'additionnent pas, ils se divisent.
   */
  it("une page d'autorité déclarée l'emporte sur le slug dérivé (D-158)", () => {
    const aligne = buildJsonLdBook(
      webPackageInputSchema.parse(
        entree({
          author: {
            name: "Williams Jullin",
            pageUrl: "https://axion-ia.com/fr/equipe/williams",
          },
        }),
      ),
    );
    expect(aligne.author["@id"]).toBe("https://axion-ia.com/fr/equipe/williams#person");
    expect(aligne.author.url).toBe("https://axion-ia.com/fr/equipe/williams");
    expect(aligne.author["@id"]).not.toContain("/auteurs/");
  });

  it("la page déclarée l'emporte MÊME quand un slug est fourni — sinon le réglage ne règle rien", () => {
    const aligne = buildJsonLdBook(
      webPackageInputSchema.parse(
        entree({
          author: {
            name: "Williams Jullin",
            slug: "williams-jullin",
            pageUrl: "https://axion-ia.com/fr/equipe/williams",
          },
        }),
      ),
    );
    expect(aligne.author["@id"]).toBe("https://axion-ia.com/fr/equipe/williams#person");
  });

  /**
   * `…/williams` et `…/williams/` sont la même page pour un humain et DEUX entités pour un
   * moteur. La barre finale est donc ôtée à la source, pas laissée à la vigilance de qui
   * remplit le champ.
   */
  it("ôte la barre finale de la page déclarée — deux `@id` pour une page est le défaut qu'on corrige", () => {
    const avecBarre = buildJsonLdBook(
      webPackageInputSchema.parse(
        entree({
          author: { name: "Williams Jullin", pageUrl: "https://axion-ia.com/fr/equipe/williams/" },
        }),
      ),
    );
    expect(avecBarre.author["@id"]).toBe("https://axion-ia.com/fr/equipe/williams#person");
  });

  it("reprend les profils publics en `sameAs`, et les omet quand il n'y en a pas", () => {
    const avecProfils = buildJsonLdBook(
      webPackageInputSchema.parse(
        entree({
          author: {
            name: "Williams Jullin",
            pageUrl: "https://axion-ia.com/fr/equipe/williams",
            sameAs: ["https://www.linkedin.com/in/williamsjullin/"],
          },
        }),
      ),
    );
    expect(avecProfils.author.sameAs).toEqual(["https://www.linkedin.com/in/williamsjullin/"]);
    // Un `sameAs: []` AFFIRMERAIT « aucun profil public ». L'absence n'affirme rien.
    expect(jsonLd.author).not.toHaveProperty("sameAs");
  });

  it("`metadonnees.json` porte le MÊME `authorId` que le JSON-LD — sinon la page et le balisage divergent", () => {
    const saisie = entree({
      author: { name: "Williams Jullin", pageUrl: "https://axion-ia.com/fr/equipe/williams" },
    });
    expect(buildWebMetadata(saisie).authorId).toBe(
      buildJsonLdBook(webPackageInputSchema.parse(saisie)).author["@id"],
    );
  });

  it("décrit le livre : édition, langue, date, éditeur, sous-titre", () => {
    expect(jsonLd.bookEdition).toBe("1.0");
    expect(jsonLd.inLanguage).toBe("fr");
    expect(jsonLd.datePublished).toBe("2026-08-04");
    expect(jsonLd.publisher.name).toBe("SAS AXION-IA");
    expect(jsonLd.alternativeHeadline).toBe("Un plan en 12 semaines");
  });
});

/* ------------------------------------------------------------- les extraits */

describe("excerptToPlainText — le texte publié, pas le pivot", () => {
  it("retire les balises de bloc et rend des paragraphes", () => {
    const texte = excerptToPlainText("Avant.\n{{aretenir}}\nUn point clé.\n{{/aretenir}}\nAprès.");
    expect(texte).not.toContain("{{");
    expect(texte).toContain("Un point clé.");
    expect(texte).toContain("Avant.");
    expect(texte).toContain("Après.");
  });

  it("CONSERVE le terme d'un `{{lexique:…}}` — sinon un mot disparaîtrait de la page", () => {
    expect(excerptToPlainText("Le {{lexique:quota}} est limité.")).toBe("Le quota est limité.");
  });

  it("retire le visuel : une figure du livre n'est pas republiée", () => {
    expect(excerptToPlainText("Texte.\n{{fig:schema-1}}\nSuite.")).not.toContain("schema-1");
  });

  it("refuse un pivot mal formé plutôt que de publier une balise en clair", () => {
    expect(() => excerptToPlainText("{{aretenir}} jamais refermé")).toThrow();
  });
});

/* ------------------------------------------------------------------ écriture */

describe("writeWebPackage — dossier TEMPORAIRE, jamais la racine de données", () => {
  let racine = "";
  let sources = "";

  beforeEach(() => {
    racine = mkdtempSync(join(tmpdir(), "bookforge-web-"));
    sources = join(racine, "sources");
    mkdirSync(sources, { recursive: true });
    writeFileSync(join(sources, "couverture-ebook.jpg"), "jpg-du-kit");
    writeFileSync(join(sources, "full-wrap.pdf"), "pdf");
  });
  afterEach(() => rmSync(racine, { recursive: true, force: true }));

  const paquet = () => join(racine, "paquet-web");
  const lire = (nom: string): string => readFileSync(join(paquet(), nom), "utf8");

  /** Les six jaquettes attendues, nommées une seule fois (docs/13 §3 bis). */
  const JAQUETTES = [
    "jaquette-vignette.webp",
    "jaquette-vignette.avif",
    "jaquette-carte.webp",
    "jaquette-carte.avif",
    "jaquette-produit.webp",
    "jaquette-produit.avif",
  ];

  const resizeFactice: JacketResizer = async (_source, width, format) =>
    Buffer.from(`${format}-${width}`);

  /** Tout ce qu'une édition complète fournit : couverture, full-wrap, redimensionneur. */
  const actifs = () => ({
    coverEbookJpgPath: join(sources, "couverture-ebook.jpg"),
    fullWrapPdfPath: join(sources, "full-wrap.pdf"),
    resizeJacket: resizeFactice,
  });

  it("écrit textes, extraits, citations et métadonnées", async () => {
    const manifeste = await writeWebPackage(paquet(), entree());
    for (const nom of [
      "textes.md",
      "citations.md",
      "extrait-preambule.md",
      "extrait-essentiel.md",
      "metadonnees.json",
    ]) {
      expect(manifeste.files).toContain(join(paquet(), nom));
    }
  });

  it("`metadonnees.json` se relit par son schéma — pas un JSON écrit à la main", async () => {
    await writeWebPackage(paquet(), entree());
    const relu = webMetadataSchema.parse(JSON.parse(lire("metadonnees.json")));
    expect(relu.asin).toBeNull();
    expect(relu.keywords).toEqual([
      { phrase: "intelligence artificielle entreprise", status: "attested" },
      { phrase: "management IA", status: "proposed" },
    ]);
    expect(relu.campaignCode).toBe("abcdefghjk");
  });

  it("écrit `INCOMPLET.md` tant que l'ASIN manque — visible plutôt que silencieux", async () => {
    const manifeste = await writeWebPackage(paquet(), entree());
    expect(manifeste.complete).toBe(false);
    expect(existsSync(join(paquet(), "INCOMPLET.md"))).toBe(true);
    const alerte = lire("INCOMPLET.md");
    expect(alerte).toContain("ne pas mettre la page en ligne");
    expect(alerte).toContain("écran « Publication »");
    // Le QR imprimé n'est PAS concerné : il pointe vers une URL de campagne (docs/09 §6).
    expect(alerte).toContain("jamais vers Amazon");
  });

  it("n'écrit PAS `INCOMPLET.md` une fois le retour de publication saisi", async () => {
    const manifeste = await writeWebPackage(paquet(), publie(), actifs());
    expect(manifeste.complete).toBe(true);
    expect(existsSync(join(paquet(), "INCOMPLET.md"))).toBe(false);
  });

  /**
   * Le cycle réel : le paquet sort incomplet, l'humain publie, saisit l'ASIN, et la
   * régénération réécrit DANS LE MÊME DOSSIER. Des deux fichiers contradictoires qui
   * cohabitaient, c'est celui en majuscules que l'humain croyait.
   */
  it("la RÉGÉNÉRATION après saisie de l'ASIN fait disparaître `INCOMPLET.md`", async () => {
    await writeWebPackage(paquet(), entree(), actifs());
    expect(existsSync(join(paquet(), "INCOMPLET.md"))).toBe(true);

    const manifeste = await writeWebPackage(paquet(), publie(), actifs());
    expect(manifeste.complete).toBe(true);
    expect(existsSync(join(paquet(), "INCOMPLET.md"))).toBe(false);
    // Et `metadonnees.json` sur le disque dit la même chose que le manifeste.
    expect(JSON.parse(lire("metadonnees.json")).complete).toBe(true);
  });

  it("une jaquette périmée disparaît quand la régénération n'en produit plus", async () => {
    await writeWebPackage(paquet(), publie(), actifs());
    expect(existsSync(join(paquet(), "jaquette-carte.avif"))).toBe(true);

    await writeWebPackage(paquet(), publie(), {});
    for (const nom of JAQUETTES) expect(existsSync(join(paquet(), nom))).toBe(false);
    expect(existsSync(join(paquet(), "full-wrap.pdf"))).toBe(false);
  });

  /* --------------------------------- un paquet sans jaquette n'est pas complet */

  it("un paquet SANS une seule jaquette ne se déclare PAS complet, ASIN ou non", async () => {
    const manifeste = await writeWebPackage(paquet(), publie());
    expect(manifeste.complete).toBe(false);
    expect(manifeste.metadata.incompleteReasons.join(" ")).toContain("jaquette");
    expect(existsSync(join(paquet(), "INCOMPLET.md"))).toBe(true);
    expect(JSON.parse(lire("metadonnees.json")).complete).toBe(false);
  });

  it("un redimensionneur qui rend un tampon VIDE ne laisse pas six fichiers de 0 octet", async () => {
    const manifeste = await writeWebPackage(paquet(), publie(), {
      ...actifs(),
      resizeJacket: async () => Buffer.alloc(0),
    });
    for (const nom of JAQUETTES) expect(existsSync(join(paquet(), nom))).toBe(false);
    expect(manifeste.files.filter((chemin) => chemin.includes("jaquette-"))).toHaveLength(0);
    expect(manifeste.missing.some((manque) => /vide/i.test(manque.why))).toBe(true);
    expect(manifeste.complete).toBe(false);
  });

  it("un redimensionneur qui JETTE laisse quand même `metadonnees.json` et le marqueur", async () => {
    const manifeste = await writeWebPackage(paquet(), publie(), {
      ...actifs(),
      resizeJacket: async () => {
        throw new Error("sharp : format AVIF non supporté par ce binaire");
      },
    });
    // Le paquet reste EXPLOITABLE et DIT ce qui a échoué, au lieu d'être à moitié écrit.
    expect(existsSync(join(paquet(), "metadonnees.json"))).toBe(true);
    expect(existsSync(join(paquet(), "INCOMPLET.md"))).toBe(true);
    expect(manifeste.missing.some((manque) => manque.why.includes("AVIF"))).toBe(true);
    expect(manifeste.complete).toBe(false);
    for (const nom of JAQUETTES) expect(existsSync(join(paquet(), nom))).toBe(false);
  });

  it("déclare les jaquettes NON EXÉCUTÉES sans redimensionneur, au lieu de les inventer", async () => {
    const manifeste = await writeWebPackage(paquet(), entree(), {
      coverEbookJpgPath: join(sources, "couverture-ebook.jpg"),
    });
    expect(manifeste.missing.some((manque) => manque.why.includes("NON EXÉCUTÉ"))).toBe(true);
  });

  it("dérive les six jaquettes du MÊME fichier que le kit, jamais d'une re-génération", async () => {
    const vues: { width: number; format: string; source: string }[] = [];
    const resize: JacketResizer = async (source, width, format) => {
      vues.push({ width, format, source: source.toString("utf8") });
      return Buffer.from(`${format}-${width}`);
    };
    const manifeste = await writeWebPackage(paquet(), entree(), {
      coverEbookJpgPath: join(sources, "couverture-ebook.jpg"),
      fullWrapPdfPath: join(sources, "full-wrap.pdf"),
      resizeJacket: resize,
    });

    expect(vues).toHaveLength(6);
    expect(vues.every((vue) => vue.source === "jpg-du-kit")).toBe(true);
    expect(vues.map((vue) => vue.width).sort((a, b) => a - b)).toEqual([
      160, 160, 480, 480, 960, 960,
    ]);
    expect(lire("jaquette-vignette.webp")).toBe("webp-160");
    expect(lire("full-wrap.pdf")).toBe("pdf");
    expect(manifeste.files.filter((chemin) => chemin.includes("jaquette-"))).toHaveLength(6);
    // Le manifeste n'est pas le disque : les six fichiers sont RELUS, et aucun n'est vide.
    for (const nom of JAQUETTES) {
      expect(existsSync(join(paquet(), nom)), `${nom} absente du disque`).toBe(true);
      expect(lire(nom).length, `${nom} vide`).toBeGreaterThan(0);
    }
  });

  it("signale une couverture introuvable plutôt que d'échouer en silence", async () => {
    const manifeste = await writeWebPackage(paquet(), entree(), {
      coverEbookJpgPath: join(sources, "absente.jpg"),
    });
    expect(manifeste.missing.some((manque) => manque.why.includes("introuvable"))).toBe(true);
  });

  it("`textes.md` porte accroche, résumé, bio et changelog, et NOMME ce qui manque", async () => {
    await writeWebPackage(paquet(), entree({ changelog: "Chapitre 4 réécrit." }));
    const textes = lire("textes.md");
    expect(textes).toContain("Un plan de douze semaines");
    expect(textes).toContain("Chapitre 4 réécrit.");

    const nu = join(racine, "paquet-nu");
    await writeWebPackage(nu, {
      siteBaseUrl: "https://axion-ia.com",
      book: {
        title: "Sans textes",
        language: "fr",
        editionLabel: "1.0",
        publishedDate: "2026-08-04",
        publisher: "SAS AXION-IA",
      },
      author: { name: "Claire Vasseur" },
    });
    const vide = readFileSync(join(nu, "textes.md"), "utf8");
    expect(vide).toContain("NON PRODUIT");
    expect(vide).toContain("Première édition.");
  });

  it("ne publie que les citations RETENUES — les autres n'ont pas été choisies", async () => {
    await writeWebPackage(
      paquet(),
      entree({
        quotes: {
          quotes: Array.from({ length: 20 }, (_, index) => ({
            text: `brut ${index}`,
            sourceLocation: `chapitre ${index}`,
            standalone: `Citation autonome ${index}.`,
            charCount: 20,
            selected: index < 10,
            highlightability: 7,
            ...(index < 10 ? { placement: `chapitre ${index}` } : {}),
          })),
        },
      }),
    );
    const citations = lire("citations.md");
    expect(citations).toContain("Citation autonome 0.");
    expect(citations).not.toContain("Citation autonome 12.");
  });

  it("les extraits écrits sont du texte propre, sans une seule balise pivot", async () => {
    await writeWebPackage(
      paquet(),
      entree({ excerpts: { preamble: "Le {{lexique:quota}} décide.\n{{fig:x}}\nFin." } }),
    );
    const extrait = lire("extrait-preambule.md");
    expect(extrait).toContain("Le quota décide.");
    expect(extrait).not.toContain("{{");
  });
});
