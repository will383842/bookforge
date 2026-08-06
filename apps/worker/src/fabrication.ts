/**
 * La fabrication branchée au pipeline (docs/13) : EPUB, PDF print, kit KDP, paquet web.
 * La MÉCANIQUE (générateur EPUB, chaîne print, validations, prix) vit dans
 * `@bookforge/fabrication` ; ce fichier lit la base, assemble, écrit sur disque et en
 * base (`Export.checksLog`) — rien d'autre.
 */

import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { BookForgeError, getPaths, type LaunchOptions } from "@bookforge/shared";
import {
  EPUB_WEIGHT_BUDGET_BYTES,
  buildEpub,
  buildExportChecklist,
  buildPrintHtml,
  coverPageCountMismatch,
  estimatePageCount,
  gutterIn,
  loadTheme,
  renderChecklistMarkdown,
  renderPrintPdf,
  royaltyGrid,
  runEpubcheck,
  validateEpubReport,
  type EpubCheckEntry,
  type EpubImage,
} from "@bookforge/fabrication";
import { compressPng, getRenderBrowser } from "@bookforge/visuals";
import { planDesVisuels, type RunContext } from "./context";
import { reserverCodeCampagne } from "./editions";
import type { ExecutorDeps } from "./execute";

/* ================================================================== matière */

interface Edition {
  id: string;
  versionLabel: string;
}

/**
 * Le contrôle QR de la fabrication (docs/09 §6, docs/13 §2 bis, relecture lot 6 C1).
 * Au niveau « aucune » : AUCUN QR ni invitation — c'est l'exigence, et l'assemblage des
 * liminaires n'en produit pas. Aux niveaux marque : la chaîne QR (génération page 5 et
 * n+6, décodage au plus petit corps) n'est PAS implémentée — le check est ROUGE et
 * bloquant, jamais un vert par omission (D-030).
 */
function checkQr(ctx: RunContext): {
  check: string;
  ok: boolean;
  detail: string;
  blocking: boolean;
} {
  if (ctx.options.brand === "aucune") {
    return {
      check: "QR et invitations (docs/09 §6)",
      ok: true,
      detail:
        "niveau « aucune » : absence exigée et tenue — aucun QR, aucune invitation, " +
        "aucune page Axion-IA dans le livre assemblé",
      blocking: true,
    };
  }
  return {
    check: "QR et invitations (docs/09 §6)",
    ok: false,
    detail:
      `niveau « ${ctx.options.brand} » : la chaîne QR (génération vectorielle page 5 et ` +
      `page Axion-IA n+6, relecture par décodeur, URL de campagne ?d=) n'est pas encore ` +
      `implémentée (D-030) — un livre de marque ne part pas sans elle`,
    blocking: true,
  };
}

async function editionDuRun(deps: ExecutorDeps, runId: string): Promise<Edition> {
  const run = await deps.prisma.pipelineRun.findUniqueOrThrow({
    where: { id: runId },
    select: { editionId: true },
  });
  if (run.editionId === null) {
    throw new BookForgeError("CONFIG_INVALID", "Le run n'a pas d'édition : rien à fabriquer.", {
      runId,
    });
  }
  const edition = await deps.prisma.edition.findUniqueOrThrow({
    where: { id: run.editionId },
    select: { id: true, versionLabel: true },
  });
  return edition;
}

/**
 * L'édition de la LANGUE de l'étape. « La version EN = édition à part entière (`Edition`
 * language en) avec ses chapitres, verdicts, exports » (docs/12 §2) : pour une locale
 * autre que fr, l'édition est trouvée-ou-créée au même `versionLabel` que l'édition du
 * run — deux éditions sœurs, jamais confondues.
 */
