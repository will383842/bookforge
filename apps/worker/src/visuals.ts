/**
 * L'atelier images et le studio couverture branchés au pipeline (docs/11).
 *
 * Cinq exécuteurs : rendu d'un schéma (`RENDU:visuel:n`), rendu d'un graphique
 * (`RENDU:graphique:n`), contrôle J11 avec ses trois essais et son gabarit de secours
 * (`I5`), composition + invariants + exports de la couverture (`COUVERTURE`), et le
 * regard J11 sur le full-wrap déplié (`J11-COUVERTURE`). La MÉCANIQUE (rendus, couleurs,
 * invariants, exports) vit dans `@bookforge/visuals` et `@bookforge/fabrication` ; ce
 * fichier lit la base, appelle, écrit — rien d'autre.
 */

import type { LlmResult } from "@bookforge/llm";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import {
  BookForgeError,
  artDirectionSchema,
  chartSpecSchema,
  coverDirectionsSchema,
  DEFAULT_JUDGE_THRESHOLD,
  diagramSpecSchema,
  getRuntime,
  getPaths,
  visualVerdictSchema,
  type ArtDirection,
  type ChartSpec,
  type CoverDirections,
  type DiagramSpec,
  type PlannedVisual,
  type VisualVerdict,
  plafondDeMentions,
} from "@bookforge/shared";
import { DEFAULT_TRIM, estimatePageCount, formatDuLivre } from "@bookforge/fabrication";
import {
  applyCharteToSvg,
  buildFallbackSvg,
  libellesDeSecours,
  compareCoverGeometry,
  composeCover,
  composeCouvertureComplete,
  jugerCouvertureComplete,
  exportEbookJpg,
  exportFullWrapPdf,
  exportFullWrapPng,
  type expectedCoverGeometry,
  expectedCoverGeometryForFormat,
  fondImporteEnSvg,
  getRenderBrowser,
  renderChartPng,
  renderMermaidSvg,
  runCoverInvariants,
  svgToPngViaNavigateur,
  toEinkVariant,
  uriDeDonnees,
  verifyChartFacts,
  wcagContrastRatio,
  CHARTE_AXION,
  choisirArchetype,
  disposerBlocs,
  harmoniserDirection,
  melangeHex,
} from "@bookforge/visuals";
import { compilePrompt } from "@bookforge/prompts";
import {
  optionsDeDessinDuLivre,
  planDesVisuels,
  POSITION_CHAPITRE_1,
  resolveVariables,
  visuelPlanifie,
  type RunContext,
} from "./context";
import { chapitresSansMarque, compterMarque, nomAuteurAffiche } from "./clarte/controles-marque";
import {
  DessinARefaireError,
  consigneDuSchema,
  contexteDuJugeSchema,
  rendreSchema,
  schemaVisuelSchema,
  sortieSchemaSchema,
  type SchemaVisuel,
  type SortieSchema,
} from "./clarte/schemas";
import {
  MAX_REFUS_SCHEMA,
  empreintePassage,
  figKeysEcartees,
  memeFigureEcartee,
  passageDeLaFigure,
  retirerSchemaDuLivre,
  schemaAuDela,
} from "./clarte/schemas-livre";
import { erreurQuota } from "./arret-argent";
import { neutraliserReponses } from "./run";
import {
  dessinsRefusesDe,
  exigerPromptConforme,
  reponseDejaPayee,
  specialiser,
  type ExecutorDeps,
} from "./execute";

/* ================================================================== outillage */

/** J11 suit le seuil commun (docs/08 §1), SURCHARGEABLE par le moule comme tout juge. */
function seuilJ11(ctx: RunContext): number {
  return (
    ctx.mold.judges.find((juge) => juge.judgeKey === "J11-visuel")?.threshold ??
    DEFAULT_JUDGE_THRESHOLD
  );
}

/**
 * Trois RÉGÉNÉRATIONS avec correctifs, pas une de plus (docs/11 §1.4, annexe F.3) —
 * soit quatre jugements au maximum : le premier, puis un par prompt corrigé. La
 * relecture du lot (I2) a attrapé la confusion « 3 jugements = 2 régénérations ».
 */
const MAX_VISUAL_REGENERATIONS = 3;
const MAX_VISUAL_JUDGMENTS = 1 + MAX_VISUAL_REGENERATIONS;

function chargerCharte(ctx: RunContext): ArtDirection {
  const parse = artDirectionSchema.safeParse(ctx.outputs.get("I1"));
  if (!parse.success) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `La charte I1 est illisible : ${parse.error.issues[0]?.message ?? "forme inattendue"}.`,
      { step: ctx.step.key },
    );
  }
  return parse.data;
}

/** Dossier des visuels du livre — créé au premier rendu. */
function dossierVisuels(bookId: string): string {
  const dossier = join(getPaths().bookAssets(bookId), "visuels");
  mkdirSync(dossier, { recursive: true });
  return dossier;
}

/**
 * Le dossier des fichiers de couverture. SANS locale : celui du livre — la langue source,
 * et les chemins historiques que J11 et les designs archivés connaissent. AVEC locale :
 * le sous-dossier d'une langue TRADUITE (D-100) — chaque langue a sa géométrie (le dos
 * suit SA pagination) et, depuis D-098, possiblement sa propre image importée.
 */
function dossierCouverture(bookId: string, locale?: string): string {
  const racine = join(getPaths().bookAssets(bookId), "couverture");
  const dossier = locale === undefined ? racine : join(racine, locale);
  mkdirSync(dossier, { recursive: true });
  return dossier;
}

interface FichiersVisuel {
  svgPath: string;
  pngPath: string;
  einkPath: string;
  einkContrast: number;
  einkReadable: boolean;
}

/**
 * Écrit SVG + PNG 300 DPI + variante e-ink, et rend leurs chemins et la mesure.
 *
 * La rasterisation passe par le NAVIGATEUR, pas par sharp : les libellés d'un schéma
 * mermaid sont un `<tspan>` par mot, positionnés par la mise en page du moteur de rendu.
 * resvg ne la fait pas et colle les mots — « Trois copies au total » devenait
 * « Troiscopiesautotal ». Le SVG écrit à côté reste, lui, parfaitement portable.
 */
/**
 * Une clé de figure sûre pour NOMMER un fichier : lettres, chiffres, `_` et `-`, 64 signes au plus.
 * Plus large que `figKeySchema` (qui garde les clés existantes valides) mais jamais un séparateur
 * de chemin, un point ni un espace : vérifiée AVANT toute écriture (PR 61, point 9).
 */
