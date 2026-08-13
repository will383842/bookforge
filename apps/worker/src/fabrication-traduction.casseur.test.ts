/**
 * RELECTURE ADVERSARIALE — LA FABRICATION D'UNE LOCALE (docs/17 §5, rôle « casseur », lot 7).
 *
 * Sans Chromium, sans epubcheck, sans base réelle : prisma FACTICE et BOOKFORGE_HOME
 * détourné vers un dossier temporaire (jamais C:\Users\...\BookForge). On attaque :
 *
 * - `assemblerPieces` en EN : le résumé Z3 et la bio Z7 sont des sorties FRANÇAISES —
 *   D-031 les déclare ABSENTS du livre EN. Le pendant FR (celui que l'EPUB du lot 6
 *   suppose) doit rester intact.
 * - `runKdpKit` pour une locale traduite : l'EPUB EN absent doit être un refus franc, et
 *   le kit EN ne doit JAMAIS recopier de métadonnées françaises (docs/12 §1.5).
 * - `editionPourLocale` : l'édition sœur existante est RÉUTILISÉE, jamais recréée. (La
 *   course findFirst/create est couverte côté base par la contrainte
 *   `@@unique([bookId, language, versionLabel])` — verrouillée dans
 *   persist-traduction.casseur.test.ts.)
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BookForgeError,
  DATA_ROOT_ENV,
  campaignCodeSchema,
  resetRuntimeCache,
} from "@bookforge/shared";
import { assemblerPieces, editionPourLocale, runKdpKit } from "./fabrication";
import type { ExecutorDeps } from "./execute";
import type { RunContext } from "./context";

/* ------------------------------------------------------------- environnement */

let racine: string;
let envAvant: string | undefined;
let epubFactice: string;

beforeAll(() => {
  racine = mkdtempSync(join(tmpdir(), "bookforge-casseur-lot7-"));
  envAvant = process.env[DATA_ROOT_ENV];
  process.env[DATA_ROOT_ENV] = racine;
  resetRuntimeCache();
  epubFactice = join(racine, "livre-en-factice.epub");
  writeFileSync(epubFactice, "PK-faux-epub-en");
});