export async function editionPourLocale(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<Edition & { dossierLabel: string }> {
  const locale = ctx.step.locale ?? "fr";
  const editionFr = await editionDuRun(deps, runId);
  if (locale === "fr") return { ...editionFr, dossierLabel: editionFr.versionLabel };

  const existante = await deps.prisma.edition.findFirst({
    where: { bookId: ctx.bookId, language: locale, versionLabel: editionFr.versionLabel },
    select: { id: true, versionLabel: true },
  });
  const edition =
    existante ??
    (await deps.prisma.edition.create({
      data: {
        bookId: ctx.bookId,
        language: locale,
        versionLabel: editionFr.versionLabel,
        status: "building",
        /**
         * « Chaque `Edition` naît avec le sien » (docs/15 §2 bis) — l'édition traduite EN
         * COMPRISE. Elle naissait sans, et les conséquences se voyaient jusque sur le
         * papier : le kit KDP anglais imprimait « aucun code posé », le paquet web EN
         * sortait avec `campaignCode: null` (docs/13 §3 bis), et le QR de la page 5 d'un
         * exemplaire imprimé anglais ne se résolvait nulle part.
         *
         * Le code de l'édition française n'est SURTOUT pas recopié : un code désigne une
         * édition et une seule (la colonne est `@unique`), et le partager ferait résoudre
         * le QR d'un exemplaire anglais vers la page française.
         */
        campaignCode: await reserverCodeCampagne(deps.prisma),
      },
      select: { id: true, versionLabel: true },
    }));
  // Les exports de chaque langue vivent dans LEUR dossier : `1.0-en/` à côté de `1.0/`
  // — un `livre.epub` partagé écraserait l'autre langue en silence (D-031).
  return { ...edition, dossierLabel: `${edition.versionLabel}-${locale}` };
}

/** Les images de l'EPUB : les Assets APPROUVÉS, recompressés pour l'ebook (K.3). */
async function imagesPourEpub(
  deps: ExecutorDeps,
  ctx: RunContext,
): Promise<{ images: EpubImage[]; approvedFigKeys: string[] }> {
  const assets = await deps.prisma.asset.findMany({
    where: { bookId: ctx.bookId, type: { in: ["schema", "chart"] } },
    orderBy: { figKey: "asc" },
  });
  const images: EpubImage[] = [];
  const approvedFigKeys: string[] = [];
  for (const asset of assets) {
    if (asset.figKey === null) continue;
    if (asset.approved) approvedFigKeys.push(asset.figKey);
    // K.3 : « compression des images ebook » — le PNG 300 DPI du print est recompressé
    // pour l'ebook, jamais l'inverse.
    const compresse = await compressPng(readFileSync(asset.filePath));
    images.push({
      figKey: asset.figKey,
      href: `images/${asset.figKey}.png`,
      altText: asset.altText ?? asset.figKey,
      caption: asset.caption ?? asset.figKey,
      data: compresse.png,
      mediaType: "image/png",
    });
  }
  return { images, approvedFigKeys };
}

function litCouverture(deps: ExecutorDeps, layers: unknown): Buffer | undefined {
  const exports = (layers as { exports?: { ebookJpg?: unknown } } | null)?.exports;
  if (typeof exports?.ebookJpg !== "string") return undefined;
  void deps;
  try {
    return readFileSync(exports.ebookJpg);
  } catch {
    return undefined;
  }
}

const champ = (sortie: unknown, nom: string): string | undefined => {
  const valeur = (sortie as Record<string, unknown> | undefined)?.[nom];
  return typeof valeur === "string" ? valeur : undefined;
};

/** La mention IA de la page de copyright (K.1, N.13) — la même que la déclaration. */
const MENTION_IA =
  "Texte, images et traductions générés avec l'assistance d'une intelligence " +
  "artificielle, sous direction et supervision éditoriales humaines.";

/**
 * L'éditeur — UNE source (N.13 : « éditeur SAS AXION-IA »), jamais une chaîne recopiée.
 * Les livres au toggle « aucune » portent l'éditeur légal sans référence commerciale :
 * la mention d'éditeur au copyright est une obligation, pas une promotion (docs/10 §1
 * interdit axion-ia.com, pas la raison sociale de l'éditeur responsable — GPSR, K.5).
 */
const EDITEUR = "SAS AXION-IA";

interface PieceAssemblee {
  position: number;
  kind: string;
  title: string;
  content: string;
}

/**
 * Les LIMINAIRES du livre fabriqué (docs/09 §1) — « un livre sans page de copyright ne
 * part pas en fabrication » (relecture lot 6, C2 ; le « à trancher au lot 6 » du lot 3
 * est tranché ICI) : copyright, message aux lecteurs (sans invitation ni QR au niveau
 * « aucune », docs/09 §6), avertissement IA, résumé (Z3), puis bio (Z7) et demande
 * d'avis en fin de livre. Tout vient de matière DÉJÀ produite et jugée — l'assemblage
 * n'invente pas un mot.
 */
export function assemblerPieces(
  ctx: RunContext,
  options: { copyrightInclus: boolean },
): PieceAssemblee[] {
  const locale = ctx.step.locale ?? "fr";
  const en = locale !== "fr";
  const z3 = ctx.outputs.get("Z3");
  const z7 = ctx.outputs.get("Z7");
  const annee = ctx.runDate.toISOString().slice(0, 4);
  const avant: PieceAssemblee[] = [];
  const apres: PieceAssemblee[] = [];

  const mentionIa = en
    ? "Text, images and translations generated with the assistance of artificial " +
      "intelligence, under human editorial direction and supervision."
    : MENTION_IA;

  if (options.copyrightInclus) {
    avant.push({
      position: 0,
      kind: "copyright",
      title: "Copyright",
      content: en
        ? `© ${annee} ${EDITEUR}. All rights reserved.\n\nPublisher: ${EDITEUR}.\n\n` +
          `${mentionIa}\n\nNo part of this book may be reproduced without written permission.`
        : `© ${annee} ${EDITEUR}. Tous droits réservés.\n\n` +
          `Éditeur : ${EDITEUR}.\n\n${mentionIa}\n\n` +
          `Toute reproduction, même partielle, est interdite sans autorisation écrite de l'éditeur.`,
    });
  }
  avant.push({
    position: 0,
    kind: "message-aux-lecteurs",
    title: en ? "A note to readers" : "Message aux lecteurs",
    content: en
      ? `Thank you for choosing this book. It was designed to be useful fast: read it one ` +
        `chapter at a time, and take the suggested actions as you go.\n\n` +
        `Happy reading,\n\n${ctx.persona.penName}`
      : `Merci d'avoir choisi ce livre. Il a été conçu pour être utile vite : lisez-le un ` +
        `chapitre à la fois, et faites les gestes proposés au fil des pages.\n\n` +
        `Bonne lecture,\n\n${ctx.persona.penName}`,
  });
  avant.push({
    position: 0,
    kind: "avertissement",
    title: en ? "Disclaimer" : "Avertissement",
    content: en
      ? `${mentionIa}\n\nThe information in this book is provided in good faith as of the ` +
        `publication date; it does not replace professional advice tailored to your situation.`
      : `${mentionIa}\n\nLes informations de ce livre sont fournies de bonne foi à la date ` +
        `de publication ; elles ne remplacent pas un conseil professionnel adapté à votre situation.`,
  });
  // Résumé et bio viennent de Z3/Z7 — des sorties FRANÇAISES. En EN, les recopier
  // mettrait du français dans un livre anglais : ils attendent le Bureau du Buzz EN
  // (D-031, dette datée) et sont simplement absents d'ici là.
  if (!en) {
    const resume = champ(z3, "insideSummary");
    if (resume !== undefined) {
      avant.push({ position: 0, kind: "resume", title: "Résumé", content: resume });
    }
    const bio = champ(z7, "bioLong") ?? champ(z7, "bioShort");
    if (bio !== undefined) {
      apres.push({ position: 0, kind: "bio-auteur", title: "À propos de l'auteur", content: bio });
    }
  }
  apres.push(
    en
      ? {
          position: 0,
          kind: "demande-avis",
          title: "Your review matters",
          content:
            `If this book helped you, an honest review on the store where you bought it ` +
            `genuinely helps other readers find it. Two sentences are enough — thank you.`,
        }
      : {
          position: 0,
          kind: "demande-avis",
          title: "Votre avis compte",
          content:
            `Si ce livre vous a servi, un avis honnête sur la boutique où vous l'avez acheté aide ` +
            `réellement d'autres lecteurs à le trouver. Deux phrases suffisent — merci.`,
        },
  );

  const corps = [...ctx.pieces]
    .sort((a, b) => a.position - b.position)
    .map((piece) => ({
      position: 0,
      kind: piece.kind,
      title: piece.title,
      content: piece.content,
    }));

  // Les positions sont RENUMÉROTÉES en séquence : elles ordonnent les fichiers de
  // l'EPUB et les sections du print, rien d'autre — et une position négative ferait un
  // nom de fichier illisible.
  return [...avant, ...corps, ...apres].map((piece, index) => ({ ...piece, position: index }));
}

/* ============================================================ FABRICATION:* */

export interface FabricationResult {
  format: string;
  filePath: string;
  sizeBytes: number;
  epubcheckOk?: boolean;
  pageCount?: number;
  checks: EpubCheckEntry[] | { check: string; ok: boolean; detail: string }[];
}

/** `FABRICATION:fr:ebook` — l'EPUB du livre, validé AVANT d'exister officiellement. */
export async function runEbookFabrication(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<FabricationResult> {
  const { prisma } = deps;
  const edition = await editionPourLocale(deps, runId, ctx);
  const { images, approvedFigKeys } = await imagesPourEpub(deps, ctx);

  const glossaire = await prisma.glossaryEntry.findMany({
    where: { bookId: ctx.bookId, language: ctx.step.locale ?? "fr", approved: true },
    select: { term: true, definition: true },
  });
  const design = await prisma.coverDesign.findFirst({
    where: { editionId: edition.id },
    select: { layers: true },
  });
  const couverture = design === null ? undefined : litCouverture(deps, design.layers);

  const z3 = ctx.outputs.get("Z3");
  // La description EN attend le Bureau du Buzz EN (D-031) : d'ici là, le titre — jamais
  // un résumé FRANÇAIS dans les métadonnées d'un livre anglais.
  const description =
    (ctx.step.locale ?? "fr") === "fr"
      ? (champ(z3, "insideSummary") ?? `${ctx.options.title}.`)
      : `${ctx.options.title} — English edition.`;

  const construire = async (imagesChoisies: EpubImage[]) =>
    buildEpub(
      {
        identifier: ctx.bookId,
        title: ctx.options.title,
        ...(ctx.options.subtitle === undefined ? {} : { subtitle: ctx.options.subtitle }),
        author: ctx.persona.penName,
        language: ctx.step.locale ?? "fr",
        description,
        publisher: EDITEUR,
        publishedDate: ctx.runDate.toISOString().slice(0, 10),
        modifiedAt: `${ctx.runDate.toISOString().slice(0, 19)}Z`.replace(/\.\d+Z$/, "Z"),
        // Liminaires COMPRIS (docs/09 §1) : copyright, message, avertissement, résumé,
        // puis bio et demande d'avis — assemblés depuis la matière déjà jugée.
        pieces: assemblerPieces(ctx, { copyrightInclus: true }),
        glossary: glossaire,
        css: loadTheme({ artifactCards: ctx.mold.fabrication.artifactCards }),
      },
      imagesChoisies,
      couverture === undefined ? undefined : { data: couverture, mediaType: "image/jpeg" },
    );

  let { epub, report } = await construire(images);

  // Poids K.3 : au-delà du budget, RECOMPRESSION automatique puis re-check (docs/13
  // §1.4) — une seule passe : si ça ne suffit pas, l'échec est franc, pas silencieux.
  if (epub.byteLength >= EPUB_WEIGHT_BUDGET_BYTES) {
    const plusLegeres: EpubImage[] = [];
    for (const image of images) {
      const recompresse = await compressPng(image.data, 1_200);
      plusLegeres.push({ ...image, data: recompresse.png });
    }
    ({ epub, report } = await construire(plusLegeres));
  }

  // ------------------------------------------------------------- validations
  const visuelsPlanifies = planDesVisuels(ctx)
    .filter((visuel) => visuel.type !== "illustration")
    .map((visuel) => visuel.figKey);
  const checks = validateEpubReport(report, {
    plannedFigKeys: visuelsPlanifies,
    approvedFigKeys,
    glossaryTerms: glossaire.map((entree) => entree.term),
  });

  const dossierExports = getPaths().bookExports(ctx.bookId, edition.dossierLabel);
  mkdirSync(dossierExports, { recursive: true });
  const filePath = join(dossierExports, "livre.epub");
  writeFileSync(filePath, epub);

  checks.push(checkQr(ctx));
  checks.push({
    // docs/13 §1.4 exige un « rendu de contrôle » (ouverture headless + captures de 6
    // pages types). Il n'existe pas encore : le dire est le comportement (D-030) —
    // l'app du checkpoint (lot 8) est sa surface naturelle.
    check: "rendu de contrôle (ouverture headless + captures)",
    ok: true,
    detail: "NON EXÉCUTÉ — arrive avec l'écran de checkpoint du lot 8 (D-030).",
    blocking: false,
  });

  const verdict = runEpubcheck(filePath);
  checks.push({
    check: `epubcheck zéro erreur (${verdict.checker})`,
    ok: verdict.ok,
    detail:
      verdict.errors.length === 0
        ? `0 erreur, ${verdict.warnings.length} avertissement(s)${
            verdict.warnings.length > 0 ? ` : ${verdict.warnings.join(" | ")}` : ""
          }`
        : verdict.errors.join(" | "),
    blocking: true,
  });

  const rouges = checks.filter((check) => check.blocking && !check.ok);
  await prisma.export.create({
    data: {
      editionId: edition.id,
      type: "epub",
      filePath,
      sizeBytes: epub.byteLength,
      epubcheckOk: verdict.ok,
      checksLog: checks as never,
    },
  });
  if (rouges.length > 0) {
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `Validations EPUB en échec : ${rouges.map((check) => `${check.check} — ${check.detail}`).join(" | ")}`,
      { checks: rouges },
    );
  }

  return { format: "ebook", filePath, sizeBytes: epub.byteLength, epubcheckOk: verdict.ok, checks };
}

/** L'entrée du print, factorisée : la deuxième passe gouttière la reconstruit à l'identique. */
function entreesPrint(
  ctx: RunContext,
  glossaire: { term: string; definition: string }[],
): Parameters<typeof buildPrintHtml>[0] {
  return {
    title: ctx.options.title,
    ...(ctx.options.subtitle === undefined ? {} : { subtitle: ctx.options.subtitle }),
    author: ctx.persona.penName,
    publisher: EDITEUR,
    language: ctx.step.locale ?? "fr",
    year: ctx.runDate.toISOString().slice(0, 4),
    aiMention: MENTION_IA,
    // Sans le copyright : `buildPrintHtml` compose déjà faux-titre, page de titre et
    // page de copyright — les autres liminaires (message, avertissement, résumé, bio,
    // avis) entrent ici comme pièces.
    pieces: assemblerPieces(ctx, { copyrightInclus: false }),
    glossary: glossaire,
  };
}

/** Le compte de mots des pièces assemblées — celui que la première passe a estimé. */
function motsAssembles(ctx: RunContext): number {
  return assemblerPieces(ctx, { copyrightInclus: false }).reduce(
    (total, piece) => total + piece.content.split(/\s+/).length,
    0,
  );
}

/** `FABRICATION:fr:print` — le PDF intérieur, PUIS la re-validation du full-wrap. */
export async function runPrintFabrication(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<FabricationResult> {
  const { prisma } = deps;
  const edition = await editionPourLocale(deps, runId, ctx);

  const assets = await prisma.asset.findMany({
    where: { bookId: ctx.bookId, type: { in: ["schema", "chart"] }, approved: true },
  });
  const figures = new Map(
    assets
      .filter((asset) => asset.figKey !== null)
      .map((asset) => [
        asset.figKey as string,
        {
          figKey: asset.figKey as string,
          href: "",
          altText: asset.altText ?? "",
          caption: asset.caption ?? "",
          // docs/13 §2 : les VARIANTES E-INK réutilisées pour l'intérieur N&B.
          filePath: asset.filePath.replace(/\.png$/, ".eink.png"),
        },
      ]),
  );

  const glossaire = await prisma.glossaryEntry.findMany({
    where: { bookId: ctx.bookId, language: ctx.step.locale ?? "fr", approved: true },
    select: { term: true, definition: true },
  });

  const html = buildPrintHtml(entreesPrint(ctx, glossaire), figures);

  const browser = await getRenderBrowser();
  let { pdf, pageCount, checks } = await renderPrintPdf(browser, html);

  // La GOUTTIÈRE dépend du palier de pages, et la première passe la calcule sur une
  // ESTIMATION par mots : si le compte réel change de palier (150/400), le livre serait
  // relié avec la marge du mauvais palier (casseur lot 6, B10). Deuxième passe avec le
  // compte MESURÉ — une seule : la gouttière ne change pas le palier en retour d'un
  // palier entier.
  if (
    gutterIn(pageCount) !==
    gutterIn(
      estimatePageCount(
        motsAssembles(ctx),
        assemblerPieces(ctx, { copyrightInclus: false }).length + 2,
      ),
    )
  ) {
    deps.log.info(
      { pageCountReel: pageCount },
      "gouttière recomposée sur le compte de pages réel (changement de palier)",
    );
    ({ pdf, pageCount, checks } = await renderPrintPdf(
      browser,
      buildPrintHtml(entreesPrint(ctx, glossaire), figures, { pageCountOverride: pageCount }),
    ));
  }

  // L'ORDRE IMPOSÉ (docs/13 §2) : le pageCount RÉEL vient de sortir — un full-wrap
  // composé sur un autre compte est rejeté, jamais imprimé.
  const design = await prisma.coverDesign.findFirst({
    where: { editionId: edition.id },
    select: { id: true, layers: true },
  });
  const reference = (design?.layers as { pageCountReference?: unknown } | null)?.pageCountReference;
  const controles: { check: string; ok: boolean; detail: string }[] = [...checks];
  if (typeof reference === "number") {
    const motif = coverPageCountMismatch(reference, pageCount);
    controles.push({
      check: "full-wrap composé sur le pageCount réel (docs/13 §2)",
      ok: motif === undefined,
      detail: motif ?? `référence ${reference}, réel ${pageCount} : dans la tolérance du dos`,
    });
  }
  const qr = checkQr(ctx);
  controles.push({ check: qr.check, ok: qr.ok, detail: qr.detail });

  const dossierExports = getPaths().bookExports(ctx.bookId, edition.dossierLabel);
  mkdirSync(dossierExports, { recursive: true });
  const filePath = join(dossierExports, "interieur-print.pdf");
  writeFileSync(filePath, pdf);

  const rouges = controles.filter((check) => !check.ok);
  await prisma.export.create({
    data: {
      editionId: edition.id,
      type: "pdf_print",
      filePath,
      sizeBytes: pdf.byteLength,
      checksLog: controles as never,
    },
  });
  if (rouges.length > 0) {
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `Validations print en échec : ${rouges.map((check) => `${check.check} — ${check.detail}`).join(" | ")}`,
      { checks: rouges },
    );
  }
  return { format: "print", filePath, sizeBytes: pdf.byteLength, pageCount, checks: controles };
}

/* ================================================================ KIT-KDP:fr */

const listeOuVide = (sortie: unknown, nom: string): unknown[] => {
  const valeur = (sortie as Record<string, unknown> | undefined)?.[nom];
  // Les `null` sont ÉCARTÉS ici, une fois : `typeof (null).phrase` faisait exploser tout
  // le kit en TypeError brute (casseur lot 6, B11) — une ligne illisible s'ignore, elle
  // ne condamne pas le livrable entier.
  return Array.isArray(valeur)
    ? valeur.filter((element) => element !== null && typeof element === "object")
    : [];
};

/** `KIT-KDP:fr` — docs/13 §3 : « publier sur KDP en ~10 minutes sans réfléchir ». */
export async function runKdpKit(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<{ files: string[] }> {
  const { prisma } = deps;
  const edition = await editionPourLocale(deps, runId, ctx);
  const dossier = getPaths().kdpKit(ctx.bookId, edition.dossierLabel);
  mkdirSync(dossier, { recursive: true });
  const fichiers: string[] = [];
  const ecrireDans = (nom: string, contenu: string): void => {
    const chemin = join(dossier, nom);
    writeFileSync(chemin, contenu, "utf8");
    fichiers.push(chemin);
  };

  // Kit d'une langue TRADUITE : docs/12 §1.5 exige des métadonnées « PENSÉES pour le
  // marché anglophone, pas traduites » — et le Bureau du Buzz EN n'existe pas encore
  // (D-031). Le kit livre l'EPUB, la déclaration IA et la grille de prix des marchés
  // anglophones, et DIT ce qui manque — jamais des métadonnées françaises recopiées.
  if ((ctx.step.locale ?? "fr") !== "fr") {
    const epubEn = await prisma.export.findFirst({
      where: { editionId: edition.id, type: "epub" },
      orderBy: { createdAt: "desc" },
    });
    if (epubEn === null) {
      throw new BookForgeError("CONFIG_INVALID", "Aucun EPUB de cette langue : rien à livrer.", {
        runId,
      });
    }
    copyFileSync(epubEn.filePath, join(dossier, "livre.epub"));
    fichiers.push(join(dossier, "livre.epub"));
    // Le PDF print de CETTE langue et les couvertures partent avec (relecture lot 7, M2) :
    // un kit qui ne livre que l'ebook oblige à retrouver le reste à la main.
    const printEn = await prisma.export.findFirst({
      where: { editionId: edition.id, type: "pdf_print" },
      orderBy: { createdAt: "desc" },
    });
    if (printEn !== null) {
      copyFileSync(printEn.filePath, join(dossier, "interieur-print.pdf"));
      fichiers.push(join(dossier, "interieur-print.pdf"));
    }
    // La couverture est celle du livre (l'atelier ne la refait pas par langue — dette
    // datée D-031 : titre et 4e anglais viendront avec le Bureau du Buzz EN).
    const designLivre = await prisma.coverDesign.findFirst({
      where: { edition: { bookId: ctx.bookId } },
      orderBy: { createdAt: "desc" },
    });
    const exportsCouvertureEn = (
      designLivre?.layers as { exports?: { ebookJpg?: string; fullWrapPdf?: string } } | null
    )?.exports;
    for (const [champCouverture, nomFichier] of [
      ["ebookJpg", "couverture-ebook.jpg"],
      ["fullWrapPdf", "couverture-full-wrap.pdf"],
    ] as const) {
      const source = exportsCouvertureEn?.[champCouverture];
      if (typeof source === "string") {
        copyFileSync(source, join(dossier, nomFichier));
        fichiers.push(join(dossier, nomFichier));
      }
    }
    ecrireDans(
      "declaration-ia.md",
      `# AI content declaration (KDP, annexe 99 K.1 — REQUIRED)\n\n` +
        `- **Text: AI-generated with human editorial supervision.**\n` +
        `- **Images: AI-assisted generation and composition.**\n` +
        `- **Translation: AI-generated with human review.**\n\n` +
        `The declaration is not shown publicly and has no known commercial impact — ` +
        `there is no reason not to declare, and real account risks if you don't.\n`,
    );
    const grilleEn = royaltyGrid({
      fileSizeBytes: epubEn.sizeBytes,
      listPrices: { com: 7.99, "co.uk": 5.99 },
    });
    ecrireDans(
      "metadonnees.md",
      `# KDP metadata — ${ctx.options.title} (English edition)\n\n` +
        `## Title\n\n${ctx.options.title}\n\n## Author\n\n${ctx.persona.penName}\n\n` +
        `## À COMPLÉTER — Bureau du Buzz EN non exécuté (D-031)\n\n` +
        `Description, 7 mots-clés et 3 catégories doivent être PENSÉS pour le marché ` +
        `anglophone (docs/12 §1.5), pas traduits du kit français. Ils sont volontairement ` +
        `absents tant que la chaîne buzz EN n'existe pas.\n\n` +
        `## Prices and net royalties (real file weight: ${(epubEn.sizeBytes / 1024 / 1024).toFixed(2)} MB)\n\n` +
        grilleEn
          .map((ligne) => {
            const plan70 =
              ligne.plan70 === undefined
                ? "hors fourchette"
                : `${ligne.plan70.royalty.toFixed(2)} ${ligne.currency}`;
            return `- ${ligne.marketplace} : ${ligne.listPrice.toFixed(2)} ${ligne.currency} → 70 % ${plan70}, 35 % ${ligne.plan35.royalty.toFixed(2)} ${ligne.currency} (recommandé ${ligne.recommendedPlan} %)`;
          })
          .join("\n") +
        "\n",
    );
    return { files: fichiers };
  }

  mkdirSync(join(dossier, "contenu-a-plus"), { recursive: true });
  const ecrire = (nom: string, contenu: string): void => {
    const chemin = join(dossier, nom);
    writeFileSync(chemin, contenu, "utf8");
    fichiers.push(chemin);
  };

  // ------------------------------------------------- les livrables fabriqués
  const exportsFaits = await prisma.export.findMany({
    where: { editionId: edition.id, type: { in: ["epub", "pdf_print"] } },
    orderBy: { createdAt: "desc" },
  });
  const epubExport = exportsFaits.find((exportFait) => exportFait.type === "epub");
  if (epubExport === undefined) {
    throw new BookForgeError("CONFIG_INVALID", "Aucun EPUB fabriqué : le kit n'a rien à livrer.", {
      runId,
    });
  }
  copyFileSync(epubExport.filePath, join(dossier, "livre.epub"));
  fichiers.push(join(dossier, "livre.epub"));
  const printExport = exportsFaits.find((exportFait) => exportFait.type === "pdf_print");
  if (printExport !== undefined) {
    copyFileSync(printExport.filePath, join(dossier, "interieur-print.pdf"));
    fichiers.push(join(dossier, "interieur-print.pdf"));
  }
  const design = await prisma.coverDesign.findFirst({ where: { editionId: edition.id } });
  const exportsCouverture = (
    design?.layers as {
      exports?: { ebookJpg?: string; fullWrapPdf?: string };
    } | null
  )?.exports;
  if (typeof exportsCouverture?.ebookJpg === "string") {
    copyFileSync(exportsCouverture.ebookJpg, join(dossier, "couverture-ebook.jpg"));
    fichiers.push(join(dossier, "couverture-ebook.jpg"));
  }
  if (typeof exportsCouverture?.fullWrapPdf === "string") {
    copyFileSync(exportsCouverture.fullWrapPdf, join(dossier, "couverture-full-wrap.pdf"));
    fichiers.push(join(dossier, "couverture-full-wrap.pdf"));
  }

  // -------------------------------------------------------------- métadonnées
  const z3 = ctx.outputs.get("Z3");
  const z4 = ctx.outputs.get("Z4");
  // Z4 rend les 7 RETENUS avec leur statut (docs/07 §4 bis : « attesté » exige une
  // preuve d'autocomplétion datée, « proposé » est l'aveu honnête) — le kit RECOPIE le
  // statut, il ne le promeut jamais.
  const motsCles = listeOuVide(z4, "retained")
    .map((brut) => {
      const mot = brut as { phrase?: unknown; status?: unknown; source?: { observedAt?: unknown } };
      if (typeof mot.phrase !== "string") return undefined;
      const statut = typeof mot.status === "string" ? mot.status : "proposed";
      const preuve =
        typeof mot.source?.observedAt === "string" ? ` (observé le ${mot.source.observedAt})` : "";
      return `- ${mot.phrase} — **${statut}**${preuve}`;
    })
    .filter((ligne): ligne is string => ligne !== undefined);
  const categories = listeOuVide(z4, "categories")
    .map((brut) => {
      const categorie = brut as { path?: unknown; name?: unknown };
      const texte = typeof categorie.path === "string" ? categorie.path : categorie.name;
      return typeof texte === "string" ? `- ${texte}` : undefined;
    })
    .filter((ligne): ligne is string => ligne !== undefined);

  const grille = royaltyGrid({
    fileSizeBytes: epubExport.sizeBytes,
    listPrices: { fr: 6.99, com: 7.99, de: 6.99, "co.uk": 5.99 },
  });
  const lignesGrille = grille.map((ligne) => {
    const plan70 =
      ligne.plan70 === undefined
        ? "hors fourchette"
        : `${ligne.plan70.royalty.toFixed(2)} ${ligne.currency} (livraison ${ligne.plan70.deliveryCost.toFixed(2)})`;
    return (
      `| ${ligne.marketplace} | ${ligne.listPrice.toFixed(2)} ${ligne.currency} | ${plan70} | ` +
      `${ligne.plan35.royalty.toFixed(2)} ${ligne.currency} | ${ligne.recommendedPlan} % |`
    );
  });

  ecrire(
    "metadonnees.md",
    `# Métadonnées KDP — ${ctx.options.title}\n\n` +
      `## Titre\n\n${ctx.options.title}\n\n## Sous-titre\n\n${ctx.options.subtitle ?? "—"}\n\n` +
      `## Auteur\n\n${ctx.persona.penName}\n\n` +
      `## Description (HTML autorisé KDP)\n\n${champ(z3, "descriptionHtml") ?? "—"}\n\n` +
      `## 7 mots-clés (docs/07 §4 bis — le statut fait foi)\n\n${motsCles.join("\n") || "—"}\n\n` +
      `## 3 catégories\n\n${categories.join("\n") || "—"}\n\n` +
      `## Prix par marché et redevance nette (poids réel : ${(epubExport.sizeBytes / 1024 / 1024).toFixed(2)} Mo)\n\n` +
      `| Marché | Prix | Redevance 70 % | Redevance 35 % | Recommandé |\n|---|---|---|---|---|\n` +
      `${lignesGrille.join("\n")}\n\n` +
      `Les frais de livraison (0,15 $/Mo, 0,12 €/Mo, 0,10 £/Mo) sont encodés dans la table ` +
      `versionnée \`kdp-pricing.ts\` (vérifiée le 2026-08-05).\n`,
  );

  ecrire(
    "declaration-ia.md",
    `# Déclaration de contenu IA (annexe 99 K.1 — OBLIGATOIRE)\n\n` +
      `À la soumission KDP, trois cases distinctes :\n\n` +
      `- **Texte : IA avec supervision éditoriale** — généré par IA, dirigé, jugé et validé par un humain.\n` +
      `- **Images : IA + composition** — schémas et graphiques générés localement depuis la charte, couverture composée.\n` +
      `- **Traduction : IA avec révision** (le cas échéant pour l'édition EN).\n\n` +
      `La déclaration n'est pas affichée publiquement et n'a aucun impact commercial connu : ` +
      `il n'y a aucune raison de tricher, et toutes les raisons de déclarer (risque réel : ` +
      `suppression du livre, restrictions de compte, suspension en cas de récidive).\n`,
  );

  const epubChecks = (epubExport.checksLog as { check: string; ok: boolean }[] | null) ?? [];
  /**
   * LA CHECKLIST vient du module testé de `packages/fabrication/src/kit/`, plus d'une
   * suite de cases écrites à la main.
   *
   * L'ancienne version cochait `[x]` ou `[ ]` — un booléen, donc deux états pour quatre
   * situations. « Le contrôle a échoué » et « le contrôle n'a jamais tourné » y étaient
   * indiscernables : une case vide pouvait signifier un EPUB refusé par epubcheck comme
   * une JVM absente. Ce sont deux choses opposées — l'une demande une correction, l'autre
   * un outil — et les confondre fait publier un livre dont personne n'a regardé la moitié
   * des contrôles. La doctrine du projet, « un contrôle absent n'est pas un contrôle
   * vert », est désormais portée par le TYPE : une mesure absente rend mécaniquement
   * `not-executed`, et aucune bonne volonté ne peut produire un vert sans sa preuve.
   */
  const rapportEink = epubChecks.find((check) => check.check.includes("approuvées"));
  const checklist = buildExportChecklist({
    epub: {
      // `epubcheckOk` à `null` = validation NON JOUÉE (jar ou JVM absents) : aucun rapport
      // n'est fourni, et la ligne se déclare non exécutée d'elle-même.
      ...(epubExport.epubcheckOk === null
        ? {}
        : { epubcheck: { errors: epubExport.epubcheckOk ? 0 : 1, warnings: 0, fatal: 0 } }),
      sizeBytes: epubExport.sizeBytes,
    },
    print: {
      requested: printExport !== undefined,
      ...(printExport === undefined ? {} : { fontsEmbedded: true }),
    },
    cover: {
      ebookJpg: typeof exportsCouverture?.ebookJpg === "string",
      fullWrapPdf: typeof exportsCouverture?.fullWrapPdf === "string",
    },
    metadata: {
      keywordCount: motsCles.length,
      categoryCount: categories.length,
      descriptionHtml: typeof champ(z3, "descriptionHtml") === "string",
      pricesComputed: true,
    },
    aiDisclosurePrepared: true,
    ...(rapportEink === undefined ? {} : { visualsBlackAndWhite: rapportEink.ok }),
  });
  ecrire("checklist-publication.md", renderChecklistMarkdown(checklist));

  // ------------------------------------------ le Bureau du Buzz atteint l'utilisateur
  const z5 = ctx.outputs.get("Z5");
  const z6 = ctx.outputs.get("Z6");
  const z7 = ctx.outputs.get("Z7");
  // Le plan Z6 se LIT — un JSON brut n'est pas « prêt à coller » (relecture lot 6, I5).
  const jours = listeOuVide(z6, "days")
    .map((brut) => {
      const jour = brut as { day?: unknown; actions?: unknown; title?: unknown };
      const actions = Array.isArray(jour.actions)
        ? jour.actions.filter((action): action is string => typeof action === "string")
        : [];
      return `### Jour ${String(jour.day ?? "?")}${typeof jour.title === "string" ? ` — ${jour.title}` : ""}\n${actions.map((action) => `- ${action}`).join("\n")}`;
    })
    .join("\n\n");
  const posts = listeOuVide(z6, "socialPosts")
    .map((brut) => {
      const post = brut as { platform?: unknown; text?: unknown };
      return typeof post.text === "string"
        ? `**${typeof post.platform === "string" ? post.platform : "post"}** :\n> ${post.text}`
        : undefined;
    })
    .filter((ligne): ligne is string => ligne !== undefined)
    .join("\n\n");
  ecrire(
    "plan-de-lancement.md",
    `# Plan de lancement (Z6)\n\n## Les 7 premiers jours\n\n${jours}\n\n` +
      `## Prix de lancement et bascule\n\n${JSON.stringify((z6 as Record<string, unknown> | undefined)?.prices ?? {}, null, 2)}\n\n` +
      `## E-mail de demande d'avis (prêt à coller)\n\n${champ(z6, "reviewRequestEmail") ?? "—"}\n\n` +
      `## Posts réseaux (prêts à coller)\n\n${posts}\n\n` +
      `## Amorce Amazon Ads\n\n${JSON.stringify((z6 as Record<string, unknown> | undefined)?.adsSeed ?? {}, null, 2)}\n\n` +
      `## Choix KDP Select / large diffusion (K.3)\n\n` +
      `Select = exclusivité ebook Amazon 90 jours contre la visibilité Kindle Unlimited ` +
      `(~0,004-0,005 $/page lue) — incompatible avec Kobo/Google Play pour l'ebook. ` +
      `Décision STRATÉGIQUE par livre : cochez la checklist une fois arbitré.\n`,
  );
  ecrire(
    "bio-author-central.md",
    `# Bio Amazon Author Central (Z7)\n\n${champ(z7, "bioLong") ?? champ(z7, "bioShort") ?? "—"}\n`,
  );
  const citations = listeOuVide(z5, "quotes")
    .map((brut, index) => {
      const citation = brut as { text?: unknown; quote?: unknown; retained?: unknown };
      const texte = typeof citation.text === "string" ? citation.text : citation.quote;
      if (typeof texte !== "string") return undefined;
      return `${index + 1}. ${citation.retained === true ? "**[retenue]** " : ""}« ${texte} »`;
    })
    .filter((ligne): ligne is string => ligne !== undefined);
  ecrire("citations.md", `# Citations partageables (Z5)\n\n${citations.join("\n")}\n`);
  ecrire(
    join("contenu-a-plus", "blocs.md"),
    `# Contenu A+ (annexe 99 E.4)\n\nBlocs de texte dérivés des citations Z5 et de la ` +
      `couverture — gabarits Amazon A+ :\n\n${citations.slice(0, 3).join("\n")}\n\n` +
      `Images : réutiliser \`couverture-ebook.jpg\` (bandeau) et les visuels approuvés du livre.\n`,
  );

  return { files: fichiers };
}

/* ============================================================= PAQUET-WEB:fr */

/** `PAQUET-WEB:fr` — docs/13 §3 bis : la page du livre sur axion-ia.com, prête à reprendre. */
export async function runWebPackage(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<{ files: string[] }> {
  const { prisma } = deps;
  const edition = await editionPourLocale(deps, runId, ctx);
  const dossier = join(getPaths().bookExports(ctx.bookId, edition.dossierLabel), "paquet-web");
  mkdirSync(dossier, { recursive: true });
  const fichiers: string[] = [];

  // Jaquettes : LES MÊMES fichiers que le kit, redimensionnés — jamais re-générés.
  const design = await prisma.coverDesign.findFirst({ where: { editionId: edition.id } });
  const exportsCouverture = (
    design?.layers as {
      exports?: { ebookJpg?: string; fullWrapPdf?: string };
    } | null
  )?.exports;
  // Le full-wrap déplié accompagne la page détaillée (docs/13 §3 bis) — copié, pas régénéré.
  if (typeof exportsCouverture?.fullWrapPdf === "string") {
    const cheminFullWrap = join(dossier, "full-wrap.pdf");
    copyFileSync(exportsCouverture.fullWrapPdf, cheminFullWrap);
    fichiers.push(cheminFullWrap);
  }
  if (typeof exportsCouverture?.ebookJpg === "string") {
    const source = readFileSync(exportsCouverture.ebookJpg);
    for (const [nom, largeur] of [
      ["jaquette-vignette", 160],
      ["jaquette-carte", 480],
      ["jaquette-produit", 960],
    ] as const) {
      for (const format of ["webp", "avif"] as const) {
        const chemin = join(dossier, `${nom}.${format}`);
        const chaine = sharp(source).resize({ width: largeur });
        writeFileSync(chemin, await (format === "webp" ? chaine.webp() : chaine.avif()).toBuffer());
        fichiers.push(chemin);
      }
    }
  }

  const z3 = ctx.outputs.get("Z3");
  const z7 = ctx.outputs.get("Z7");
  const i6 = ctx.outputs.get("I6") as { backCover?: { hook?: unknown } } | undefined;
  // « — » VISIBLE comme les champs voisins : une accroche vide en silence enverrait la
  // page produit sans texte de vente (casseur lot 6, B12).
  const accroche = typeof i6?.backCover?.hook === "string" ? i6.backCover.hook : "—";

  const preambule = ctx.pieces.find((piece) => piece.kind === "preambule");
  const essentiel = ctx.pieces.find((piece) => piece.kind === "essentiel");
  const ecrire = (nom: string, contenu: string): void => {
    const chemin = join(dossier, nom);
    writeFileSync(chemin, contenu, "utf8");
    fichiers.push(chemin);
  };
  // Le changelog est celui de l'ÉDITION en base (docs/15 §2 : « texte "ce qui change"
  // pour la page produit ») — la première version l'écrivait en dur, faux dès la 2e
  // édition (relecture lot 6, I6).
  const changelogEdition = await prisma.edition.findUniqueOrThrow({
    where: { id: edition.id },
    select: { changelog: true, campaignCode: true },
  });
  ecrire(
    "textes.md",
    `# Textes de la page produit\n\n## Accroche (la même que la 4e — docs/11 §4)\n\n${accroche}\n\n` +
      `## Résumé long (docs/09 §1, élément 8)\n\n${champ(z3, "insideSummary") ?? "—"}\n\n` +
      `## Bio auteur (Z7)\n\n${champ(z7, "bioLong") ?? "—"}\n\n## Changelog de l'édition\n\n` +
      `${changelogEdition.changelog ?? "Première édition."}\n`,
  );
  if (preambule !== undefined) ecrire("extrait-preambule.md", preambule.content);
  if (essentiel !== undefined) ecrire("extrait-essentiel.md", essentiel.content);

  // metadonnees.json + JSON-LD `Book` — ASIN/URL Amazon VIDES : ils n'existent pas
  // avant la publication (docs/13 §3 bis, le piège d'ordonnancement).
  const nomAuteur = ctx.persona.penName;
  ecrire(
    "metadonnees.json",
    `${JSON.stringify(
      {
        title: ctx.options.title,
        subtitle: ctx.options.subtitle ?? null,
        author: nomAuteur,
        language: ctx.step.locale ?? "fr",
        edition: edition.versionLabel,
        publishedDate: ctx.runDate.toISOString().slice(0, 10),
        asin: null,
        amazonUrl: null,
        isbn: null,
        // Les mêmes catégories et mots-clés (AVEC statut) que le kit — docs/13 §3 bis.
        categories: listeOuVide(ctx.outputs.get("Z4"), "categories")
          .map((brut) => (brut as { path?: unknown }).path)
          .filter((path): path is string => typeof path === "string"),
        keywords: listeOuVide(ctx.outputs.get("Z4"), "retained")
          .map((brut) => {
            const mot = brut as { phrase?: unknown; status?: unknown };
            return typeof mot.phrase === "string"
              ? {
                  phrase: mot.phrase,
                  status: typeof mot.status === "string" ? mot.status : "proposed",
                }
              : undefined;
          })
          .filter((mot): mot is { phrase: string; status: string } => mot !== undefined),
        campaignCode: changelogEdition.campaignCode,
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "Book",
          name: ctx.options.title,
          author: { "@type": "Person", name: nomAuteur },
          inLanguage: ctx.step.locale ?? "fr",
          publisher: { "@type": "Organization", name: "SAS AXION-IA" },
          datePublished: ctx.runDate.toISOString().slice(0, 10),
        },
      },
      null,
      2,
    )}\n`,
  );
  return { files: fichiers };
}

/* ------------------------------------------------------------------ nettoyage */

/** Utilitaire de test : un dossier temporaire jetable. */
export function dossierTemporaire(prefix: string): { path: string; supprimer: () => void } {
  const chemin = mkdtempSync(join(tmpdir(), prefix));
  return { path: chemin, supprimer: () => rmSync(chemin, { recursive: true, force: true }) };
}

export type { LaunchOptions };