const FIGKEY_FICHIER = /^[A-Za-z0-9_-]{1,64}$/;
function exigerFigKeyDeFichier(figKey: string): void {
  if (!FIGKEY_FICHIER.test(figKey)) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Clé de figure refusée pour nommer un fichier : « ${figKey.slice(0, 80)} » (lettres, chiffres, _ et -, 64 signes au plus).`,
      {},
    );
  }
}

/**
 * Écrit les trois fichiers d'un dessin SOUS UN NOM TEMPORAIRE, appelle `avantRenommage` (où
 * l'appelant remet `approved` à faux), PUIS renomme. Une coupure entre l'écriture et le
 * renommage laisse l'ancienne image en place, jamais une image neuve encore « approuvée ».
 */
export async function ecrireFichiersDepuisSvg(
  bookId: string,
  figKey: string,
  svg: string,
  avantRenommage?: (fichiers: FichiersVisuel) => Promise<void>,
): Promise<FichiersVisuel> {
  exigerFigKeyDeFichier(figKey);
  const dossier = dossierVisuels(bookId);
  const svgPath = join(dossier, `${figKey}.svg`);
  const pngPath = join(dossier, `${figKey}.png`);
  const einkPath = join(dossier, `${figKey}.eink.png`);
  const png = await svgToPngViaNavigateur(await getRenderBrowser(), svg);
  const eink = await toEinkVariant(png);
  const marque = `.tmp-${process.pid}-${Date.now().toString(36)}`;
  const temporaires: [string, string][] = [
    [`${svgPath}${marque}`, svgPath],
    [`${pngPath}${marque}`, pngPath],
    [`${einkPath}${marque}`, einkPath],
  ];
  try {
    writeFileSync(`${svgPath}${marque}`, svg, "utf8");
    writeFileSync(`${pngPath}${marque}`, png);
    writeFileSync(`${einkPath}${marque}`, eink.png);
    const fichiers: FichiersVisuel = {
      svgPath,
      pngPath,
      einkPath,
      einkContrast: eink.contrastRatio,
      einkReadable: eink.readable,
    };
    if (avantRenommage !== undefined) await avantRenommage(fichiers);
    for (const [temporaire, final] of temporaires) renameSync(temporaire, final);
    return fichiers;
  } catch (erreur) {
    for (const [temporaire] of temporaires) rmSync(temporaire, { force: true });
    throw erreur;
  }
}

/**
 * Le même ordre sûr que pour un schéma : fichiers sous un nom temporaire, `avantRenommage` (où
 * l'appelant remet `approved` à faux), PUIS renommage. Une coupure au milieu laisse l'ancienne
 * image, jamais une image neuve encore « approuvée ».
 */
export async function ecrireFichiersDepuisPng(
  bookId: string,
  figKey: string,
  png: Buffer,
  avantRenommage?: () => Promise<void>,
): Promise<Omit<FichiersVisuel, "svgPath">> {
  exigerFigKeyDeFichier(figKey);
  const dossier = dossierVisuels(bookId);
  const pngPath = join(dossier, `${figKey}.png`);
  const einkPath = join(dossier, `${figKey}.eink.png`);
  const eink = await toEinkVariant(png);
  const marque = `.tmp-${process.pid}-${Date.now().toString(36)}`;
  const temporaires: [string, string][] = [
    [`${pngPath}${marque}`, pngPath],
    [`${einkPath}${marque}`, einkPath],
  ];
  try {
    writeFileSync(`${pngPath}${marque}`, png);
    writeFileSync(`${einkPath}${marque}`, eink.png);
    if (avantRenommage !== undefined) await avantRenommage();
    for (const [temporaire, final] of temporaires) renameSync(temporaire, final);
  } catch (erreur) {
    for (const [temporaire] of temporaires) rmSync(temporaire, { force: true });
    throw erreur;
  }
  return { pngPath, einkPath, einkContrast: eink.contrastRatio, einkReadable: eink.readable };
}

/** Upsert d'un `Asset` par (livre, figKey) — la table n'a pas de contrainte unique. */
async function upsertAsset(
  deps: ExecutorDeps,
  data: {
    bookId: string;
    figKey: string;
    chapterPosition: number | null;
    type: string;
    source: string;
    sourceCode: string | null;
    filePath: string;
    altText: string | null;
    caption: string | null;
    einkChecked: boolean;
  },
): Promise<string> {
  const existant = await deps.prisma.asset.findFirst({
    where: { bookId: data.bookId, figKey: data.figKey },
    select: { id: true },
  });
  if (existant !== null) {
    await deps.prisma.asset.update({
      where: { id: existant.id },
      data: {
        type: data.type,
        source: data.source,
        sourceCode: data.sourceCode,
        filePath: data.filePath,
        altText: data.altText,
        caption: data.caption,
        einkChecked: data.einkChecked,
        // Un nouveau rendu invalide l'approbation précédente : J11 juge des pixels, pas
        // une intention, et les pixels viennent de changer.
        approved: false,
      },
    });
    return existant.id;
  }
  const cree = await deps.prisma.asset.create({
    data: { ...data, approved: false },
    select: { id: true },
  });
  return cree.id;
}

/* ======================================================== rendu d'un schéma (I2) */

export interface RenderResult {
  sansObjet: boolean;
  /** `clarte-1` : la figure a été retirée du texte (refus du concepteur, ou au-delà du plafond). */
  retire?: boolean;
  refus?: string;
  figKey?: string;
  assetId?: string;
  einkContrast?: number;
  einkReadable?: boolean;
}

/**
 * `RENDU:visuel:n` — le n-ième SCHÉMA du plan A5, rendu par la chaîne de docs/11 §1.2 :
 * mermaid → SVG → charte (marges, police) → PNG 300 DPI + variante e-ink.
 */
export async function runVisualRender(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  n: number,
): Promise<RenderResult> {
  const visuel = visuelPlanifie(ctx, `RENDU:visuel:${n}`);
  if (visuel === undefined) {
    // Créneau du plan statique au-delà de ce qu'A5 a planifié (D-028) : sans objet.
    return { sansObjet: true };
  }
  // « clarte-1 » (6.2-B2) : le modèle de 6.2-A remplace Mermaid.
  if (ctx.options.chaine === "clarte-1") return rendreSchemaClarte(deps, runId, ctx, n, visuel);
  const spec = exigerSpecSchema(ctx, n);
  const charte = chargerCharte(ctx);
  const browser = await getRenderBrowser();
  const svg = applyCharteToSvg(await renderMermaidSvg(browser, spec, charte), charte);
  const fichiers = await ecrireFichiersDepuisSvg(ctx.bookId, spec.figKey, svg);
  const assetId = await upsertAsset(deps, {
    bookId: ctx.bookId,
    figKey: spec.figKey,
    chapterPosition: visuel.chapterPosition,
    type: "schema",
    source: "mermaid",
    sourceCode: spec.mermaid,
    filePath: fichiers.pngPath,
    altText: spec.altText,
    caption: spec.caption,
    einkChecked: fichiers.einkReadable,
  });
  deps.log.info(
    { runId, figKey: spec.figKey, contrast: fichiers.einkContrast },
    "schéma rendu (SVG + PNG 300 DPI + e-ink)",
  );
  return {
    sansObjet: false,
    figKey: spec.figKey,
    assetId,
    einkContrast: fichiers.einkContrast,
    einkReadable: fichiers.einkReadable,
  };
}

function exigerSpecSchema(ctx: RunContext, n: number): DiagramSpec {
  const parse = diagramSpecSchema.safeParse(ctx.outputs.get(`I2:visuel:${n}`));
  if (!parse.success) {
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `La spec du schéma I2:visuel:${n} est illisible : ${parse.error.issues[0]?.message ?? "?"}.`,
      { step: ctx.step.key },
    );
  }
  return parse.data;
}

/* ======================================================== rendu du graphique (I3) */

/**
 * `RENDU:graphique:n` — la spec Chart.js du n-ième `I3:graphique:n`, GARDÉE PAR LES FAITS
 * avant tout rendu (docs/11 §1.3 : « les données viennent EXCLUSIVEMENT de `Fact` — vérifié
 * mécaniquement »), puis rendue en Chromium 2x + variante e-ink.
 *
 * Le rang `n` est ce que DT-20 a apporté : le rendu ne connaissait que « le graphique » du
 * livre, au singulier, et un moule qui en planifiait trois n'en produisait qu'un.
 */
export async function runChartRender(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  n: number,
): Promise<RenderResult> {
  const visuel = visuelPlanifie(ctx, `RENDU:graphique:${n}`);
  if (visuel === undefined) return { sansObjet: true };

  const parse = chartSpecSchema.safeParse(ctx.outputs.get(`I3:graphique:${n}`));
  if (!parse.success) {
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `La spec du graphique I3:graphique:${n} est illisible : ${parse.error.issues[0]?.message ?? "?"}.`,
      { step: ctx.step.key },
    );
  }
  const spec = parse.data;

  // La garde des faits : les identifiants viennent de la sortie R2 — la même source que
  // le persisteur des `Fact` et que le plan A5.
  const violations = verifyChartFacts(spec, idsDesFaits(ctx));
  if (violations.length > 0) {
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `Graphique « ${spec.figKey} » : chiffres non sourcés — ${violations.join(" | ")}`,
      { step: ctx.step.key, violations },
    );
  }

  const charte = chargerCharte(ctx);
  const browser = await getRenderBrowser();
  const png = await renderChartPng(browser, spec, charte);
  const fichiers = await ecrireFichiersDepuisPng(ctx.bookId, spec.figKey, png, async () => {
    // L'approbation tombe AVANT que les nouveaux pixels remplacent les anciens.
    await deps.prisma.asset.updateMany({
      where: { bookId: ctx.bookId, figKey: spec.figKey },
      data: { approved: false },
    });
  });
  const assetId = await upsertAsset(deps, {
    bookId: ctx.bookId,
    figKey: spec.figKey,
    chapterPosition: visuel.chapterPosition,
    type: "chart",
    source: "chartjs",
    sourceCode: JSON.stringify(spec),
    filePath: fichiers.pngPath,
    altText: spec.altText,
    caption: spec.caption,
    einkChecked: fichiers.einkReadable,
  });
  deps.log.info({ runId, figKey: spec.figKey }, "graphique rendu (Chromium 2x + e-ink)");
  return {
    sansObjet: false,
    figKey: spec.figKey,
    assetId,
    einkContrast: fichiers.einkContrast,
    einkReadable: fichiers.einkReadable,
  };
}

function idsDesFaits(ctx: RunContext): Set<string> {
  const r2 = ctx.outputs.get("R2") as { facts?: unknown } | undefined;
  const ids = new Set<string>();
  if (Array.isArray(r2?.facts)) {
    for (const brut of r2.facts) {
      const fait = brut as { id?: unknown };
      if (typeof fait.id === "string") ids.add(fait.id);
    }
  }
  return ids;
}

/* ==================================================== contrôle J11 (I5, docs/11 §1.4) */

export interface J11Result {
  controlled: number;
  approved: number;
  regenerated: number;
  fallbacks: number;
}

/**
 * Le contrôle J11 : chaque image RENDUE est notée (lisibilité 3 s, charte, e-ink) ; un
 * refus déclenche jusqu'à 3 régénérations AVEC les correctifs du juge ; au bout, le
 * gabarit de secours — « jamais de trou dans le livre ».
 *
 * Idempotence : un `Asset` déjà `approved` n'est pas rejugé ; les verdicts déjà rendus
 * comptent dans les essais — une pause quota au milieu reprend exactement où elle a coupé.
 */
export async function runJ11Control(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<J11Result> {
  // « clarte-1 » (6.2-B2) : jamais de gabarit de secours ; trois refus = retrait de la figure.
  if (ctx.options.chaine === "clarte-1") return runJ11ControlClarte(deps, runId, ctx);
  const { prisma } = deps;
  const assets = await prisma.asset.findMany({
    where: { bookId: ctx.bookId, type: { in: ["schema", "chart"] } },
    orderBy: { figKey: "asc" },
  });
  const visuels = planDesVisuels(ctx);
  const resultat: J11Result = { controlled: 0, approved: 0, regenerated: 0, fallbacks: 0 };

  for (const asset of assets) {
    if (asset.approved) {
      resultat.approved += 1;
      continue;
    }
    const figKey = asset.figKey;
    if (figKey === null) continue;
    const visuel = visuels.find((candidate) => candidate.figKey === figKey);
    if (visuel === undefined) continue;
    resultat.controlled += 1;

    const dejaRendus = await prisma.verdict.findMany({
      where: { runId, targetType: "asset", targetId: figKey },
      orderBy: { loop: "asc" },
    });
    let essai = dejaRendus.reduce((max, verdict) => Math.max(max, verdict.loop), 0);
    let brief: string | undefined = undefined;

    let approuve = false;
    while (!approuve && essai < MAX_VISUAL_JUDGMENTS) {
      essai += 1;
      const verdict = await jugerImage(deps, runId, ctx, {
        target: "visuel-interne",
        figKey,
        visuel,
        imagePath: asset.filePath,
        // La variante e-ink est JOINTE : J11 déclare `einkReadable`, et un juge qui
        // déclare la lisibilité en niveaux de gris sans avoir vu les niveaux de gris
        // jugerait de mémoire (annexe F.2 ; relecture lot 5, M3).
        einkPath: asset.filePath.replace(/\.png$/, ".eink.png"),
        attempt: essai,
      });
      await prisma.verdict.create({
        data: {
          runId,
          judgeKey: "J11-visuel",
          language: ctx.step.locale ?? "fr",
          targetType: "asset",
          targetId: figKey,
          loop: essai,
          score: verdict.overall,
          charges: verdict.charges as never,
          passed: verdict.passed,
        },
      });

      if (verdict.passed && verdict.decision === "accepter") {
        await prisma.asset.update({
          where: { id: asset.id },
          data: { approved: true, einkChecked: verdict.einkReadable },
        });
        resultat.approved += 1;
        approuve = true;
        break;
      }
      if (verdict.decision === "replier-sur-gabarit") break;

      // Régénération AVEC les correctifs — un essai sans consignes reproduirait le défaut.
      brief = verdict.regenerationBrief ?? verdict.charges[0]?.correction;
      if (essai < MAX_VISUAL_JUDGMENTS) {
        await regenererVisuel(deps, runId, ctx, asset.type, figKey, brief);
        resultat.regenerated += 1;
      }
    }

    if (!approuve) {
      // docs/11 §1.4 : « sinon fallback : schéma SVG simplifié depuis un gabarit maîtrisé
      // (jamais de trou dans le livre) ». Le gabarit est accepté PAR CONSTRUCTION — c'est
      // sa raison d'être — et la trace du repli reste dans les verdicts.
      await replierSurGabarit(deps, ctx, figKey, visuel);
      resultat.fallbacks += 1;
    }
  }
  return resultat;
}

/* ============================================ schémas en « clarte-1 » (6.2-B2, D-197) */

function passageDuVisuel(ctx: RunContext, visuel: PlannedVisual): string {
  const piece = ctx.pieces.find(
    (p) => p.position === POSITION_CHAPITRE_1 + visuel.chapterPosition - 1,
  );
  return passageDeLaFigure(piece?.content ?? "", visuel.figKey);
}

/**
 * Le passage d'une figure tel qu'il est EN BASE maintenant. Les retraits de l'étape réécrivent
 * des chapitres : l'empreinte d'un schéma gardé se calcule sur ce texte-là, sinon CONTROLE-SCHEMAS
 * rejugerait un schéma que personne n'a ciblé (PR 61, 2e passage, point 7).
 */
async function passageApresRetraits(
  deps: ExecutorDeps,
  ctx: RunContext,
  visuel: PlannedVisual,
): Promise<string> {
  const chapitre = await deps.prisma.chapter.findFirst({
    where: {
      bookId: ctx.bookId,
      language: "fr",
      position: POSITION_CHAPITRE_1 + visuel.chapterPosition - 1,
    },
    select: { currentVersion: { select: { content: true } } },
  });
  return chapitre?.currentVersion === null || chapitre === null
    ? passageDuVisuel(ctx, visuel)
    : passageDeLaFigure(chapitre.currentVersion?.content ?? "", visuel.figKey);
}

/** Le schéma du modèle gardé dans `Asset.sourceCode` (JSON), ou `undefined` si illisible. */
function schemaDeLAsset(asset: { sourceCode: string | null }): SchemaVisuel | undefined {
  if (asset.sourceCode === null) return undefined;
  try {
    const lu = schemaVisuelSchema.safeParse(JSON.parse(asset.sourceCode));
    return lu.success ? lu.data : undefined;
  } catch {
    return undefined;
  }
}

/** `RENDU:visuel:n` en `clarte-1` : le modèle de 6.2-A, dessiné pour le papier réel du livre. */
async function rendreSchemaClarte(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  n: number,
  visuel: PlannedVisual,
): Promise<RenderResult> {
  const { prisma } = deps;
  const existant = await prisma.asset.findFirst({
    where: { bookId: ctx.bookId, figKey: visuel.figKey },
    select: { type: true },
  });
  // Déjà écarté : un rejeu du rendu ne ressuscite pas une figure sortie du texte.
  if (
    existant?.type === "schema_ecarte" &&
    memeFigureEcartee(ctx.figuresEcartees, visuel.figKey, visuel.singleMessage)
  ) {
    // Si un rédacteur a remis la balise dans le texte, on la retire encore (sans effet sinon).
    await retirerSchemaDuLivre(prisma, {
      bookId: ctx.bookId,
      raison: "il avait déjà été écarté du livre et ne revient pas",
      figKey: visuel.figKey,
      message: visuel.singleMessage,
    });
    return { sansObjet: true, retire: true, figKey: visuel.figKey };
  }
  if (schemaAuDela(n)) {
    await retirerSchemaDuLivre(prisma, {
      bookId: ctx.bookId,
      raison: "le livre ne garde que huit schémas au plus",
      figKey: visuel.figKey,
      message: visuel.singleMessage,
    });
    deps.log.info({ runId, figKey: visuel.figKey }, "schéma au-delà du plafond : retiré du texte");
    return { sansObjet: true, retire: true, figKey: visuel.figKey };
  }
  const lu = sortieSchemaSchema.safeParse(ctx.outputs.get(`I2:visuel:${n}`));
  if (!lu.success) {
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `La sortie du schéma I2:visuel:${n} est illisible : ${lu.error.issues[0]?.message ?? "?"}.`,
      { step: ctx.step.key },
    );
  }
  const sortie: SortieSchema = lu.data;
  if ("refus" in sortie) {
    await retirerSchemaDuLivre(prisma, {
      bookId: ctx.bookId,
      raison: "le concepteur a jugé que le passage n'en avait pas besoin",
      figKey: visuel.figKey,
      message: visuel.singleMessage,
    });
    deps.log.info({ runId, figKey: visuel.figKey }, "schéma refusé par le concepteur : retiré");
    return { sansObjet: true, retire: true, refus: sortie.refus, figKey: visuel.figKey };
  }
  const rendu = await rendreSchema(sortie.schema, optionsDeDessinDuLivre(ctx), {
    ...(deps.controlerSchema === undefined ? {} : { controler: deps.controlerSchema }),
  });
  if (!rendu.ok) {
    // Un défaut de dessin (pas une panne) : même règle des trois essais qu'à I2. Les deux premiers
    // rejouent l'étape (elle reste en attente), le troisième retire, le livre continue. Seuls les
    // dessins REFUSÉS se comptent, dans `output` (comme à I2) : `attempt` compte aussi les pannes.
    const etat = await prisma.stepState.findUnique({
      where: { runId_stepKey: { runId, stepKey: ctx.step.key } },
      select: { output: true },
    });
    const essai = dessinsRefusesDe(etat?.output) + 1;
    if (essai < MAX_REFUS_SCHEMA) {
      await prisma.stepState.update({
        where: { runId_stepKey: { runId, stepKey: ctx.step.key } },
        data: { output: { figKey: visuel.figKey, dessinsRefuses: essai } },
      });
      throw new DessinARefaireError(
        `Dessin impossible ${essai}/${MAX_REFUS_SCHEMA} — ${rendu.consigne}`,
      );
    }
    await retirerSchemaDuLivre(prisma, {
      bookId: ctx.bookId,
      raison: "le schéma n'a pas pu être dessiné correctement",
      figKey: visuel.figKey,
      message: visuel.singleMessage,
    });
    deps.log.warn(
      { runId, figKey: visuel.figKey },
      `schéma impossible à dessiner : ${rendu.consigne}`,
    );
    return { sansObjet: true, retire: true, refus: rendu.consigne, figKey: visuel.figKey };
  }
  let assetId = "";
  const fichiers = await ecrireFichiersDepuisSvg(
    ctx.bookId,
    visuel.figKey,
    rendu.svg,
    async (prevus) => {
      // `approved` repasse à faux AVANT que les nouveaux fichiers prennent la place des anciens.
      assetId = await upsertAsset(deps, {
        bookId: ctx.bookId,
        figKey: visuel.figKey,
        chapterPosition: visuel.chapterPosition,
        type: "schema",
        source: "modele",
        sourceCode: JSON.stringify(sortie),
        filePath: prevus.pngPath,
        altText: sortie.schema.altText.texte,
        caption: sortie.schema.legende.texte,
        einkChecked: prevus.einkReadable,
      });
    },
  );
  deps.log.info({ runId, figKey: visuel.figKey }, "schéma dessiné (modèle, PNG 300 DPI + e-ink)");
  return {
    sansObjet: false,
    figKey: visuel.figKey,
    assetId,
    einkContrast: fichiers.einkContrast,
    einkReadable: fichiers.einkReadable,
  };
}

/**
 * Redemande le schéma avec les correctifs du juge, le dessine et met l'asset à jour.
 * `refus` : le concepteur renonce, ou le nouveau dessin ne se dessine pas — la figure sera retirée.
 */
async function regenererSchemaClarte(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  asset: { id: string; figKey: string | null },
  visuel: PlannedVisual,
  brief: string | undefined,
  /** Clé distincte par essai : la régénération 1 et la 2 ne se confondent jamais au journal. */
  suffixeCle: string,
): Promise<"ok" | "refus" | { impossible: string }> {
  const template = deps.templates.get("I2-concepteur-schema");
  if (template === undefined || asset.figKey === null) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Régénération impossible pour ${visuel.figKey}.`,
      {},
    );
  }
  const rang = planDesVisuels(ctx)
    .filter((v) => v.type === "schema")
    .findIndex((v) => v.figKey === visuel.figKey);
  const stepCle = `I2:visuel:${rang + 1}`;
  const format = optionsDeDessinDuLivre(ctx);
  const compiled = [
    consigneDuSchema({
      figKey: visuel.figKey,
      message: visuel.singleMessage,
      passage: passageDuVisuel(ctx, visuel),
      motsDuPassage: [],
      aRaccourcir: brief ?? "Corriger les reproches du juge visuel.",
    }),
    "",
    "## Papier du livre",
    `Colonne de ${format.largeurMm.toFixed(1)} mm de large, ${format.hauteurMaxMm.toFixed(1)} mm de haut au plus.`,
  ].join("\n");
  const stepKey = `${stepCle}:regen:${suffixeCle}`;
  // Une régénération déjà payée (coupure après la réponse) est relue du journal, pas repayée.
  const dejaPayee =
    deps.reutiliserReponses === true
      ? await reponseDejaPayee(deps.prisma, {
          runId,
          stepKey,
          promptKey: "I2-concepteur-schema",
          compiled,
          outputSchema: sortieSchemaSchema,
        })
      : undefined;
  const result: LlmResult<unknown> =
    dejaPayee !== undefined
      ? {
          ok: true,
          data: dejaPayee,
          usage: {
            durationMs: 0,
            resolvedModel: "reponse-reutilisee",
            fellBack: false,
            schemaRetries: 0,
            networkRetries: 0,
          },
        }
      : await deps.gateway.run({
          promptKey: "I2-concepteur-schema",
          compiled,
          model: template.model,
          outputSchema: sortieSchemaSchema,
          meta: { runId, stepKey, context: `Régénération J11 — ${visuel.figKey}` },
          priority: "background",
        });
  if (!result.ok) {
    if (result.failure.kind === "quota_exhausted") {
      throw erreurQuota(`Quota atteint (régénération ${visuel.figKey}).`, {}, result.failure);
    }
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `Régénération de ${visuel.figKey} : ${result.failure.message}`,
      {},
    );
  }
  const sortie = result.data as SortieSchema;
  // Le concepteur qui renonce : le schéma est retiré. Une mauvaise clé ou un dessin impossible
  // n'est PAS une renonciation : cela compte un essai, le retrait vient après trois seulement.
  if ("refus" in sortie) return "refus";
  if (sortie.figKey !== visuel.figKey) {
    return {
      impossible: `Le schéma porte la clé « ${sortie.figKey} » : ce créneau est celui de « ${visuel.figKey} ».`,
    };
  }
  const rendu = await rendreSchema(sortie.schema, format, {
    ...(deps.controlerSchema === undefined ? {} : { controler: deps.controlerSchema }),
  });
  if (!rendu.ok) return { impossible: rendu.consigne };
  await ecrireFichiersDepuisSvg(ctx.bookId, visuel.figKey, rendu.svg, async (prevus) => {
    await deps.prisma.asset.update({
      where: { id: asset.id },
      data: {
        source: "modele",
        sourceCode: JSON.stringify(sortie),
        filePath: prevus.pngPath,
        altText: sortie.schema.altText.texte,
        caption: sortie.schema.legende.texte,
        einkChecked: prevus.einkReadable,
        approved: false,
      },
    });
  });
  return "ok";
}

