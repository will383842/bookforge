/**
 * RELECTURE ADVERSARIALE — LA FABRICATION CÔTÉ WORKER (docs/17 §5, rôle « casseur », lot 6).
 *
 * Sans Chromium ni base réelle : prisma FACTICE, BOOKFORGE_HOME détourné vers un dossier
 * temporaire (jamais C:\Users\...\BookForge), et on attaque runKdpKit / runWebPackage
 * avec des sorties LLM difformes — exactement ce qu'une base réelle peut contenir.
 *
 * DEPUIS LE LOT 9 (D-034) : les deux fonctions ne composent plus les fichiers elles-mêmes,
 * elles appellent `writeKdpKit` / `writeWebPackage` de `packages/fabrication/src/kit/`. Les
 * attaques n'ont pas changé — ce sont toujours des sorties LLM difformes — mais ce qu'on
 * exige d'elles s'est durci : une sortie qui ne tient pas son contrat n'est plus lue à
 * moitié, elle est déclarée NON PRODUITE ; une attestation sans preuve n'est plus recopiée,
 * elle est rétrogradée ; et le dossier de sortie est purgé de ce que la génération
 * précédente y avait laissé.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
      // D-085 : le kit écrit désormais son contrat dans `Edition.kdpKit` après writeKdpKit.
      update: async () => ({ id: "ed1" }),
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

const dossierKit = (): string => join(racine, "exports", "livre-casseur", "v1", "kit-kdp");
const dossierWeb = (): string => join(racine, "exports", "livre-casseur", "v1", "paquet-web");

const lireKit = (nom: string): string => readFileSync(join(dossierKit(), nom), "utf8");

const lireWeb = (nom: string): string => readFileSync(join(dossierWeb(), nom), "utf8");

/**
 * Une sortie Z5 CONFORME à son contrat (annexe 99 C.9) : 20 phrases, 10 retenues, chacune
 * avec son point de réinjection. Elle est fabriquée ici plutôt que recopiée à la main parce
 * que le contrat porte sur des CARDINALITÉS — les écrire en dur inviterait à les rogner au
 * premier test qui gêne.
 */
const z5Conforme = (): unknown => ({
  quotes: Array.from({ length: 20 }, (_, index) => ({
    text: `Phrase numéro ${index + 1} du manuscrit.`,
    sourceLocation: `chapitre ${(index % 3) + 1}`,
    standalone: `Phrase autonome numéro ${index + 1}.`,
    charCount: 30,
    selected: index < 10,
    ...(index < 10 ? { placement: `chapitre ${(index % 3) + 1}, encadré` } : {}),
    highlightability: 7,
  })),
});

/* ================================================================ runKdpKit */

