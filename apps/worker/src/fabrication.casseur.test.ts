/**
 * RELECTURE ADVERSARIALE — LA FABRICATION CÔTÉ WORKER (docs/17 §5, rôle « casseur », lot 6).
 *
 * Sans Chromium ni base réelle : prisma FACTICE, BOOKFORGE_HOME détourné vers un dossier
 * temporaire (jamais C:\Users\...\BookForge), et on attaque runKdpKit / runWebPackage
 * avec des sorties LLM difformes — exactement ce qu'une base réelle peut contenir.
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DATA_ROOT_ENV, resetRuntimeCache } from "@bookforge/shared";
import { runKdpKit, runWebPackage } from "./fabrication";
import type { ExecutorDeps } from "./execute";
import type { RunContext } from "./context";

/* ------------------------------------------------------------- environnement */

let racine: string;
let envAvant: string | undefined;
let epubFactice: string;

beforeAll(() => {
  racine = mkdtempSync(join(tmpdir(), "bookforge-casseur-worker-"));
  envAvant = process.env[DATA_ROOT_ENV];
  process.env[DATA_ROOT_ENV] = racine;
  resetRuntimeCache();
  epubFactice = join(racine, "livre-factice.epub");
  writeFileSync(epubFactice, "PK-faux-epub");
});