/**
 * LA décision d'acceptation d'une image : le seuil franchi ET la décision « accepter ». Une seule
 * fonction, pour le moment (approbation) comme pour la reprise (verdict relu en base) : un
 * verdict « passed » avec une autre décision est refusé dans les deux cas (PR 61, 2e passage, 8).
 */
const imageAcceptee = (v: { passed: boolean; decision: string }): boolean =>
  v.passed && v.decision === "accepter";

/** Marque, dans les reproches stockés, que le juge a demandé le repli : la reprise retire sans régénérer. */
const MARQUE_REPLI = { decision: "replier-sur-gabarit" } as const;
const RAISON_REPLI =
  "le juge de l'image a demandé un dessin que le modèle ne sait pas faire, et un schéma de secours est exclu";
const repliDemande = (charges: unknown): boolean =>
  Array.isArray(charges) &&
  charges.some((c) => (c as { decision?: unknown } | null)?.decision === MARQUE_REPLI.decision);

/** Le correctif du premier reproche d'un verdict stocké (même texte à la reprise qu'au premier passage). */
function briefDesCharges(charges: unknown): string | undefined {
  if (!Array.isArray(charges)) return undefined;
  const premier = charges[0] as { correction?: unknown } | undefined;
  return typeof premier?.correction === "string" && premier.correction !== ""
    ? premier.correction
    : undefined;
}

interface AssetAJuger {
  id: string;
  type: string;
  figKey: string | null;
  filePath: string;
  sourceCode: string | null;
  approved?: boolean;
}

/**
 * Juge UNE image jusqu'à l'approbation ou au retrait. Les verdicts déjà rendus (`cible`) comptent :
 * une pause au milieu reprend là où elle a coupé. Trois refus (ou « replier-sur-gabarit ») =
 * retrait de la figure, texte et asset en une transaction ; JAMAIS de gabarit de secours.
 */