describe("runKdpKit — sorties LLM difformes", () => {
  it("Z4 SANS `retained` : AUCUN mot-clé inventé, case mots-clés décochée, aucun crash — tient", async () => {
    await runKdpKit(depsFactices(), "run1", ctxFactice({ Z4: { autreChamp: true } }));
    const metadonnees = lireKit("metadonnees.md");
    // La PROPRIÉTÉ : Z4 n'a rien rendu, donc le kit n'affiche AUCUN mot-clé — il n'en
    // fabrique pas un seul. Le « — » d'avant était la forme que prenait ce vide ; le module
    // laisse la section sans ligne. Ce qu'on vérifie est le même fait, et il se vérifie
    // mieux ainsi : aucune ligne ne porte de statut, quel qu'il soit.
    expect(metadonnees).toContain("## 7 mots-clés (docs/07 §4 bis — le statut fait foi)");
    expect(metadonnees.split("\n").filter((ligne) => /^\d+\. .+ — \*\*/.test(ligne))).toEqual([]);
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

  it("mot-clé « attested » SANS son observation : RÉTROGRADÉ en proposé, jamais recopié tel quel", async () => {
    // docs/07 §4 bis : « attesté » exige une observation rejouable — préfixe, place de
    // marché, date. Le kit relisait le JSON brut et recopiait « **attested** » nu :
    // l'utilisateur lisait « observé » là où rien n'avait été observé. Depuis le lot 9 le
    // mot-clé est relu par `retainedKeywordSchema` et, à défaut, RÉTROGRADÉ en proposé avec
    // le motif. La propriété passe de « le kit ne PROMEUT pas un statut » à « le kit ne
    // PRÉSENTE comme attesté que ce qui porte sa preuve » — strictement plus fort.
    await runKdpKit(
      depsFactices(),
      "run1",
      ctxFactice({ Z4: { retained: [{ phrase: "sauvegarde 3-2-1", status: "attested" }] } }),
    );
    const metadonnees = lireKit("metadonnees.md");
    expect(metadonnees).toContain("1. sauvegarde 3-2-1 — **proposé**");
    expect(metadonnees).toContain("statut d'attestation incomplet");
    // AUCUNE ligne de mot-clé ne se déclare attestée (le mot figure dans le paragraphe
    // d'explication du module, qui définit les deux statuts — ce n'est pas un mot-clé).
    expect(
      metadonnees.split("\n").filter((ligne) => /^\d+\. .+ — \*\*attesté\*\*/.test(ligne)),
    ).toEqual([]);
    expect(metadonnees).not.toContain("observé le");
  });

  it("Z5 qui ne tient pas son contrat (20 phrases, 10 retenues) : citations déclarées NON PRODUITES, aucune phrase promue", async () => {
    // AVANT : le kit lisait ces trois lignes difformes au mieux et écrivait deux citations,
    // donnant à croire que Z5 avait rendu son vivier. La propriété vérifiée — un `retained`
    // non booléen n'est pas promu « retenue » — est conservée et élargie : rien n'est promu,
    // parce que rien n'est présenté. Un vivier qui n'a ni ses 20 phrases ni ses 10 retenues
    // n'est pas un vivier amputé, c'est une étape qui n'a pas rendu (annexe 99 C.9).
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
    expect(citations).toContain("NON PRODUITES");
    expect(citations).not.toContain("La sauvegarde est un métier.");
    expect(citations).not.toContain("[retenue]");
    // Et le README dit l'absence plutôt que de la taire (docs/13 §3, D-014).
    expect(lireKit("README.md")).toContain("les citations partageables Z5");
  });

  it("Z5 CONFORME : les 20 phrases sont écrites, les 10 retenues signalées — et elles seules", async () => {
    await runKdpKit(depsFactices(), "run1", ctxFactice({ Z5: z5Conforme() }));
    const citations = lireKit("citations.md");
    expect(citations).toContain("**[retenue]** « Phrase autonome numéro 1. »");
    // La 11e n'est pas retenue : elle est listée, sans la marque.
    expect(citations).toContain("« Phrase autonome numéro 11. »");
    expect(citations).not.toContain("**[retenue]** « Phrase autonome numéro 11. »");
    expect(citations.match(/\*\*\[retenue\]\*\*/g) ?? []).toHaveLength(10);
  });

  it("le statut d'un mot-clé n'est jamais PROMU : l'attesté complet le reste, l'attesté nu redescend", async () => {
    await runKdpKit(
      depsFactices(),
      "run1",
      ctxFactice({
        Z4: {
          retained: [
            {
              // Observation COMPLÈTE : elle seule autorise « attesté ».
              phrase: "plan de reprise",
              status: "attested",
              source: {
                phrase: "plan de reprise",
                prefix: "plan de",
                marketplace: "amazon.fr",
                observedAt: "2026-08-01",
              },
            },
            {
              // Attestation ANNONCÉE sans préfixe ni place de marché : la date seule ne
              // rejoue rien. AVANT : imprimée « **attested** (observé le …) », donc lue
              // comme une observation. MAINTENANT : rétrogradée, motif à l'appui.
              phrase: "plan de continuité",
              status: "attested",
              source: { observedAt: "2026-08-01" },
            },
            { phrase: "sauvegarde cloud" }, // sans statut : ne peut être que « proposé »
          ],
        },
      }),
    );
    const metadonnees = lireKit("metadonnees.md");
    expect(metadonnees).toContain(
      "1. plan de reprise — **attesté** (préfixe « plan de » sur amazon.fr, observé le 2026-08-01)",
    );
    expect(metadonnees).toContain("2. plan de continuité — **proposé**");
    expect(metadonnees).not.toContain("plan de continuité — **attesté**");
    expect(metadonnees).toContain("3. sauvegarde cloud — **proposé**");
  });

  it("le kit PURGE ce que la génération précédente avait laissé, et écrit ce qui manque", async () => {
    // Le cycle normal réécrit DANS LE MÊME DOSSIER (docs/15 §2). Une couverture livrée par
    // une génération d'avant, laissée à côté d'un README qui annonce « aucune couverture »,
    // c'est le fichier périmé qu'on téléverse chez Amazon. Ce test épingle le CÂBLAGE :
    // c'est bien le module purgeur qui écrit le kit de production, pas une réécriture à la
    // main (D-034 — le module était testé et personne ne l'appelait).
    mkdirSync(dossierKit(), { recursive: true });
    const perimee = join(dossierKit(), "couverture-ebook.jpg");
    writeFileSync(perimee, "vieille-couverture");
    await runKdpKit(depsFactices(), "run1", ctxFactice());
    // Le prisma factice ne rend AUCUN CoverDesign : la couverture n'existe pas pour cette
    // édition. Elle doit donc avoir disparu du kit, et le README doit le dire.
    expect(existsSync(perimee), "couverture périmée survivante").toBe(false);
    expect(lireKit("README.md")).toContain("la couverture ebook (`couverture-ebook.jpg`)");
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
    // com à 7,99 $, 2 Mo : livraison 0,30, 70 % → 0,7 × (7,99 − 0,30) = 5,38. Le tableau du
    // module porte en plus le PLAN retenu — la même vérification d'argent, une colonne de
    // plus : on lit désormais sur quel plan la redevance est calculée.
    expect(metadonnees).toContain("| com | 7.99 USD | 70 % | 0.30 | **5.38 USD** |");
  });

  it("un EPUB dix fois plus lourd change la livraison ET la redevance nette du kit (0,15 $/Mo)", async () => {
    // Zone ARGENT (CLAUDE.md). Le kit RECOUPE chaque prix avec le recalcul sur le poids réel
    // avant d'écrire un seul octet : un chiffre qui ne retomberait pas ferait échouer la
    // production du kit entier. Ici on épingle l'entrée de ce recoupement — le poids RÉEL de
    // l'export, pas une constante : 20 Mo, donc 3,00 $ de livraison sur com.
    await runKdpKit(
      depsFactices({ exports: [{ ...exportEpub(), sizeBytes: 20 * 1_048_576 }] }),
      "run1",
      ctxFactice(),
    );
    const metadonnees = lireKit("metadonnees.md");
    expect(metadonnees).toContain("(poids réel : 20.00 Mo)");
    // 70 % : 0,7 × (7,99 − 3,00) = 3,49 ; 35 % : 0,35 × 7,99 = 2,80. Le 70 % gagne encore,
    // et la livraison de 3,00 $ est ÉCRITE — c'est elle qui explique l'écart.
    expect(metadonnees).toContain("| com | 7.99 USD | 70 % | 3.00 | **3.49 USD** |");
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
    // Le texte de la pièce est le MÊME ; le fichier porte désormais son titre de section,
    // parce qu'il est destiné à être repris tel quel sur la page produit.
    expect(lireWeb("extrait-preambule.md")).toContain("Début du livre.");
    expect(lireWeb("extrait-essentiel.md")).toContain("Résumé actionnable.");
    const metadonnees = JSON.parse(lireWeb("metadonnees.json")) as Record<string, unknown>;
    expect(metadonnees.asin).toBeNull();
    expect(metadonnees.amazonUrl).toBeNull();
    expect((metadonnees.jsonLd as Record<string, unknown>)["@type"]).toBe("Book");
  });

  it("le paquet sans ASIN se DÉCLARE incomplet et le crie dans un fichier qu'on ne peut pas ne pas voir", async () => {
    // docs/15 §2 bis : « visible plutôt que silencieux — une page produit sans lien d'achat
    // est une vente perdue qu'aucun test automatique ne détectera ». Le worker écrivait
    // `asin: null` en dur SANS aucun marqueur d'incomplétude : le paquet se taisait. Ce test
    // épingle le câblage du module (D-034), pas le module lui-même.
    await runWebPackage(depsFactices(), "run1", ctxFactice({}));
    const metadonnees = JSON.parse(lireWeb("metadonnees.json")) as {
      complete?: unknown;
      incompleteReasons?: string[];
      jsonLd?: Record<string, unknown>;
    };
    expect(metadonnees.complete).toBe(false);
    expect(metadonnees.incompleteReasons?.some((raison) => raison.includes("ASIN"))).toBe(true);
    // Et le balisage ne promet PAS un achat impossible : pas d'`offers` sans URL.
    expect(metadonnees.jsonLd?.["offers"]).toBeUndefined();
    expect(existsSync(join(dossierWeb(), "INCOMPLET.md"))).toBe(true);
    expect(lireWeb("INCOMPLET.md")).toContain("ne pas mettre la page en ligne telle quelle");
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
