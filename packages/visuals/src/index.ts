export { closeRenderBrowser, getRenderBrowser } from "./browser.js";
export { disposerBlocs, type ContenusCouverture } from "./cover/mise-en-page.js";
export {
  ARCHETYPES,
  CHARTE_AXION,
  choisirArchetype,
  empreinte,
  harmoniserDirection,
  type Archetype,
} from "./cover/charte.js";
export {
  CORPS_PLANCHER_PT,
  PT_TO_MM,
  composeCover,
  dosPeutPorterDuTexte,
  epaisseurLigneMm,
  generativeBackground,
  paveDeTexte,
  wrapText,
  type ComposeOptions,
  type ComposedCover,
  type PaveDeTexte,
} from "./cover/compose.js";
export {
  exportEbookJpg,
  exportFullWrapPdf,
  exportFullWrapPng,
  exportSquareJpg,
  frontOnlySvg,
} from "./cover/exports.js";
export {
  GEOMETRY_TOLERANCE_MM,
  IN_TO_MM,
  compareCoverGeometry,
  expectedCoverGeometry,
  expectedCoverGeometryForFormat,
  type CoverBookSpec,
} from "./cover/geometry.js";
export {
  INVARIANT_IDENTITE,
  checkBarcodeZone,
  checkContrastOnRender,
  checkCoverIdentity,
  checkHook,
  checkNonDuplication,
  checkSafetyMargins,
  checkSpineText,
  checkWordBudget,
  runCoverInvariants,
  type CoverIdentity,
  type CoverInvariantViolation,
  type CoverInvariantsInput,
} from "./cover/invariants.js";
export {
  ECART_PROPORTIONS_MAX,
  FORMATS_FOND_IMPORTE,
  LARGEUR_MINIMALE_PX,
  LARGEUR_RECOMMANDEE_PX,
  composeCouvertureComplete,
  cotesEnPixels,
  fondImporteEnSvg,
  jugerCouvertureComplete,
  jugerFondImporte,
  uriDeDonnees,
  type FormatFondImporte,
  type VerdictFondImporte,
} from "./cover/fond-importe.js";
export {
  CHART_VIEWPORT,
  SEPARATION_EINK,
  chartConfigFromSpec,
  couleurAccent,
  couleurNeutre,
  couperEnLignes,
  formatValeur,
  indexRemarquable,
  renderChartPng,
} from "./chart.js";
export {
  CONTRAST_THRESHOLD,
  grayscaleContrastRatio,
  hexToRgb,
  linearChannel,
  melangeHex,
  relativeLuminance,
  wcagContrastRatio,
  type Rgb,
} from "./color.js";
export { verifyChartFacts } from "./facts.js";
export {
  buildFallbackSvg,
  libellesDepuisMermaid,
  libellesDeSecours,
  propositionsDuMessage,
  replierEnLignes,
  sansNumerotation,
  type FallbackInput,
} from "./fallback.js";
export { fontFaceSchema, PILE_SANS } from "./typo-schema.js";
export { mermaidThemeVariables, renderMermaidSvg } from "./mermaid.js";
export {
  applyCharteToSvg,
  echelleDeRendu,
  largeurIntrinseque,
  svgToPng,
  svgToPngViaNavigateur,
  toEinkVariant,
  type EinkVariant,
} from "./postprocess.js";
export {
  EPUB_IMAGE_BUDGET_BYTES,
  EPUB_MAX_IMAGE_WIDTH,
  compressPng,
  weightReport,
  type CompressionResult,
  type WeightReport,
} from "./weight.js";
export * from "./modeles/index.js";