async function jugerJusquAuRetrait(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  asset: AssetAJuger,
  visuel: PlannedVisual,
  options: { cible: string; suffixeEtape?: string; passage: string; resultat: J11Result },
): Promise<"approuve" | "retire"> {
  const { prisma } = deps;
  const figKey = visuel.figKey;
  const dejaRendus = await prisma.verdict.findMany({
    where: { runId, targetType: "asset", targetId: options.cible },
    orderBy: { loop: "asc" },
  });
  // Un verdict « passed » déjà en base vaut approbation, même au 3e essai : jamais de nouvel appel.
  if (dejaRendus.some((v) => v.passed)) {
    if (!asset.approved) {
      await prisma.asset.update({ where: { id: asset.id }, data: { approved: true } });
    }
    return "approuve";
  }
  let essai = dejaRendus.reduce((max, v) => Math.max(max, v.loop), 0);
  // Coupure entre un refus et la régénération : on reprend à la régénération, sans rejuger la
  // même image ni compter un refus de plus. Le brief vient du verdict stocké, donc la demande est
  // identique et la réponse déjà payée est relue.
  const repliDejaDemande = repliDemande(dejaRendus[dejaRendus.length - 1]?.charges);
  let aRegenerer = essai > 0 && essai < MAX_REFUS_SCHEMA && !repliDejaDemande;
  let brief: string | undefined = briefDesCharges(dejaRendus[dejaRendus.length - 1]?.charges);
  // Pourquoi la figure partira, si elle part : écrit au journal du livre à chaque retrait.
  let raisonDuRetrait = "le juge de l'image l'a refusé trois fois de suite";
  if (repliDejaDemande) raisonDuRetrait = RAISON_REPLI;

  while (!repliDejaDemande) {
    if (aRegenerer) {
      const refait =
        asset.type === "schema"
          ? await regenererSchemaClarte(
              deps,
              runId,
              ctx,
              asset,
              visuel,
              brief,
              `${options.cible}:${essai}`,
            )
          : (await regenererVisuel(
              deps,
              runId,
              ctx,
              asset.type,
              figKey,
              brief,
              `${options.cible}:${essai}`,
            ),
            "ok");
      options.resultat.regenerated += 1;
      aRegenerer = false;
      if (refait === "refus") {
        raisonDuRetrait = "le concepteur a renoncé à le redessiner";
        break;
      }
      if (typeof refait === "object") {
        // Dessin impossible : un essai de plus, écrit comme un verdict refusé (il survit à la
        // coupure et se relit à la reprise, avec son correctif), sans jugement ni appel de juge.
        essai += 1;
        brief = refait.impossible;
        await prisma.verdict.create({
          data: {
            runId,
            judgeKey: "J11-visuel",
            language: ctx.step.locale ?? "fr",
            targetType: "asset",
            targetId: options.cible,
            loop: essai,
            score: 0,
            charges: [{ correction: refait.impossible }] as never,
            passed: false,
          },
        });
        if (essai >= MAX_REFUS_SCHEMA) {
          raisonDuRetrait = "il n'a pas pu être redessiné correctement après trois essais";
          break;
        }
        aRegenerer = true;
        continue;
      }
      const frais = await prisma.asset.findFirst({ where: { id: asset.id } });
      if (frais !== null)
        asset = { ...asset, filePath: frais.filePath, sourceCode: frais.sourceCode };
    }
    if (essai >= MAX_REFUS_SCHEMA) break;
    essai += 1;
    // Le juge voit le passage et, pour un schéma, les autres schémas du livre.
    const courant = asset.type === "schema" ? schemaDeLAsset(asset) : undefined;
    let contexteSchema: string | undefined;
    if (courant !== undefined) {
      const autres = (
        await prisma.asset.findMany({
          where: { bookId: ctx.bookId, type: "schema" },
          orderBy: { figKey: "asc" },
        })
      ).flatMap((a) => (a.id === asset.id ? [] : [schemaDeLAsset(a)]));
      contexteSchema = contexteDuJugeSchema({
        passage: options.passage,
        schema: courant,
        autres: autres.filter((a): a is SchemaVisuel => a !== undefined),
      });
    }
    const verdict = await jugerImage(deps, runId, ctx, {
      target: "visuel-interne",
      figKey,
      visuel: {
        ...visuel,
        passage: options.passage,
        ...(contexteSchema === undefined ? {} : { contexteSchema }),
      },
      imagePath: asset.filePath,
      einkPath: asset.filePath.replace(/\.png$/, ".eink.png"),
      attempt: essai,
      ...(options.suffixeEtape === undefined ? {} : { suffixeEtape: options.suffixeEtape }),
    });
    const donneesVerdict = {
      runId,
      judgeKey: "J11-visuel",
      language: ctx.step.locale ?? "fr",
      targetType: "asset",
      targetId: options.cible,
      loop: essai,
      score: verdict.overall,
      charges: (verdict.decision === "replier-sur-gabarit"
        ? [...verdict.charges, MARQUE_REPLI]
        : verdict.charges) as never,
      passed: imageAcceptee(verdict),
    };
    if (imageAcceptee(verdict)) {
      // Le verdict et `approved` s'écrivent ensemble : jamais l'un sans l'autre après une coupure.
      await prisma.$transaction([
        prisma.verdict.create({ data: donneesVerdict }),
        prisma.asset.update({
          where: { id: asset.id },
          data: { approved: true, einkChecked: verdict.einkReadable },
        }),
      ]);
      return "approuve";
    }
    await prisma.verdict.create({ data: donneesVerdict });
    if (verdict.decision === "replier-sur-gabarit") {
      raisonDuRetrait = RAISON_REPLI;
      break;
    }
    brief = briefDesCharges(verdict.charges) ?? verdict.regenerationBrief;
    aRegenerer = essai < MAX_REFUS_SCHEMA;
  }
  const r = await retirerSchemaDuLivre(prisma, {
    bookId: ctx.bookId,
    figKey,
    raison: raisonDuRetrait,
    message: visuel.singleMessage,
  });
  deps.log.warn(
    { figKey, renvoiIntrouvable: r.renvoiIntrouvable, legendeIncertaine: r.legendeIncertaine },
    "figure retirée du livre après les refus du juge visuel",
  );
  return "retire";
}

export interface J11ResultClarte extends J11Result {
  /** Empreinte du passage jugé de chaque figure gardée (relue par CONTROLE-SCHEMAS). */
  passages: Record<string, string>;
  /** Figures retirées du livre (relues en base : sûr après une coupure). */
  retires: string[];
}

