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
  buildPrintHtml,
  coverPageCountMismatch,
  loadTheme,
  renderPrintPdf,
  royaltyGrid,
  runEpubcheck,
  validateEpubReport,
  type EpubCheckEntry,
  type EpubImage,
} from "@bookforge/fabrication";
import { compressPng, getRenderBrowser } from "@bookforge/visuals";
import { planDesVisuels, type RunContext } from "./context";
import type { ExecutorDeps } from "./execute";

/* ================================================================== matière */

interface Edition {
  id: string;
  versionLabel: string;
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
  const edition = await editionDuRun(deps, runId);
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
  const description = champ(z3, "insideSummary") ?? `${ctx.options.title}.`;

  const construire = async (imagesChoisies: EpubImage[]) =>
    buildEpub(
      {
        identifier: ctx.bookId,
        title: ctx.options.title,
        ...(ctx.options.subtitle === undefined ? {} : { subtitle: ctx.options.subtitle }),
        author: ctx.persona.penName,
        language: ctx.step.locale ?? "fr",
        description,
        publisher: "Bee Éditions",
        publishedDate: ctx.runDate.toISOString().slice(0, 10),
        modifiedAt: `${ctx.runDate.toISOString().slice(0, 19)}Z`.replace(/\.\d+Z$/, "Z"),
        pieces: ctx.pieces.map((piece) => ({
          position: piece.position,
          kind: piece.kind,
          title: piece.title,
          content: piece.content,
        })),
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

  const dossierExports = getPaths().bookExports(ctx.bookId, edition.versionLabel);
  mkdirSync(dossierExports, { recursive: true });
  const filePath = join(dossierExports, "livre.epub");
  writeFileSync(filePath, epub);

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

/** `FABRICATION:fr:print` — le PDF intérieur, PUIS la re-validation du full-wrap. */
export async function runPrintFabrication(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<FabricationResult> {
  const { prisma } = deps;
  const edition = await editionDuRun(deps, runId);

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

  const html = buildPrintHtml(
    {
      title: ctx.options.title,
      ...(ctx.options.subtitle === undefined ? {} : { subtitle: ctx.options.subtitle }),
      author: ctx.persona.penName,
      publisher: "Bee Éditions",
      language: ctx.step.locale ?? "fr",
      year: ctx.runDate.toISOString().slice(0, 4),
      aiMention: MENTION_IA,
      pieces: ctx.pieces.map((piece) => ({
        position: piece.position,
        kind: piece.kind,
        title: piece.title,
        content: piece.content,
      })),
      glossary: glossaire,
    },
    figures,
  );

  const browser = await getRenderBrowser();
  const { pdf, pageCount, checks } = await renderPrintPdf(browser, html);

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

  const dossierExports = getPaths().bookExports(ctx.bookId, edition.versionLabel);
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
  return Array.isArray(valeur) ? valeur : [];
};

/** `KIT-KDP:fr` — docs/13 §3 : « publier sur KDP en ~10 minutes sans réfléchir ». */
export async function runKdpKit(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<{ files: string[] }> {
  const { prisma } = deps;
  const edition = await editionDuRun(deps, runId);
  const dossier = getPaths().kdpKit(ctx.bookId, edition.versionLabel);
  mkdirSync(dossier, { recursive: true });
  mkdirSync(join(dossier, "contenu-a-plus"), { recursive: true });
  const fichiers: string[] = [];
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
  const coche = (fait: boolean): string => (fait ? "[x]" : "[ ]");
  ecrire(
    "checklist-publication.md",
    `# Checklist de publication (annexe 99 K.6)\n\n` +
      `- ${coche(epubExport.epubcheckOk === true)} EPUB zéro erreur epubcheck (vérifié automatiquement)\n` +
      `- [ ] Rendu validé Kindle Previewer — liseuse/tablette/téléphone, clair/sombre (N.8, manuel)\n` +
      `- ${coche(epubExport.sizeBytes < EPUB_WEIGHT_BUDGET_BYTES)} Poids < 5 Mo (${(epubExport.sizeBytes / 1024 / 1024).toFixed(2)} Mo)\n` +
      `- ${coche(epubChecks.some((check) => check.check.includes("approuvées") && check.ok))} Visuels lisibles en N&B (J11 + e-ink mesuré)\n` +
      `- ${coche(typeof exportsCouverture?.ebookJpg === "string")} Couverture ebook conforme (1600×2560 portrait)\n` +
      `- [x] Déclaration IA préparée (declaration-ia.md)\n` +
      `- ${coche(motsCles.length === 7 && categories.length === 3)} Métadonnées complètes (7 mots-clés : ${motsCles.length}, 3 catégories : ${categories.length})\n` +
      `- [x] Prix par marché calculés (metadonnees.md, poids réel)\n` +
      `- [ ] Choix Select / large diffusion arbitré (plan-de-lancement.md)\n` +
      `- [ ] GPSR renseigné dans le compte KDP (print, une fois)\n` +
      `- [ ] Pas plus de 3 titres publiés ce jour (K.2)\n`,
  );

  // ------------------------------------------ le Bureau du Buzz atteint l'utilisateur
  const z5 = ctx.outputs.get("Z5");
  const z6 = ctx.outputs.get("Z6");
  const z7 = ctx.outputs.get("Z7");
  ecrire(
    "plan-de-lancement.md",
    `# Plan de lancement (Z6)\n\n${JSON.stringify(z6 ?? {}, null, 2)}\n`,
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
  const edition = await editionDuRun(deps, runId);
  const dossier = join(getPaths().bookExports(ctx.bookId, edition.versionLabel), "paquet-web");
  mkdirSync(dossier, { recursive: true });
  const fichiers: string[] = [];

  // Jaquettes : LES MÊMES fichiers que le kit, redimensionnés — jamais re-générés.
  const design = await prisma.coverDesign.findFirst({ where: { editionId: edition.id } });
  const exportsCouverture = (
    design?.layers as {
      exports?: { ebookJpg?: string; fullWrapPdf?: string };
    } | null
  )?.exports;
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
  const accroche = typeof i6?.backCover?.hook === "string" ? i6.backCover.hook : "";

  const preambule = ctx.pieces.find((piece) => piece.kind === "preambule");
  const essentiel = ctx.pieces.find((piece) => piece.kind === "essentiel");
  const ecrire = (nom: string, contenu: string): void => {
    const chemin = join(dossier, nom);
    writeFileSync(chemin, contenu, "utf8");
    fichiers.push(chemin);
  };
  ecrire(
    "textes.md",
    `# Textes de la page produit\n\n## Accroche (la même que la 4e — docs/11 §4)\n\n${accroche}\n\n` +
      `## Résumé long (docs/09 §1, élément 8)\n\n${champ(z3, "insideSummary") ?? "—"}\n\n` +
      `## Bio auteur (Z7)\n\n${champ(z7, "bioLong") ?? "—"}\n\n## Changelog de l'édition\n\nPremière édition.\n`,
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
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "Book",
          name: ctx.options.title,
          author: { "@type": "Person", name: nomAuteur },
          inLanguage: ctx.step.locale ?? "fr",
          publisher: { "@type": "Organization", name: "Bee Éditions" },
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