afterAll(() => {
  if (envAvant === undefined) delete process.env[DATA_ROOT_ENV];
  else process.env[DATA_ROOT_ENV] = envAvant;
  resetRuntimeCache();
  rmSync(racine, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ factices */

const SORTIES_BUZZ_FR = {
  Z3: {
    insideSummary: "Un résumé français long et vendeur.",
    descriptionHtml: "<p>Description française.</p>",
  },
  Z7: { bioLong: "Une bio française détaillée.", bioShort: "Bio courte française." },
};

function ctxLocale(locale: string, outputs: Record<string, unknown> = SORTIES_BUZZ_FR): RunContext {
  return {
    step: { key: `KIT-KDP:${locale}`, locale },
    bookId: "livre-casseur-lot7",
    options: { title: "Le Livre du Casseur", subtitle: "Essai" },
    persona: { penName: "Plume Test", bio: null, styleGuide: null, sampleTexts: null },
    runDate: new Date("2026-08-05T10:00:00Z"),
    outputs: new Map(Object.entries(outputs)),
    pieces: [
      {
        position: 1,
        kind: "introduction",
        title: locale === "fr" ? "Introduction" : "Introduction (EN)",
        content: "Corps de l'introduction.",
      },
      {
        position: 2,
        kind: "chapitre",
        title: locale === "fr" ? "Chapitre 1" : "Chapter One",
        content: "Corps du chapitre.",
      },
    ],
  } as unknown as RunContext;
}

const exportEpubEn = () => ({
  id: "ex-en-1",
  type: "epub",
  filePath: epubFactice,
  sizeBytes: 2 * 1_048_576,
  epubcheckOk: true,
  checksLog: [],
  createdAt: new Date("2026-08-05T10:00:00Z"),
});

/** Prisma factice : uniquement les requêtes que la branche EN de runKdpKit émet. */
function prismaFactice(options: {
  editionEnExistante?: boolean;
  epubEn?: boolean;
  surCreate?: () => void;
}): ExecutorDeps["prisma"] {
  return {
    pipelineRun: { findUniqueOrThrow: async () => ({ editionId: "ed-fr" }) },
    edition: {
      findUniqueOrThrow: async () => ({ id: "ed-fr", versionLabel: "1.0" }),
      update: async () => ({ id: "ed-fr" }), // D-085
      findFirst: async () =>
        options.editionEnExistante === true ? { id: "ed-en", versionLabel: "1.0" } : null,
      create: async () => {
        options.surCreate?.();
        return { id: "ed-en", versionLabel: "1.0" };
      },
    },
    export: {
      // Le kit lit d'un coup les exports de SA langue (epub + pdf_print). Ne rendre que
      // l'EPUB, c'est le cas réel d'une édition EN dont le print n'est pas encore fabriqué :
      // le kit doit livrer l'ebook et DIRE que l'intérieur du broché manque.
      findMany: async () => (options.epubEn === true ? [exportEpubEn()] : []),
    },
    coverDesign: { findFirst: async () => null },
  } as unknown as ExecutorDeps["prisma"];
}

const deps = (prisma: ExecutorDeps["prisma"]): ExecutorDeps => ({ prisma }) as ExecutorDeps;

const lireKitEn = (nom: string): string =>
  readFileSync(join(racine, "exports", "livre-casseur-lot7", "1.0-en", "kit-kdp", nom), "utf8");

/* ==================================== assemblerPieces : les liminaires par langue */

describe("assemblerPieces — les liminaires EN (D-031) sans casser le FR (lot 6)", () => {
  it("FR : le résumé Z3 et la bio Z7 ENTRENT dans le livre — l'hypothèse de l'EPUB du lot 6 tient", () => {
    const pieces = assemblerPieces(ctxLocale("fr"), { copyrightInclus: true });
    const kinds = pieces.map((piece) => piece.kind);
    expect(kinds).toContain("resume");
    expect(kinds).toContain("bio-auteur");
    expect(pieces.find((piece) => piece.kind === "resume")?.content).toBe(
      "Un résumé français long et vendeur.",
    );
    // Copyright français, avec la mention IA et l'éditeur légal.
    const copyright = pieces.find((piece) => piece.kind === "copyright");
    expect(copyright?.content).toContain("Tous droits réservés");
    expect(copyright?.content).toContain("SAS AXION-IA");
  });

  it("EN : résumé et bio ABSENTS même quand Z3/Z7 existent — jamais de français dans le livre anglais", () => {
    // Z3 et Z7 sont présents dans les sorties (le run FR les a produits) : la tentation
    // du code serait de les recopier. D-031 tranche : tant que le Bureau du Buzz EN
    // n'existe pas, ces pièces sont ABSENTES — une absence assumée, pas un remplissage.
    const pieces = assemblerPieces(ctxLocale("en"), { copyrightInclus: true });
    const kinds = pieces.map((piece) => piece.kind);
    expect(kinds).not.toContain("resume");
    expect(kinds).not.toContain("bio-auteur");
    // Et AUCUN texte français des sorties buzz ne fuit dans une pièce EN.
    for (const piece of pieces) {
      expect(piece.content, `français dans « ${piece.title} »`).not.toContain("résumé français");
      expect(piece.content, `bio française dans « ${piece.title} »`).not.toContain("bio française");
    }
  });

  it("EN : copyright, note aux lecteurs, avertissement et demande d'avis sont en ANGLAIS", () => {
    const pieces = assemblerPieces(ctxLocale("en"), { copyrightInclus: true });
    expect(pieces.find((piece) => piece.kind === "copyright")?.content).toContain(
      "All rights reserved",
    );
    expect(pieces.find((piece) => piece.kind === "message-aux-lecteurs")?.title).toBe(
      "A note to readers",
    );
    const avertissement = pieces.find((piece) => piece.kind === "avertissement");
    expect(avertissement?.title).toBe("Disclaimer");
    expect(avertissement?.content).toContain(
      "generated with the assistance of artificial intelligence",
    );
    expect(pieces.find((piece) => piece.kind === "demande-avis")?.title).toBe(
      "Your review matters",
    );
  });

  it("renumérote les positions en séquence 0..n — l'ordre des fichiers EPUB en dépend", () => {
    const pieces = assemblerPieces(ctxLocale("en"), { copyrightInclus: true });
    expect(pieces.map((piece) => piece.position)).toEqual(pieces.map((_, index) => index));
    // Le corps (introduction puis chapitre) reste DANS l'ordre du manuscrit, entre les
    // liminaires d'avant et la demande d'avis de fin.
    const indexIntro = pieces.findIndex((piece) => piece.kind === "introduction");
    const indexChapitre = pieces.findIndex((piece) => piece.kind === "chapitre");
    const indexAvis = pieces.findIndex((piece) => piece.kind === "demande-avis");
    expect(indexIntro).toBeGreaterThan(-1);
    expect(indexChapitre).toBe(indexIntro + 1);
    expect(indexAvis).toBe(pieces.length - 1);
  });
});

/* ============================== runKdpKit pour une locale traduite (docs/12 §1.5) */

describe("runKdpKit EN — l'EPUB absent refuse, le kit présent ne recopie rien de français", () => {
  it("refuse FRANCHEMENT quand aucun EPUB EN n'a été fabriqué", async () => {
    // La branche EN du kit livre l'EPUB de SA langue. S'il n'existe pas (fabrication EN
    // jamais passée, ou passée pour une autre édition), copier l'EPUB FR serait livrer un
    // livre français sous couverture anglaise. Le refus est le comportement.
    await expect(
      runKdpKit(
        deps(prismaFactice({ editionEnExistante: true, epubEn: false })),
        "run-lot7",
        ctxLocale("en"),
      ),
    ).rejects.toThrow(BookForgeError);
    await expect(
      runKdpKit(
        deps(prismaFactice({ editionEnExistante: true, epubEn: false })),
        "run-lot7",
        ctxLocale("en"),
      ),
    ).rejects.toThrow(/Aucun EPUB/);
  });

  it("livre l'EPUB EN + déclaration IA + grille de prix anglophone, et DIT ce qui manque (D-031)", async () => {
    const { files } = await runKdpKit(
      deps(prismaFactice({ editionEnExistante: true, epubEn: true })),
      "run-lot7",
      ctxLocale("en"),
    );
    expect(files.some((chemin) => chemin.endsWith("livre.epub"))).toBe(true);

    const metadonnees = lireKitEn("metadonnees.md");
    // Le manque est NOMMÉ, dans le champ même où l'utilisateur irait chercher le texte à
    // coller — jamais comblé par la description française.
    expect(metadonnees).toContain("À COMPLÉTER — Bureau du Buzz EN non exécuté (D-031)");
    expect(metadonnees).not.toContain("Un résumé français long et vendeur.");
    expect(metadonnees).not.toContain("Description française");
    // Les marchés anglophones seulement (com, co.uk — jamais fr/de), avec le poids RÉEL
    // du fichier EN (2 Mo). Le tableau du module remplace la liste à puces : mêmes marchés,
    // mêmes chiffres, et le PLAN de redevance en plus.
    expect(metadonnees).toMatch(/\| com \| 7\.99 USD \| 70 % \|/);
    expect(metadonnees).toMatch(/\| co\.uk \| 5\.99 GBP \| 70 % \|/);
    expect(metadonnees).not.toMatch(/\n\| fr \|/);
    expect(metadonnees).not.toMatch(/\n\| de \|/);
    expect(metadonnees).toContain("poids réel : 2.00 Mo");

    // La déclaration IA nomme les TROIS cases de la soumission KDP — c'est le point le plus
    // critique du dossier (annexe 99 K.1) — et la formulation à recopier est en ANGLAIS,
    // langue de l'édition.
    const declaration = lireKitEn("declaration-ia.md");
    expect(declaration).toContain("| Texte généré par IA ? |");
    expect(declaration).toContain("| Images générées par IA ? |");
    expect(declaration).toContain("| Traduction générée par IA ? | **IA — à déclarer** |");
    expect(declaration).toContain("Translation: AI-generated with human review.");

    // Ni PDF print ni couverture dans ce scénario : le kit le DIT au lieu de laisser un
    // dossier silencieusement amputé (D-014).
    const readme = lireKitEn("README.md");
    expect(readme).toContain("Aucun PDF d'intérieur dans ce kit");
    expect(readme).toContain("la couverture ebook (`couverture-ebook.jpg`)");
    // Et rien de français ne fuit dans les pièces du Bureau du Buzz : Z5/Z6/Z7 sont des
    // sorties FRANÇAISES, donc ABSENTES du kit anglais (D-031).
    expect(lireKitEn("bio-author-central.md")).not.toContain("Une bio française détaillée.");
    expect(lireKitEn("plan-de-lancement.md")).toContain("NON PRODUIT");
  });

  it("réutilise l'édition sœur EN existante au lieu d'en créer une seconde", async () => {
    let creations = 0;
    await runKdpKit(
      deps(
        prismaFactice({
          editionEnExistante: true,
          epubEn: true,
          surCreate: () => {
            creations += 1;
          },
        }),
      ),
      "run-lot7",
      ctxLocale("en"),
    );
    // `editionPourLocale` (fabrication.ts:106-120) : findFirst trouve → AUCUN create.
    // Un re-run de KIT-KDP:en, ou FABRICATION:en:print après :ebook, retombe sur la MÊME
    // édition — deux éditions sœurs pour une même versionLabel seraient refusées par la
    // contrainte d'unicité de toute façon (voir persist-traduction.casseur).
    expect(creations).toBe(0);
  });

  it("l'édition EN NAÎT AVEC SON code de campagne (docs/15 §2 bis)", async () => {
    let creee: Record<string, unknown> | undefined;
    const prismaEspion = {
      pipelineRun: { findUniqueOrThrow: async () => ({ editionId: "ed-fr" }) },
      edition: {
        findUniqueOrThrow: async () => ({
          id: "ed-fr",
          versionLabel: "1.0",
          campaignCode: "aaaaabbbbb",
        }),
        // L'édition sœur EN n'existe pas encore : c'est le chemin qui la crée.
        findFirst: async () => null,
        // Le tirage d'un code libre interroge la base sur chaque candidat.
        findUnique: async () => null,
        create: async (args: { data: Record<string, unknown> }) => {
          creee = args.data;
          return { id: "ed-en", versionLabel: "1.0" };
        },
      },
    } as unknown as ExecutorDeps["prisma"];

    const edition = await editionPourLocale(deps(prismaEspion), "run-lot9", ctxLocale("en"));
    expect(edition.dossierLabel).toBe("1.0-en");

    /**
     * « Chaque `Edition` naît avec le sien » (docs/15 §2 bis) — l'anglaise comprise. Elle
     * naissait sans, et le dégât était imprimé : kit KDP EN annonçant « aucun code posé »,
     * paquet web EN avec `campaignCode: null`, et surtout le QR de la page 5 d'un
     * exemplaire papier anglais qui ne se résolvait nulle part. Un QR imprimé est
     * irrévocable : le poser après coup ne rattrape pas les exemplaires déjà vendus.
     */
    expect(campaignCodeSchema.safeParse(creee?.["campaignCode"]).success).toBe(true);
    // Et surtout PAS celui de l'édition française : un code désigne UNE édition (colonne
    // `@unique`), et le partager ferait résoudre un scan anglais vers la page française.
    expect(creee?.["campaignCode"]).not.toBe("aaaaabbbbb");
  });

  it("les exports EN vivent dans « 1.0-en », jamais dans le dossier FR (D-031)", async () => {
    const { files } = await runKdpKit(
      deps(prismaFactice({ editionEnExistante: true, epubEn: true })),
      "run-lot7",
      ctxLocale("en"),
    );
    for (const chemin of files) {
      expect(chemin).toContain(`${join("livre-casseur-lot7", "1.0-en")}`);
    }
  });
});