async function runJ11ControlClarte(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<J11ResultClarte> {
  const { prisma } = deps;
  const assets = await prisma.asset.findMany({
    where: { bookId: ctx.bookId, type: { in: ["schema", "chart"] } },
    orderBy: { figKey: "asc" },
  });
  const visuels = planDesVisuels(ctx);
  const resultat: J11ResultClarte = {
    controlled: 0,
    approved: 0,
    regenerated: 0,
    fallbacks: 0,
    passages: {},
    retires: [],
  };
  for (const asset of assets) {
    const figKey = asset.figKey;
    if (figKey === null) continue;
    const visuel = visuels.find((candidate) => candidate.figKey === figKey);
    if (visuel === undefined) continue;
    const passage = passageDuVisuel(ctx, visuel);
    if (asset.approved) {
      resultat.approved += 1;
      resultat.passages[figKey] = empreintePassage(passage);
      continue;
    }
    resultat.controlled += 1;
    const issue = await jugerJusquAuRetrait(deps, runId, ctx, asset, visuel, {
      cible: figKey,
      passage,
      resultat,
    });
    if (issue === "approuve") {
      resultat.approved += 1;
      resultat.passages[figKey] = empreintePassage(passage);
    }
  }
  for (const figKey of Object.keys(resultat.passages)) {
    const visuel = visuels.find((candidate) => candidate.figKey === figKey);
    if (visuel !== undefined) {
      resultat.passages[figKey] = empreintePassage(await passageApresRetraits(deps, ctx, visuel));
    }
  }
  resultat.retires = await figKeysEcartees(prisma, ctx.bookId);
  return resultat;
}

export interface ControleSchemasResult {
  passages: Record<string, string>;
  rejuges: string[];
  retires: string[];
}

/**
 * `CONTROLE-SCHEMAS` : après l'assemblage, les passes globales et le double jury, le texte autour
 * d'un schéma a pu changer. Un schéma dont l'empreinte de passage est celle déjà jugée n'est pas
 * rejugé (aucun appel) ; les autres repassent devant le juge d'image, avec le nouveau passage.
 */
export async function runControleSchemas(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<ControleSchemasResult> {
  const { prisma } = deps;
  const lirePassages = (cle: string): Record<string, string> => {
    const brut = (ctx.outputs.get(cle) as { passages?: unknown } | undefined)?.passages;
    return brut !== null && typeof brut === "object" ? (brut as Record<string, string>) : {};
  };
  // La dernière empreinte jugée : celle de ce contrôle s'il a déjà tourné, sinon celle d'I5.
  const jugees = { ...lirePassages("I5"), ...lirePassages("CONTROLE-SCHEMAS") };
  const assets = await prisma.asset.findMany({
    where: { bookId: ctx.bookId, type: "schema" },
    orderBy: { figKey: "asc" },
  });
  const visuels = planDesVisuels(ctx);
  const sortie: ControleSchemasResult = { passages: {}, rejuges: [], retires: [] };
  const resultat: J11Result = { controlled: 0, approved: 0, regenerated: 0, fallbacks: 0 };
  for (const asset of assets) {
    const figKey = asset.figKey;
    if (figKey === null) continue;
    const visuel = visuels.find((candidate) => candidate.figKey === figKey);
    if (visuel === undefined) continue;
    const passage = passageDuVisuel(ctx, visuel);
    const empreinte = empreintePassage(passage);
    if (jugees[figKey] === empreinte && asset.approved) {
      sortie.passages[figKey] = empreinte;
      continue;
    }
    sortie.rejuges.push(figKey);
    const issue = await jugerJusquAuRetrait(deps, runId, ctx, asset, visuel, {
      cible: `${figKey}:controle:${empreinte.slice(0, 12)}`,
      suffixeEtape: "-controle",
      passage,
      resultat,
    });
    if (issue === "approuve") sortie.passages[figKey] = empreinte;
  }
  for (const figKey of Object.keys(sortie.passages)) {
    const visuel = visuels.find((candidate) => candidate.figKey === figKey);
    if (visuel !== undefined) {
      sortie.passages[figKey] = empreintePassage(await passageApresRetraits(deps, ctx, visuel));
    }
  }
  sortie.retires = await figKeysEcartees(prisma, ctx.bookId);
  return sortie;
}

/** Compile I5 et fait juger UNE image par J11 (multimodal, pièce jointe). */
async function jugerImage(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  input: {
    target: "visuel-interne" | "couverture-depliee";
    figKey: string;
    visuel: PlannedVisual | { title: string; singleMessage: string } | Record<string, unknown>;
    imagePath: string;
    /** `-controle` : contrôle tardif des schémas (6.2-B2), dont la clé d'étape reste distincte. */
    suffixeEtape?: string;
    /** Variante niveaux de gris, jointe quand elle existe (annexe F.2). */
    einkPath?: string;
    attempt: number;
    coverRules?: string;
  },
): Promise<VisualVerdict> {
  const template = deps.templates.get("I5-juge-visuel");
  if (template === undefined) {
    throw new BookForgeError("CONFIG_INVALID", "Gabarit I5-juge-visuel introuvable.", {});
  }
  const LOCALES = new Set([
    "target",
    "figKey",
    "visualBrief",
    "coverRules",
    "threshold",
    "attempt",
  ]);
  const standard = resolveVariables(
    template.variables.filter((name) => !LOCALES.has(name)),
    ctx,
  );
  const values: Record<string, string> = {
    ...standard,
    target: input.target,
    figKey: input.figKey,
    visualBrief: JSON.stringify(input.visuel, null, 2),
    coverRules:
      input.coverRules ??
      "(sans objet — visuel interne : lisibilité en 3 secondes, message unique, charte, e-ink)",
    threshold: String(seuilJ11(ctx)),
    attempt: String(input.attempt),
  };
  const compiled = specialiser(compilePrompt(template, { values }), ctx.outputs.get("S2"));
  const stepKey = `J11${input.suffixeEtape ?? ""}:${input.figKey}:essai:${input.attempt}`;
  exigerPromptConforme(template, compiled, stepKey);
  const result = await deps.gateway.run({
    promptKey: "I5-juge-visuel",
    compiled: compiled.content,
    model: template.model,
    outputSchema: visualVerdictSchema,
    attachments: [
      { type: "image", path: input.imagePath },
      ...(input.einkPath !== undefined && existsSync(input.einkPath)
        ? [{ type: "image", path: input.einkPath } as const]
        : []),
    ],
    meta: { runId, stepKey, context: `Contrôle J11 — ${stepKey}` },
    priority: "background",
  });
  if (!result.ok) {
    if (result.failure.kind === "quota_exhausted") {
      throw erreurQuota(`Quota atteint pendant ${stepKey}.`, { stepKey }, result.failure);
    }
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `J11 n'a pas rendu de verdict exploitable (${stepKey}) : ${result.failure.message}`,
      { stepKey },
    );
  }
  return result.data as VisualVerdict;
}

/** Re-appelle I2 ou I3 avec les correctifs du juge, puis re-rend les fichiers. */
async function regenererVisuel(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  type: string,
  figKey: string,
  brief: string | undefined,
  /** `clarte-1` : clé distincte par essai. Absent = ancienne chaîne, clé fixe, jamais relue. */
  suffixeCle?: string,
): Promise<void> {
  const visuels = planDesVisuels(ctx);
  if (type === "schema") {
    const rang = visuels.filter((v) => v.type === "schema").findIndex((v) => v.figKey === figKey);
    const stepCle = `I2:visuel:${rang + 1}`;
    const template = deps.templates.get("I2-concepteur-schema");
    if (template === undefined || rang === -1) {
      throw new BookForgeError("CONFIG_INVALID", `Régénération impossible pour ${figKey}.`, {});
    }
    const ctxDuVisuel: RunContext = { ...ctx, step: { ...ctx.step, key: stepCle } };
    const standard = resolveVariables(
      template.variables.filter((name) => name !== "visualBrief"),
      ctxDuVisuel,
    );
    const visuel = visuels.find((v) => v.figKey === figKey);
    const values: Record<string, string> = {
      ...standard,
      visualBrief: JSON.stringify(
        { ...visuel, regenerationBrief: brief ?? "Corriger les reproches du juge visuel." },
        null,
        2,
      ),
    };
    const compiled = specialiser(compilePrompt(template, { values }), ctx.outputs.get("S2"));
    exigerPromptConforme(template, compiled, `${stepCle}:regen`);
    const result = await deps.gateway.run({
      promptKey: "I2-concepteur-schema",
      compiled: compiled.content,
      model: template.model,
      outputSchema: diagramSpecSchema,
      meta: { runId, stepKey: `${stepCle}:regen`, context: `Régénération J11 — ${figKey}` },
      priority: "background",
    });
    if (!result.ok) {
      if (result.failure.kind === "quota_exhausted") {
        throw erreurQuota(`Quota atteint (régénération ${figKey}).`, {}, result.failure);
      }
      throw new BookForgeError(
        "LLM_OUTPUT_INVALID",
        `Régénération de ${figKey} : ${result.failure.message}`,
        {},
      );
    }
    const spec = result.data as DiagramSpec;
    const charte = chargerCharte(ctx);
    const browser = await getRenderBrowser();
    const svg = applyCharteToSvg(await renderMermaidSvg(browser, spec, charte), charte);
    const fichiers = await ecrireFichiersDepuisSvg(ctx.bookId, figKey, svg);
    await majAssetApresRendu(deps, ctx.bookId, figKey, spec.mermaid, fichiers.einkReadable);
    return;
  }

  // Graphique : même circuit via I3, et même arithmétique de rang que les schémas — depuis
  // DT-20, `I3:graphique:n` désigne le n-ième graphique et non « le » graphique du livre.
  const rangGraphique = visuels
    .filter((v) => v.type === "chart")
    .findIndex((v) => v.figKey === figKey);
  const template = deps.templates.get("I3-concepteur-graphique");
  if (template === undefined || rangGraphique === -1) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Régénération impossible pour le graphique ${figKey}.`,
      {},
    );
  }
  const stepGraphique = `I3:graphique:${rangGraphique + 1}`;
  const ctxDuVisuel: RunContext = { ...ctx, step: { ...ctx.step, key: stepGraphique } };
  const standard = resolveVariables(
    template.variables.filter((name) => name !== "visualBrief"),
    ctxDuVisuel,
  );
  const visuel = visuels.find((v) => v.figKey === figKey);
  const values: Record<string, string> = {
    ...standard,
    visualBrief: JSON.stringify(
      { ...visuel, regenerationBrief: brief ?? "Corriger les reproches du juge visuel." },
      null,
      2,
    ),
  };
  const compiled = specialiser(compilePrompt(template, { values }), ctx.outputs.get("S2"));
  // Une clé par essai en `clarte-1` (comme `regenererSchemaClarte`) : deux régénérations aux
  // reproches identiques ne se confondent pas. L'ancienne chaîne garde sa clé et ne relit rien.
  const stepKeyRegen =
    ctx.options.chaine === "clarte-1" && suffixeCle !== undefined
      ? `${stepGraphique}:regen:${suffixeCle}`
      : `${stepGraphique}:regen`;
  exigerPromptConforme(template, compiled, stepKeyRegen);
  // Une régénération déjà payée (coupure après la réponse) est relue du journal, pas repayée.
  const dejaPayee =
    deps.reutiliserReponses === true && ctx.options.chaine === "clarte-1"
      ? await reponseDejaPayee(deps.prisma, {
          runId,
          stepKey: stepKeyRegen,
          promptKey: "I3-concepteur-graphique",
          compiled: compiled.content,
          outputSchema: chartSpecSchema,
        })
      : undefined;
  const result: LlmResult<unknown> =
    dejaPayee !== undefined
      ? {
          ok: true,
          data: dejaPayee,
          usage: {
            durationMs: 0,
            resolvedModel: "reponse-reutilisee",
            fellBack: false,
            schemaRetries: 0,
            networkRetries: 0,
          },
        }
      : await deps.gateway.run({
          promptKey: "I3-concepteur-graphique",
          compiled: compiled.content,
          model: template.model,
          outputSchema: chartSpecSchema,
          meta: {
            runId,
            stepKey: stepKeyRegen,
            context: `Régénération J11 — ${figKey}`,
          },
          priority: "background",
        });
  if (!result.ok) {
    if (result.failure.kind === "quota_exhausted") {
      throw erreurQuota(`Quota atteint (régénération ${figKey}).`, {}, result.failure);
    }
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `Régénération de ${figKey} : ${result.failure.message}`,
      {},
    );
  }
  const spec = result.data as ChartSpec;
  const violations = verifyChartFacts(spec, idsDesFaits(ctx));
  if (violations.length > 0) {
    // Une réponse jugée mauvaise ne doit pas être resservie à la reprise : elle perd son droit
    // d'être relue AVANT l'erreur (même geste que `controlerStructure`, 2.4-b).
    if (ctx.options.chaine === "clarte-1") {
      await neutraliserReponses(deps.prisma, runId, stepKeyRegen, {
        promptKey: "I3-concepteur-graphique",
      });
    }
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `Régénération de ${figKey} : chiffres non sourcés — ${violations.join(" | ")}`,
      { violations },
    );
  }
  const charte = chargerCharte(ctx);
  const browser = await getRenderBrowser();
  const png = await renderChartPng(browser, spec, charte);
  const fichiers = await ecrireFichiersDepuisPng(ctx.bookId, figKey, png);
  await majAssetApresRendu(deps, ctx.bookId, figKey, JSON.stringify(spec), fichiers.einkReadable);
}

async function majAssetApresRendu(
  deps: ExecutorDeps,
  bookId: string,
  figKey: string,
  sourceCode: string,
  einkReadable: boolean,
): Promise<void> {
  const asset = await deps.prisma.asset.findFirst({ where: { bookId, figKey } });
  if (asset === null) return;
  await deps.prisma.asset.update({
    where: { id: asset.id },
    data: { sourceCode, einkChecked: einkReadable, approved: false },
  });
}

/** Le gabarit de secours — docs/11 §1.4, « jamais de trou dans le livre ». */
async function replierSurGabarit(
  deps: ExecutorDeps,
  ctx: RunContext,
  figKey: string,
  visuel: PlannedVisual,
): Promise<void> {
  const charte = chargerCharte(ctx);
  const asset = await deps.prisma.asset.findFirst({ where: { bookId: ctx.bookId, figKey } });
  /**
   * Les libellés viennent du DERNIER CODE RENDU, pas du titre et du message (D-092).
   *
   * L'ancienne composition empilait `[titre, message tronqué à 60 signes, « Voir le texte
   * ci-contre »]` : le titre recopié dans l'image alors que la légende le porte déjà, une
   * phrase coupée en plein mot, et un renvoi qui n'est pas une information. Trois boîtes,
   * zéro sens — et le juge de maquette les acceptait d'office, puisque le gabarit est le
   * filet et non un candidat. Sept figures du « Second » sont sorties comme ça.
   *
   * Le code refusé, lui, portait les vraies étapes. Un rendu jugé imparfait vaut mieux que
   * son propre titre répété.
   */
  const svg = buildFallbackSvg(
    { labels: libellesDeSecours(asset?.sourceCode ?? null, visuel.singleMessage) },
    charte,
  );
  const fichiers = await ecrireFichiersDepuisSvg(ctx.bookId, figKey, svg);
  if (asset === null) return;
  await deps.prisma.asset.update({
    where: { id: asset.id },
    data: {
      source: "svg_template",
      sourceCode: svg,
      filePath: fichiers.pngPath,
      einkChecked: fichiers.einkReadable,
      // Le gabarit est accepté par construction — c'est le filet, pas un candidat.
      approved: true,
    },
  });
  deps.log.warn({ figKey }, "visuel replié sur le gabarit de secours après 3 refus J11");
}

/* ================================================== couverture (docs/11 §3-§4) */

export interface CoverResult {
  pageCountReference: number;
  spineTextAllowed: boolean;
  files: { svg: string; ebookJpg: string; fullWrapPdf: string; fullWrapPng: string };
  invariants: "verts";
  direction: string;
  /**
   * Ce que la couverture ne garantit PAS, quand elle passe quand même. Aujourd hui un seul
   * cas : l identite de demonstration du mode simule (invariant 8). Une couverture qui part
   * avec une reserve doit la porter jusqu a l ecran, sinon la reserve n existe pas.
   */
  reserve?: string;
}

/**
 * La composition I6 — celle du run courant, ou à défaut celle du dernier run qui l'a produite.
 *
 * **Pourquoi la seconde moitié existe.** `ctx.outputs` ne porte que les sorties DU RUN EN
 * COURS (`stepOutputs`, run.ts). Un run partiel `refabricate` ne réexécute aucune étape LLM,
 * donc pas I6 : sans ce repli, l'étape `COUVERTURE` d'une re-fabrication échouerait
 * systématiquement sur « la composition I6 est illisible », alors que la composition existe,
 * archivée, à un run de distance. C'est le prix de la recomposition de couverture que
 * docs/15 §1 réclame (« couverture changée … 2 minutes, zéro LLM ») : recomposer sans
 * repayer la conception.
 *
 * Ce repli ne DEVINE rien — il relit une sortie d'étape réellement produite pour ce livre, et
 * la repasse par son schéma comme n'importe quelle frontière. Si le livre n'a jamais eu de
 * composition I6, l'échec reste franc.
 */
async function chargerI6(deps: ExecutorDeps, ctx: RunContext): Promise<CoverDirections> {
  const brut = ctx.outputs.has("I6")
    ? ctx.outputs.get("I6")
    : await derniereCompositionI6(deps, ctx);
  const parse = coverDirectionsSchema.safeParse(brut);
  if (!parse.success) {
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `La composition I6 est illisible : ${parse.error.issues[0]?.message ?? "forme inattendue"}.`,
      { step: ctx.step.key },
    );
  }
  return parse.data;
}

/**
 * Le fond importé par l'utilisateur pour ce livre, prêt à être posé — ou `undefined`.
 *
 * On le lit par l'ASSET lié au `CoverDesign` de l'édition courante, et pas par un chemin
 * deviné : c'est le lien que l'écran d'import a posé, et c'est lui qui dit quelle image
 * l'utilisateur a choisie parmi celles qu'il a pu essayer.
 *
 * Un fichier disparu ne fait PAS échouer la couverture : on journalise et on retombe sur le
 * fond génératif. Un livre entier bloqué parce qu'une image a été déplacée serait une
 * punition sans rapport avec la faute — et le fond génératif est un vrai fond, pas un
 * pis-aller vide.
 */
/**
 * L'image que le livre RETIENT pour sa couverture — fond ou couverture complète — avec le
 * type d'asset qui dit le mode. `undefined` si aucun import n'a été retenu.
 *
 * On cherche le `CoverDesign` le plus récemment TOUCHÉ qui retient un fond, sur TOUTES
 * les éditions du livre — jamais « le design de la dernière édition créée ». La couverture
 * est unique par livre, mais les designs vivent par édition : quand une traduction crée
 * une édition APRÈS celle où l'utilisateur a déposé son image (EN 1.1 créée deux minutes
 * après FR 1.1, vu sur le livre pilote), le design de la dernière édition n'a aucun fond,
 * et l'image déposée était silencieusement remplacée par le fond génératif.
 */
async function fondRetenuDuLivre(
  deps: ExecutorDeps,
  bookId: string,
  language?: string,
): Promise<{ filePath: string; type: string } | undefined> {
  const design = await deps.prisma.coverDesign.findFirst({
    // Le filtre de LANGUE (D-100) : une image déposée sur l'édition anglaise habille la
    // couverture anglaise, jamais la française — et réciproquement. Sans langue, le
    // dernier geste du livre gagne, toutes langues confondues (la langue source).
    where: {
      edition: { bookId, ...(language === undefined ? {} : { language }) },
      chosenBgAssetId: { not: null },
    },
    orderBy: { updatedAt: "desc" },
    select: { chosenBgAsset: { select: { filePath: true, type: true } } },
  });
  const asset = design?.chosenBgAsset;
  if (asset === null || asset === undefined) return undefined;
  return { filePath: asset.filePath, type: asset.type };
}

/** Le MIME d'un fichier image importé, déduit de son extension. */
function mimeDuFichier(chemin: string): string {
  const extension = chemin.slice(chemin.lastIndexOf(".") + 1).toLowerCase();
  return extension === "png" ? "image/png" : extension === "webp" ? "image/webp" : "image/jpeg";
}

async function chargerFondImporte(
  deps: ExecutorDeps,
  bookId: string,
  geometry: Parameters<typeof fondImporteEnSvg>[1],
  language?: string,
): Promise<string | undefined> {
  const retenu = await fondRetenuDuLivre(deps, bookId, language);
  if (retenu === undefined) return undefined;
  const chemin = retenu.filePath;
  if (!existsSync(chemin)) {
    deps.log.warn({ bookId, chemin }, "fond importé introuvable : retour au fond génératif");
    return undefined;
  }
  return fondImporteEnSvg(uriDeDonnees(mimeDuFichier(chemin), readFileSync(chemin)), geometry);
}

/**
 * La DERNIÈRE composition I6 archivée pour ce livre.
 *
 * Un run partiel — recomposition après import de fond, refabrication — ne porte AUCUNE
 * sortie d exécution : ses étapes amont ne tournent pas. Sans ce repli, toute
 * recomposition mourait sur « composition I6 illisible », c est-à-dire sur l absence d une
 * étape qu on avait justement décidé de ne pas repayer. La sortie archivée EST la
 * composition : c est le même objet, lu en base au lieu d être lu en mémoire.
 */
async function derniereCompositionI6(deps: ExecutorDeps, ctx: RunContext): Promise<unknown> {
  const etat = await deps.prisma.stepState.findFirst({
    where: { stepKey: "I6", status: "done", run: { bookId: ctx.bookId } },
    orderBy: { updatedAt: "desc" },
    select: { output: true },
  });
  return etat?.output ?? undefined;
}

/** Le contenu d'une couche telle qu'I6 l'a ÉCRITE — la matière, jamais sa géométrie. */
function texteDeBloc(
  blocks: readonly { layer: string; kind: string; content?: string }[],
  layer: string,
): string | undefined {
  const bloc = blocks.find((b) => b.layer === layer && b.kind === "text");
  const texte = bloc?.content?.trim();
  return texte !== undefined && texte.length > 0 ? texte : undefined;
}

/**
 * Le nom de plume tel qu'il doit paraître. On le relit à la SOURCE (page auteur Z7, sinon
 * le persona) plutôt que dans ce que le modèle a recopié : un nom d'auteur inventé sur une
 * couverture est le genre de faute qui ne se rattrape pas après impression.
 */
function nomDePlume(ctx: RunContext): string {
  // « clarte-1 » : le nom d'auteur du bref passe avant tout (4a.1-B).
  if (ctx.options.chaine === "clarte-1" && ctx.launchBrief?.nomAuteur !== undefined) {
    return nomAuteurAffiche(ctx);
  }
  const z7 = ctx.outputs.get("Z7") as { authorName?: unknown } | undefined;
  if (typeof z7?.authorName === "string" && z7.authorName.trim().length > 0) {
    return z7.authorName.trim();
  }
  return nomAuteurAffiche(ctx);
}

/**
 * La couleur de texte de la direction : celle qui contraste le plus avec les surfaces que
 * le compositeur peindra RÉELLEMENT sous le texte.
 *
 * L'ancienne règle optimisait contre les DEUX extrémités de la palette. Sur une palette
 * pleine amplitude (blanc ↔ noir), AUCUNE couleur ne contraste avec les deux — la
 * « meilleure » était un gris moyen, et la première couverture réelle est morte à 2,03:1
 * (invariant 6, 2026-08-11). Or les archétypes tiennent une règle de polarité : toute
 * surface portante est un mélange à part de sombre ≥ 0,45. Les surfaces à affronter sont
 * donc le pôle SOMBRE et le mélange 0,45 — et le blanc pur les bat toujours.
 */
export function couleurDeTexte(direction: CoverDirections["directions"][number]): string {
  // Les surfaces réellement peintes vont du CHAMP (première couleur de la direction) au
  // mélange 0,45 avec sa seconde : c'est contre ces deux-là qu'il faut contraster, et
  // contre rien d'autre. Écrit comme « le pôle sombre et son mélange », ce calcul rendait
  // du blanc sur un champ blanc dès qu'une direction claire arrivait.
  const [fondA, fondB] = direction.palette;
  const champ = fondA ?? "#000000";
  const appui = fondB ?? champ;
  const surfaceExtreme = melangeHex(champ, appui, 0.45);
  let meilleure = direction.palette[direction.palette.length - 1] ?? "#ffffff";
  let meilleurRatio = 0;
  // Le blanc et la crème de la charte sont TOUJOURS candidats : une palette dont toutes
  // les couleurs vivent au milieu ne doit pas condamner la couverture.
  for (const candidate of [...direction.palette, "#ffffff", "#FFF5EC", CHARTE_AXION.encre]) {
    const ratio = Math.min(
      wcagContrastRatio(candidate, champ),
      wcagContrastRatio(candidate, surfaceExtreme),
    );
    if (ratio > meilleurRatio) {
      meilleurRatio = ratio;
      meilleure = candidate;
    }
  }
  return meilleure;
}

/**
 * `COUVERTURE` — composition du full-wrap depuis I6, invariants BLOQUANTS, exports aux
 * deux formats (JPG ebook, PDF print), archivage `CoverDesign` avec le `pageCount` de
 * référence (docs/13 §2 : la fabrication rejettera un compte périmé).
 */
/**
 * Le compte de pages MESURÉ sur le PDF intérieur, s'il a déjà été fabriqué.
 *
 * Jumeau de `comptePagesPrint` (fabrication.ts), qui s'en sert pour la gouttière. Il est
 * répété ici plutôt qu'importé parce que la couverture n'a pas de langue à elle : elle est
 * unique pour le livre, là où la fabrication tourne par langue. On prend donc le français —
 * la langue source (docs/12 §1) — et à défaut n'importe quel print déjà fabriqué : deux
 * éditions du même livre ont le même intérieur à la traduction près, donc la même épaisseur
 * à une page ou deux, et c'est toujours mieux qu'une estimation par le nombre de mots.
 */
/**
 * L'écart entre la géométrie composée et la réelle condamne-t-il la composition d'I6 ?
 *
 * NON pour une dérive de cotes : les blocs sont replacés sur la géométrie réelle, donc
 * recomposer suffit et refuser laisserait le livre avec sa couverture périmée.
 *
 * OUI si `spineTextAllowed` a changé : ce n'est pas une cote, c'est une autorisation. I6 a
 * écrit — ou omis — un texte de dos en fonction d'elle. Sa composition porte alors du texte
 * qui ne tient plus sur la pliure, ou laisse un dos nu qui pouvait être imprimé. Aucune
 * mise en page ne rattrape ça : il faut refaire I6.
 */
export function decisionDeContenuInvalidee(
  echoee: { spineTextAllowed: boolean },
  reelle: { spineTextAllowed: boolean },
): boolean {
  return echoee.spineTextAllowed !== reelle.spineTextAllowed;
}

export function comptePagesPrintPourCouverture(ctx: RunContext): number | undefined {
  const lire = (cle: string): number | undefined => {
    const compte = (ctx.outputs.get(cle) as { pageCount?: unknown } | undefined)?.pageCount;
    return typeof compte === "number" && Number.isInteger(compte) && compte > 0
      ? compte
      : undefined;
  };
  const francais = lire("FABRICATION:fr:print");
  if (francais !== undefined) return francais;
  for (const cle of ctx.outputs.keys()) {
    if (cle.startsWith("FABRICATION:") && cle.endsWith(":print")) {
      const autre = lire(cle);
      if (autre !== undefined) return autre;
    }
  }
  return undefined;
}

/**
 * LE COMPTE DE PAGES QUI COMMANDE LE DOS — le RÉEL quand il existe, l'estimation sinon.
 *
 * Le kit KDP affirme « dos calculé sur le pageCount réel » (docs/13 §2). Le code, lui,
 * n'estimait que par le nombre de mots : mesuré sur un livre réel, 44 pages estimées
 * contre 58 imprimées, soit 0,8 mm d'erreur sur le dos. `fabrication.ts` faisait déjà
 * mieux pour la gouttière — il relit `FABRICATION:<langue>:print` et recompose sur le
 * compte mesuré. La couverture ne le faisait pas ; elle le fait maintenant, par le même
 * chemin.
 *
 * Au premier passage la fabrication n'a pas encore tourné : l'estimation reste le seul
 * recours, et c'est légitime. C'est à la RE-fabrication que le compte réel existe — et
 * c'est précisément là qu'une couverture périmée doit se corriger.
 */
function geometriePourCouverture(
  ctx: RunContext,
  locale = "fr",
): {
  pageCount: number;
  compteReel: number | undefined;
  attendue: ReturnType<typeof expectedCoverGeometry>["geometry"];
} {
  /**
   * Le compte de LA langue d'abord (D-100) : une traduction n'a pas la pagination de sa
   * source — le full-wrap anglais était calculé sur le dos FRANÇAIS, donc faux d'autant
   * que les paginations divergent. À défaut, le compte du français, puis l'estimation.
   */
  const lire = (cle: string): number | undefined => {
    const compte = (ctx.outputs.get(cle) as { pageCount?: unknown } | undefined)?.pageCount;
    return typeof compte === "number" && Number.isInteger(compte) && compte > 0
      ? compte
      : undefined;
  };
  const compteReel = lire(`FABRICATION:${locale}:print`) ?? comptePagesPrintPourCouverture(ctx);
  const mots = ctx.pieces.reduce((total, piece) => total + piece.wordCount, 0);
  const pageCount =
    compteReel ??
    estimatePageCount(
      mots > 0 ? mots : ctx.options.targetWords,
      ctx.pieces.length + 6,
      formatDuLivre(ctx.trimFormat)?.id,
    );
  const { geometry: attendue } = expectedCoverGeometryForFormat({
    trimFormat: ctx.trimFormat,
    paper: DEFAULT_TRIM.paper,
    pageCount,
  });
  return { pageCount, compteReel, attendue };
}

/**
 * L'image retenue par le livre quand c'est une COUVERTURE COMPLÈTE — une image qui porte
 * déjà tous ses textes et sur laquelle rien ne doit être composé. `undefined` dans tous
 * les autres cas : pas de design, fond simple.
 *
 * Contrairement au fond (`chargerFondImporte`), un fichier disparu FAIT échouer l'étape
 * en aval : il n'existe aucun repli acceptable — retomber sur la composition générative
 * imprimerait une couverture que l'utilisateur a explicitement remplacée.
 */
async function couvertureCompleteChoisie(
  deps: ExecutorDeps,
  bookId: string,
  language?: string,
): Promise<{ filePath: string } | undefined> {
  const retenu = await fondRetenuDuLivre(deps, bookId, language);
  if (retenu === undefined || retenu.type !== "cover_complete") return undefined;
  return { filePath: retenu.filePath };
}

export async function runCoverRender(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<CoverResult> {
  // La LANGUE de l'étape (D-100) : `COUVERTURE` porte une locale quand le plan la
  // spécialise par langue. Sans locale, c'est la langue source — le comportement d'avant.
  const locale = ctx.step.locale ?? "fr";
  const { pageCount, compteReel, attendue } = geometriePourCouverture(ctx, locale);

  /**
   * LE MODE « COUVERTURE COMPLÈTE » : l'image de l'utilisateur EST la couverture.
   *
   * Aucun texte composé, aucun appel à I6, aucun invariant de texte — ils mesureraient
   * des couches qui n'existent pas. Ce qui reste vérifié est ce qui reste vrai : le
   * format, la résolution et les PROPORTIONS (une couverture complète recadrée perd son
   * dos sur la pliure), puis le cartouche du code-barres, posé parce que KDP imprimera
   * le sien quoi que l'image en dise. L'auteur est souverain sur sa maquette ; le gabarit
   * physique du full-wrap ne se négocie pas.
   */
  const complete = await couvertureCompleteChoisie(deps, ctx.bookId, locale);
  if (complete !== undefined) {
    return renderCouvertureComplete(deps, runId, ctx, complete.filePath, {
      pageCount,
      attendue,
      locale,
    });
  }

  const i6 = await chargerI6(deps, ctx);

  /**
   * « Une composition juste dans un mauvais gabarit est aussi inutilisable qu'une
   * composition fausse » — mais les écarts ne se valent pas, et les confondre bloquait la
   * seule reprise possible.
   *
   * Une dérive de COTES ne condamne rien : les blocs sont replacés par `disposerBlocs` sur
   * `attendue`, la géométrie réelle, jamais sur celle qu'I6 a échoée. Recomposer est donc
   * exactement ce qu'il faut faire, et refuser laissait le livre avec sa couverture périmée
   * — le contraire du but.
   *
   * `spineTextAllowed` est d'une autre nature : c'est une DÉCISION DE CONTENU. I6 a écrit,
   * ou non, un texte de dos en fonction de cette autorisation. Si elle a changé, sa
   * composition porte du texte qui ne tient plus sur la pliure, ou en a omis un qui aurait
   * eu sa place. Là, il faut refaire I6 — recomposer ne suffirait pas.
   */
  const ecarts = compareCoverGeometry(i6.geometry, attendue);
  if (ecarts.length > 0) {
    if (decisionDeContenuInvalidee(i6.geometry, attendue)) {
      throw new BookForgeError(
        "LLM_OUTPUT_INVALID",
        `I6 a composé sur un mauvais gabarit : ${ecarts.join(" | ")}`,
        { step: ctx.step.key, ecarts },
      );
    }
    deps.log.warn(
      { ecarts, pageCount, compteReel: compteReel ?? null },
      "couverture recomposée sur la géométrie réelle : la composition I6 datait d'un autre compte de pages",
    );
  }

  const retenue = i6.directions.find((candidate) => candidate.name === i6.recommended);
  /* c8 ignore next 3 — le schéma I6 garantit que la recommandation existe. */
  if (retenue === undefined) {
    throw new BookForgeError("LLM_OUTPUT_INVALID", "Direction recommandée introuvable.", {});
  }
  // L'identité Axion-IA s'applique ICI, avant le choix de la couleur de texte : elle est
  // ainsi choisie contre la palette HARMONISÉE, celle que le fond peindra réellement —
  // et les invariants de contraste mesurent un monde cohérent (charte.ts).
  // docs/10 §1 : au niveau « aucune », le livre ne porte AUCUNE trace de la maison. La
  // charte Axion-IA ne s'applique donc qu'aux deux autres niveaux — et la direction
  // artistique du livre reste souveraine dans tous les cas.
  const marqueVisible = ctx.options.brand !== "aucune";
  const direction = marqueVisible ? harmoniserDirection(retenue) : retenue;
  const texte = couleurDeTexte(direction);
  const style = { fontFamily: direction.bodyFont, textColor: texte };

  /**
   * LE FOND IMPORTÉ prime sur le fond génératif (docs/11 §3).
   *
   * `CoverDesign.chosenBgAssetId` existait en base depuis le lot 1 et n'était LU par
   * personne : la couverture reprenait toujours le dégradé dérivé de la direction, même
   * après un import. `coverMode: "import"` était donc une option qui ne faisait rien.
   *
   * Les invariants (contraste, marges, code-barres) tournent ensuite sur la composition
   * RÉELLE : une image importée ne dispense d'aucun contrôle — c'est même sur elle qu'ils
   * comptent le plus, puisque personne n'a choisi ses couleurs pour ce titre-là.
   */
  const fondImporte = await chargerFondImporte(deps, ctx.bookId, attendue, locale);
  const optionsFond = fondImporte === undefined ? {} : { backgroundSvg: fondImporte };

  /**
   * LES RECTANGLES VIENNENT DU CODE, les textes du modèle (D-058).
   *
   * I6 rendait les deux. Trois cycles de trois tentatives ont été brûlés sur « la couche
   * front.title sort de la surface de sécurité », et la couverture finalement acceptée
   * laissait un tiers de la face vide — marges tenues, contraste tenu, aucun équilibre.
   * `disposerBlocs` place sur une grille éditoriale, dans la surface de sécurité par
   * construction. Le modèle garde ce qui est son métier : écrire.
   */
  const archetype = choisirArchetype(ctx.options.title, direction.name);
  const blocs = disposerBlocs(attendue, archetype, {
    title: ctx.options.title,
    subtitle: ctx.options.subtitle ?? undefined,
    authorName: nomDePlume(ctx),
    banner: texteDeBloc(i6.blocks, "front.banner"),
    spineText: i6.spineText ?? undefined,
    back: {
      category: i6.backCover.category,
      hook: i6.backCover.hook,
      pitch: i6.backCover.pitch,
      bullets: i6.backCover.bullets,
      comparables: i6.backCover.comparables,
      proof:
        i6.backCover.proof === undefined
          ? undefined
          : `« ${i6.backCover.proof.quote} » — ${i6.backCover.proof.attribution}`,
      bio: i6.backCover.bio,
      footer: i6.backCover.footer,
    },
  });

  const composed = composeCover(direction, attendue, blocs, style, {
    ...optionsFond,
    archetype,
    signatureDeMarque: marqueVisible,
  });
  const sansTexte = composeCover(direction, attendue, blocs, style, {
    ...optionsFond,
    archetype,
    includeTextLayers: false,
  });

  // ------------------------------------------------ les sept invariants (§4.4)
  // L'invariant 7 compare l'accroche « à la DESCRIPTION AMAZON Z3 » (docs/11 §4.4) —
  // c'est `descriptionHtml`, débarrassé de ses balises KDP, PAS `backCoverPitch` (qui est
  // le texte du même panneau : la comparaison serait sans objet). Relecture lot 5, C1.
  const z3 = ctx.outputs.get("Z3") as { descriptionHtml?: unknown; insideSummary?: unknown };
  /**
   * L'IDENTITÉ DU LIVRE, pour l'invariant 8 : la couverture doit porter SON titre.
   *
   * Le défaut qui a motivé cet invariant est concret : la couverture du premier livre du
   * produit affichait « Guide de test » / « Camille Verne » — ni le titre ni l'auteur du
   * livre. Le texte de couverture vient entièrement de la sortie du modèle, et rien ne le
   * confrontait au livre.
   *
   * On compare au titre du LANCEMENT (`options.title`), pas au titre optimisé par Z1.
   * Z1 propose, l'auteur dispose : tant qu'aucune décision humaine n'a entériné une
   * variante, le titre qui fait foi est celui sous lequel le livre a été lancé. Prendre Z1
   * ferait valider une couverture portant un titre que personne n'a encore approuvé.
   */
  const identite = {
    title: ctx.options.title,
    ...(ctx.options.subtitle === undefined ? {} : { subtitle: ctx.options.subtitle }),
    penName: nomAuteurAffiche(ctx),
  };

  const violations = await runCoverInvariants({
    geometry: attendue,
    blocks: blocs,
    backCover: i6.backCover,
    spineText: i6.spineText,
    textColor: texte,
    composedWithoutText: sansTexte,
    bookIdentity: identite,
    amazonDescription:
      typeof z3?.descriptionHtml === "string"
        ? z3.descriptionHtml.replace(/<[^>]+>/g, " ")
        : undefined,
    interiorSummary: typeof z3?.insideSummary === "string" ? z3.insideSummary : undefined,
  });
  /**
   * L'INVARIANT 8 EN MODE SIMULÉ : constaté et DIT, jamais tu, mais pas bloquant.
   *
   * Les sept invariants de docs/11 §4.4 mesurent la COMPOSITION — marges, contraste,
   * code-barres, non-duplication — et restent bloquants partout : ils ne dépendent d'aucun
   * texte. Le huitième mesure autre chose : la FIDÉLITÉ du texte au livre. En mode simulé,
   * ce texte vient d'une fixture figée dans le dépôt, qui porte le titre du livre de
   * démonstration et ne peut pas connaître celui du vôtre. Bloquer là-dessus interdirait
   * toute couverture à tout livre d'essai — et ferait échouer la chaîne entière en aval.
   *
   * Le laisser passer EN SILENCE serait pire : c'est exactement le défaut d'origine, une
   * couverture portant « Guide de test » sur un livre qui s'appelle autrement, et personne
   * pour le dire. La réserve part donc dans le résultat de l'étape et dans `CoverDesign`,
   * où l'écran Couverture la lit.
   *
   * Même arbitrage que le contrôle de longueur : bloquant sur le réel, mesuré et déclaré
   * sur le simulé. Ce qui distingue les deux modes n'est pas la sévérité, c'est la nature
   * de ce qu'on observe — dans l'un, un défaut du livre ; dans l'autre, une propriété
   * connue du banc d'essai.
   */
  const simule = getRuntime().config.llm.mode === "mock";
  const bloquantes = violations.filter((v) => !(simule && v.invariant === 8));
  const reserveIdentite =
    violations.length > bloquantes.length
      ? `Couverture de DÉMONSTRATION : en mode simulé, son titre et son auteur viennent du ` +
        `livre d'exemple, pas de celui-ci. En mode réel, une couverture qui ne porte pas le ` +
        `titre du livre est refusée.`
      : undefined;

  if (bloquantes.length > 0) {
    // « Violation = échec de fabrication, jamais un avertissement » (docs/11 §4.4).
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `Invariants de couverture violés : ${bloquantes
        .map((v) => `n°${v.invariant} ${v.layer ?? ""} — ${v.message}`)
        .join(" | ")}`,
      { step: ctx.step.key, violations: bloquantes },
    );
  }
  if (reserveIdentite !== undefined) {
    deps.log.warn({ bookId: ctx.bookId, invariant: 8 }, reserveIdentite);
  }

  const files = await ecrireExportsEtArchiver(deps, runId, ctx, composed, {
    geometry: attendue,
    blocks: blocs,
    direction: direction.name,
    pageCount,
    reserve: reserveIdentite,
    locale,
  });

  return {
    pageCountReference: pageCount,
    spineTextAllowed: attendue.spineTextAllowed,
    files,
    invariants: "verts",
    direction: direction.name,
    ...(reserveIdentite === undefined ? {} : { reserve: reserveIdentite }),
  };
}