afterAll(() => {
  if (envAvant === undefined) delete process.env[DATA_ROOT_ENV];
  else process.env[DATA_ROOT_ENV] = envAvant;
  resetRuntimeCache();
  rmSync(racine, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ factices */

const exportEpub = () => ({
  id: "ex1",
  type: "epub",
  filePath: epubFactice,
  sizeBytes: 2 * 1_048_576,
  epubcheckOk: true,
  checksLog: [{ check: "images toutes approuvées (J11)", ok: true }],
  createdAt: new Date("2026-08-05T10:00:00Z"),
});

/** Prisma factice : uniquement les requêtes que runKdpKit / runWebPackage émettent. */
const prismaFactice = (surcharges: { exports?: unknown[] } = {}) =>
  ({
    pipelineRun: {
      findUniqueOrThrow: async () => ({ editionId: "ed1" }),
    },
    edition: {
      findUniqueOrThrow: async () => ({ id: "ed1", versionLabel: "v1" }),
    },
    export: {
      findMany: async () => surcharges.exports ?? [exportEpub()],
    },
    coverDesign: {
      findFirst: async () => null,
    },
  }) as unknown as ExecutorDeps["prisma"];

const depsFactices = (surcharges: { exports?: unknown[] } = {}): ExecutorDeps =>
  ({ prisma: prismaFactice(surcharges) }) as ExecutorDeps;

const ctxFactice = (outputs: Record<string, unknown> = {}): RunContext =>
  ({
    step: { key: "KIT-KDP:fr", locale: "fr" },
    bookId: "livre-casseur",
    options: { title: "Le Livre du Casseur", subtitle: "Essai" },
    persona: { penName: "Plume Test", bio: null, styleGuide: null, sampleTexts: null },
    runDate: new Date("2026-08-05T10:00:00Z"),
    outputs: new Map(Object.entries(outputs)),
    pieces: [
      { position: 1, kind: "preambule", title: "Préambule", content: "Début du livre." },
      { position: 2, kind: "essentiel", title: "L'Essentiel", content: "Résumé actionnable." },
    ],
  }) as unknown as RunContext;

const lireKit = (nom: string): string =>
  readFileSync(join(racine, "exports", "livre-casseur", "v1", "kit-kdp", nom), "utf8");

const lireWeb = (nom: string): string =>
  readFileSync(join(racine, "exports", "livre-casseur", "v1", "paquet-web", nom), "utf8");

/* ================================================================ runKdpKit */

describe("runKdpKit — sorties LLM difformes", () => {
  it("Z4 SANS `retained` : métadonnées à « — », case mots-clés décochée, aucun crash — tient", async () => {
    await runKdpKit(depsFactices(), "run1", ctxFactice({ Z4: { autreChamp: true } }));
    const metadonnees = lireKit("metadonnees.md");
    expect(metadonnees).toContain("## 7 mots-clés (docs/07 §4 bis — le statut fait foi)\n\n—");
    const checklist = lireKit("checklist-publication.md");
    // La PROPRIÉTÉ vérifiée n'a pas changé — la ligne des métadonnées n'est pas cochée
    // quand Z4 n'a rien rendu — mais la checklist vient depuis le lot 9 du module testé de
    // `packages/fabrication/src/kit/`, qui distingue quatre états au lieu de cocher ou
    // non. On assertionne donc la ligne ET son motif : « 0 mot-clé sur 7 » est une cause,
    // là où une case vide n'était qu'un silence.
    const ligneMetadonnees = checklist
      .split("\n")
      .find((ligne) => ligne.includes("Métadonnées complètes"));
    expect(ligneMetadonnees, "ligne des métadonnées absente de la checklist").toBeDefined();
    expect(ligneMetadonnees).not.toContain("[x]");
    expect(checklist).toContain("0/7 mots-clés");
  });

  it("DÉFAUT TROUVÉ : un `null` dans Z4.retained (ou Z5.quotes) fait CRASHER le kit en TypeError brute au lieu d'être ignoré ou signalé proprement", async () => {
    // fabrication.ts:390-391 : `const mot = brut as {…}; typeof mot.phrase` — tout le
    // code alentour se défend champ par champ (typeof, Array.isArray) mais UN élément
    // null dans le tableau JSON (base corrompue, schéma Z4 qui a évolué, sortie LLM
    // partielle) lève « Cannot read properties of null » — ni BookForgeError, ni
    // fallback : le kit entier échoue sur une ligne de liste. Même trou pour
    // Z5.quotes (fabrication.ts:480-482).
    await expect(
      runKdpKit(
        depsFactices(),
        "run1",
        ctxFactice({ Z4: { retained: [null, { phrase: "sauvegarde", status: "proposed" }] } }),
      ),
    ).resolves.toBeDefined();
  });

  it("mot-clé « attested » SANS preuve `source.observedAt` : le kit RECOPIE l'attestation nue — documenté", async () => {
    // docs/07 §4 bis : « attesté » exige une preuve d'autocomplétion datée. Le schéma
    // Z4 (buzz.ts) l'impose À LA PRODUCTION ; le kit, lui, relit le JSON brut de la
    // base et recopie « **attested** » sans re-vérifier ni marquer l'absence de
    // preuve. Tant que la base n'est écrite QUE par le pipeline validé, le statut est
    // fiable — mais le kit n'a aucune défense en profondeur ici. Noté, pas bloqué.
    await runKdpKit(
      depsFactices(),
      "run1",
      ctxFactice({ Z4: { retained: [{ phrase: "sauvegarde 3-2-1", status: "attested" }] } }),
    );
    const metadonnees = lireKit("metadonnees.md");
    expect(metadonnees).toContain("- sauvegarde 3-2-1 — **attested**");
    expect(metadonnees).not.toContain("observé le");
  });

  it("Z5 aux champs inattendus : `quote` au lieu de `text` est repris, `retained` non booléen n'est PAS promu « retenue » — tient", async () => {
    await runKdpKit(
      depsFactices(),
      "run1",
      ctxFactice({
        Z5: {
          quotes: [
            { quote: "La sauvegarde est un métier.", retained: "oui" },
            { text: "Trois copies, deux supports, une ailleurs.", retained: true },
            { surprise: 42 },
          ],
        },
      }),
    );
    const citations = lireKit("citations.md");
    expect(citations).toContain("1. « La sauvegarde est un métier. »");
    expect(citations).not.toContain("**[retenue]** « La sauvegarde est un métier. »");
    expect(citations).toContain("**[retenue]** « Trois copies, deux supports, une ailleurs. »");
  });

  it("le statut d'un mot-clé est RECOPIÉ, jamais promu : « proposed » reste « proposed » — tient", async () => {
    await runKdpKit(
      depsFactices(),
      "run1",
      ctxFactice({
        Z4: {
          retained: [
            {
              phrase: "plan de reprise",
              status: "attested",
              source: { observedAt: "2026-08-01" },
            },
            { phrase: "sauvegarde cloud" }, // sans statut : retombe sur « proposed »
          ],
        },
      }),
    );
    const metadonnees = lireKit("metadonnees.md");
    expect(metadonnees).toContain("- plan de reprise — **attested** (observé le 2026-08-01)");
    expect(metadonnees).toContain("- sauvegarde cloud — **proposed**");
  });

  it("aucun EPUB fabriqué : BookForgeError franche, le kit ne livre pas du vide — tient", async () => {
    await expect(
      runKdpKit(depsFactices({ exports: [] }), "run1", ctxFactice()),
    ).rejects.toThrowError(/Aucun EPUB fabriqué/);
  });

  it("la grille de prix du kit utilise le poids RÉEL de l'export (2 Mo → livraison 0,30 $ sur com) — tient", async () => {
    await runKdpKit(depsFactices(), "run1", ctxFactice());
    const metadonnees = lireKit("metadonnees.md");
    expect(metadonnees).toContain("(poids réel : 2.00 Mo)");
    // com à 7,99 $, 2 Mo : livraison 0,30, 70 % → 0,7 × (7,99 − 0,30) = 5,38.
    expect(metadonnees).toContain("| com | 7.99 USD | 5.38 USD (livraison 0.30) |");
  });
});

/* ============================================================= runWebPackage */

describe("runWebPackage — l'accroche I6 absente", () => {
  it("DÉFAUT TROUVÉ : sans sortie I6, la section « Accroche » de la page produit est VIDE — silencieusement, là où tous les autres champs retombent sur « — »", async () => {
    // fabrication.ts:537-538 : `accroche = … : ""` — le seul champ du paquet web dont
    // le repli est la chaîne vide. insideSummary et bioLong replient sur « — »
    // (visibles, corrigeables) ; l'accroche, LE texte de vente (docs/11 §4 : la même
    // que la 4e de couverture), disparaît sans trace : la page Axion-IA partirait
    // avec un bloc d'accroche vide et personne ne le verrait avant la mise en ligne.
    await runWebPackage(depsFactices(), "run1", ctxFactice({}));
    const textes = lireWeb("textes.md");
    const accroche = /## Accroche[^\n]*\n\n([\s\S]*?)\n\n## Résumé long/.exec(textes)?.[1] ?? "";
    expect(accroche.trim()).not.toBe("");
  });

  it("avec I6 présent, l'accroche est reprise TELLE QUELLE — tient", async () => {
    await runWebPackage(
      depsFactices(),
      "run1",
      ctxFactice({ I6: { backCover: { hook: "Et si vos données disparaissaient ce soir ?" } } }),
    );
    expect(lireWeb("textes.md")).toContain("Et si vos données disparaissaient ce soir ?");
  });

  it("extraits : préambule et essentiel sont écrits depuis les pièces, ASIN/URL restent null — tient", async () => {
    await runWebPackage(depsFactices(), "run1", ctxFactice({}));
    expect(lireWeb("extrait-preambule.md")).toBe("Début du livre.");
    expect(lireWeb("extrait-essentiel.md")).toBe("Résumé actionnable.");
    const metadonnees = JSON.parse(lireWeb("metadonnees.json")) as Record<string, unknown>;
    expect(metadonnees.asin).toBeNull();
    expect(metadonnees.amazonUrl).toBeNull();
    expect((metadonnees.jsonLd as Record<string, unknown>)["@type"]).toBe("Book");
  });
});

/* ============================== le détecteur de résidus (cassure corrigée) */

describe("la validation « balises pivot toutes consommées » (docs/13 §1.4)", () => {
  it("garde : runEbookFabrication passe par validateEpubReport, qui bloque désormais les résidus {{…}} du rapport", () => {
    // HISTORIQUE CASSEUR : à b026518, le check « balises pivot consommées » était
    // `ok: true` codé en dur et findUnconsumedTags n'était branché nulle part — un
    // `{{ pas une balise }}` partait imprimé. Corrigé en cours de lot (I3) : le
    // rapport de buildEpub porte `unconsumedTags`, validateEpubReport rougit dessus
    // (gardes dans validate.casseur.test.ts). Ici on épingle le MAILLON worker : la
    // fabrication ebook doit continuer d'appeler validateEpubReport et d'échouer sur
    // ses checks bloquants — si cet appel disparaît, le trou revient.
    const source = readFileSync(join(__dirname, "fabrication.ts"), "utf8");
    expect(source).toContain("validateEpubReport(report");
    expect(source).toMatch(/check\.blocking && !check\.ok/);
  });
});