/**
 * Le rendu d'une COUVERTURE COMPLÈTE (voir la branche dans `runCoverRender`) : jugement
 * des proportions sur la géométrie RÉELLE, composition image + cartouche, mêmes exports
 * et même archivage que la voie composée.
 */
async function renderCouvertureComplete(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  filePath: string,
  reel: {
    pageCount: number;
    attendue: ReturnType<typeof geometriePourCouverture>["attendue"];
    locale: string;
  },
): Promise<CoverResult> {
  if (!existsSync(filePath)) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `La couverture complète importée est introuvable sur le disque (${filePath}) : ` +
        `réimportez l'image depuis l'écran Couverture. Recomposer sans elle imprimerait ` +
        `la couverture que vous avez explicitement remplacée.`,
      { step: ctx.step.key },
    );
  }
  const octets = readFileSync(filePath);
  const meta = await sharp(octets).metadata();
  const mime = mimeDuFichier(filePath);
  const verdict = jugerCouvertureComplete({
    mimeType: mime,
    largeurPx: meta.width ?? 0,
    hauteurPx: meta.height ?? 0,
    geometry: reel.attendue,
  });
  // Le juge tourne ICI, sur la géométrie du jour — pas seulement à l'import : le dos
  // s'épaissit avec la pagination, et une image aux proportions d'hier peut ne plus
  // tomber sur les pliures d'aujourd'hui. Mieux vaut un refus qui donne les cotes qu'un
  // livre dont le dos est imprimé de biais.
  if (!verdict.accepte) {
    throw new BookForgeError("CONFIG_INVALID", verdict.refus ?? "Couverture complète refusée.", {
      step: ctx.step.key,
    });
  }
  if (verdict.avertissement !== undefined) {
    deps.log.warn({ bookId: ctx.bookId, filePath }, verdict.avertissement);
  }

  const composed = composeCouvertureComplete(uriDeDonnees(mime, octets), reel.attendue);
  const files = await ecrireExportsEtArchiver(deps, runId, ctx, composed, {
    geometry: reel.attendue,
    blocks: [],
    direction: DIRECTION_COUVERTURE_COMPLETE,
    pageCount: reel.pageCount,
    reserve: undefined,
    locale: reel.locale,
  });

  return {
    pageCountReference: reel.pageCount,
    spineTextAllowed: reel.attendue.spineTextAllowed,
    files,
    invariants: "verts",
    direction: DIRECTION_COUVERTURE_COMPLETE,
  };
}

/**
 * Le nom de « direction » archivé pour une couverture complète. Ce n'est pas une
 * direction artistique — c'est le marqueur que l'écran Couverture et les runs suivants
 * lisent pour savoir qu'AUCUN texte n'a été composé sur ce full-wrap.
 */
export const DIRECTION_COUVERTURE_COMPLETE = "couverture-importee-complete";

/** Exports du full-wrap + archivage `CoverDesign` — la sortie commune aux deux voies. */
async function ecrireExportsEtArchiver(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  composed: ReturnType<typeof composeCover>,
  archive: {
    geometry: ReturnType<typeof geometriePourCouverture>["attendue"];
    blocks: readonly unknown[];
    direction: string;
    pageCount: number;
    reserve: string | undefined;
    /** La langue de cette couverture. Absente = la langue source du livre. */
    locale?: string;
  },
): Promise<CoverResult["files"]> {
  const { prisma } = deps;
  /**
   * UN DOSSIER PAR LANGUE pour les couvertures traduites (D-100).
   *
   * Tous les fichiers s'écrivaient sous `couverture/`, sans langue : composer la
   * couverture anglaise ÉCRASAIT la française, au même chemin — et les `layers` de
   * l'édition FR pointaient dès lors sur l'image EN. Le français reste à la racine (les
   * compositions déjà archivées y renvoient, et un déplacement les casserait) ; toute
   * autre langue prend son sous-dossier.
   */
  const langue = archive.locale ?? "fr";
  const dossier =
    langue === "fr" ? dossierCouverture(ctx.bookId) : dossierCouverture(ctx.bookId, langue);
  const svgPath = join(dossier, "full-wrap.svg");
  const jpgPath = join(dossier, "couverture-ebook.jpg");
  const pdfPath = join(dossier, "full-wrap.pdf");
  const pngPath = join(dossier, "full-wrap.png");
  writeFileSync(svgPath, composed.svg, "utf8");
  writeFileSync(jpgPath, await exportEbookJpg(composed));
  const browser = await getRenderBrowser();
  writeFileSync(pdfPath, await exportFullWrapPdf(browser, composed));
  // Le PNG du full-wrap n'est pas un livrable : c'est la pièce que J11-COUVERTURE regarde.
  writeFileSync(pngPath, await exportFullWrapPng(composed));

  // L'édition de CETTE langue (D-100) : archiver la couverture anglaise sur l'édition
  // française — « la plus récente », qui est la traduction dès qu'elle existe — donnait
  // à chaque édition la couverture de l'autre.
  const edition = await prisma.edition.findFirst({
    where: { bookId: ctx.bookId, language: langue },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (edition === null) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Aucune édition ${langue} : la couverture n'a pas de foyer.`,
      { runId },
    );
  }
  const finalAssetId = await upsertAsset(deps, {
    bookId: ctx.bookId,
    // La clé porte la langue : sans elle, l'unique asset « couverture-finale » du livre
    // était réécrit par chaque langue, et les deux éditions pointaient sur le même JPG.
    figKey: langue === "fr" ? "couverture-finale" : `couverture-finale-${langue}`,
    chapterPosition: null,
    type: "cover_final",
    source: "svg_template",
    sourceCode: null,
    filePath: jpgPath,
    altText: null,
    caption: null,
    einkChecked: true,
  });
  const layers = {
    svg: composed.svg,
    geometry: archive.geometry,
    blocks: archive.blocks,
    direction: archive.direction,
    /** docs/13 §2 : la fabrication compare CE compte à celui du PDF intérieur. */
    pageCountReference: archive.pageCount,
    // Le PNG du full-wrap est ici pour l'ÉCRAN : la vue « Full-wrap déplié » montre le
    // rendu réel au-dessus du gabarit — indispensable depuis qu'une couverture peut être
    // importée complète (D-098), où le gabarit seul ne montre rien de l'image.
    exports: { svg: svgPath, ebookJpg: jpgPath, fullWrapPdf: pdfPath, fullWrapPng: pngPath },
    // La réserve voyage AVEC la composition : l'écran Couverture lit `layers`, et une
    // réserve qui resterait dans le résultat de l'étape ne serait lue par personne.
    ...(archive.reserve === undefined ? {} : { reserve: archive.reserve }),
  };
  const existant = await prisma.coverDesign.findFirst({
    where: { editionId: edition.id },
    select: { id: true },
  });
  if (existant === null) {
    await prisma.coverDesign.create({
      data: { editionId: edition.id, layers: layers as never, finalAssetId },
    });
  } else {
    await prisma.coverDesign.update({
      where: { id: existant.id },
      data: { layers: layers as never, finalAssetId },
    });
  }
  return { svg: svgPath, ebookJpg: jpgPath, fullWrapPdf: pdfPath, fullWrapPng: pngPath };
}

/**
 * `J11-COUVERTURE` — le full-wrap déplié passe le contrôle multimodal (docs/11 §4.5) :
 * « la 4e se lit-elle en 15 secondes, hiérarchie à trois niveaux visible ». Un refus est
 * un échec d'étape — une couverture refusée ne part pas en fabrication.
 */
export async function runCoverJudge(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<{ passed: true; score: number }> {
  const i6 = await chargerI6(deps, ctx);

  /**
   * UN VERDICT ARBITRÉ VAUT PASSAGE — la même règle que les tribunaux de texte, qui
   * manquait ici. Sans elle, J11 rejugeait à neuf à chaque reprise : l'arbitrage humain
   * était écrit en base, la couverture repartait au refus, et la boucle ne se fermait
   * jamais (2026-08-11, trois tours à 7,9 / 8,2 / 8,0). L'arbitrage est une DÉCISION, pas
   * un avis — un pipeline qui la relit à chaque tour ne l'a jamais prise.
   */
  const arbitre = await deps.prisma.verdict.findFirst({
    where: {
      runId,
      judgeKey: "J11-visuel",
      targetType: "asset",
      targetId: "couverture-depliee",
      humanOverride: true,
    },
    orderBy: { createdAt: "desc" },
    select: { score: true },
  });
  if (arbitre !== null) {
    deps.log.info(
      { runId, score: arbitre.score },
      "couverture : verdict arbitré, relu sans rejuger",
    );
    return { passed: true, score: arbitre.score };
  }

  const pngPath = join(dossierCouverture(ctx.bookId), "full-wrap.png");
  const verdict = await jugerImage(deps, runId, ctx, {
    target: "couverture-depliee",
    figKey: "couverture-depliee",
    visuel: {
      title: i6.recommended,
      singleMessage: i6.backCover.hook,
    },
    imagePath: pngPath,
    attempt: 1,
    coverRules:
      "Full-wrap déplié (docs/11 §4.5) : la 4e se lit en 15 secondes ; hiérarchie à trois " +
      "niveaux visible (accroche, bénéfices, preuve) ; rien d'important sous le gabarit du " +
      "code-barres ; vignette 80 px lisible côté face.",
  });
  // En « clarte-1 », la couverture n'est acceptée que si le seuil est franchi ET que la décision est
  // « accepter » (la même règle que pour les images internes). L'ancienne chaîne garde sa règle
  // d'avant : ses reprises et ses verdicts déjà en base ne se rejugent pas (D-197).
  const acceptee = ctx.options.chaine === "clarte-1" ? imageAcceptee(verdict) : verdict.passed;
  const refusee = !acceptee || verdict.backCoverCheck?.barcodeZoneClear === false;
  // Le verdict enregistré dit la décision EFFECTIVE en « clarte-1 » (la console compte `passed`).
  const effective = ctx.options.chaine === "clarte-1" ? !refusee : verdict.passed;
  await deps.prisma.verdict.create({
    data: {
      runId,
      judgeKey: "J11-visuel",
      language: ctx.step.locale ?? "fr",
      targetType: "asset",
      targetId: "couverture-depliee",
      loop: 1,
      score: verdict.overall,
      charges: verdict.charges as never,
      passed: effective,
    },
  });
  if (refusee) {
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `J11 refuse le full-wrap (note ${verdict.overall}) : ` +
        verdict.charges.map((charge) => charge.observation).join(" | "),
      { step: ctx.step.key },
    );
  }
  return { passed: true, score: verdict.overall };
}

/* ==================================================== contrôle marque (docs/10 §1) */

export interface BrandControlResult {
  scanned: number;
  occurrences: number;
  level: string;
}

/** Ce que le scan cherche : la marque sous toutes ses graphies usuelles. */
const BRAND_PATTERN = /axion[\s-]?ia(?:\.com)?/gi;

/**
 * `CONTROLE-MARQUE` — le scan mécanique qui rend l'engagement de docs/10 §1 vérifiable :
 * « aucune » ⇒ zéro référence dans le manuscrit ; « mention discrète » ⇒ au plus 2
 * références contextuelles dans le corps.
 */
export function runBrandControl(ctx: RunContext): BrandControlResult {
  let occurrences = 0;
  // « clarte-1 », places « aucune » et « fin » : plafond 0 dans les chapitres, et un scan qui
  // ne se laisse pas tromper par la casse, les tirets ou les espaces (insécables compris).
  const sansMarque = chapitresSansMarque(ctx);
  for (const piece of ctx.pieces) {
    occurrences += sansMarque
      ? compterMarque(piece.content, "")
      : (piece.content.match(BRAND_PATTERN)?.length ?? 0);
  }
  const level = ctx.options.brand;
  // Le plafond vient de `plafondDeMentions` et de nulle part ailleurs : c'est la MÊME
  // fonction qui écrit la consigne envoyée au modèle (`interdits()`). Il valait 2 en dur
  // ici et 2 en dur là-bas ; le jour où l'un des deux bouge sans l'autre, le pipeline
  // demande une chose au modèle et en refuse une autre au scan.
  const plafond = sansMarque ? 0 : plafondDeMentions(level, ctx.options.brandMentions);
  if (occurrences > plafond) {
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      level === "aucune"
        ? `${occurrences} référence(s) à la marque dans un livre déclaré SANS marque (docs/10 §1).`
        : `${occurrences} références à la marque dans le corps — le plafond « mention discrète » est de ${plafond}.`,
      { occurrences, level, plafond },
    );
  }
  return { scanned: ctx.pieces.length, occurrences, level };
}
