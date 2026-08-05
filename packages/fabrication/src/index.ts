export {
  buildEpub,
  loadTheme,
  themesRoot,
  type EpubBuildReport,
  type EpubImage,
  type EpubInput,
} from "./epub/builder.js";
export {
  escapeXml,
  lexiqueAnchor,
  markdownToXhtml,
  pivotToXhtml,
  type FigureRef,
  type XhtmlResult,
} from "./epub/xhtml.js";
export {
  EPUB_WEIGHT_BUDGET_BYTES,
  epubcheckJar,
  findUnconsumedTags,
  javaBinary,
  runEpubcheck,
  validateEpubReport,
  type EpubCheckEntry,
  type EpubcheckResult,
} from "./epub/validate.js";
export {
  buildPrintHtml,
  coverPageCountMismatch,
  gutterIn,
  renderPrintPdf,
  type PrintInput,
  type PrintPdfResult,
} from "./print/pdf.js";
export {
  KDP_PRICING,
  ebookRoyalty,
  printRoyalty,
  printingCost,
  royaltyGrid,
  type EbookRoyalty,
  type Marketplace,
  type PrintRoyalty,
  type RoyaltyGridLine,
} from "./kdp-pricing.js";
export {
  DEFAULT_TRIM,
  DEFAULT_ASSEMBLED_PIECES,
  FIXED_FRONT_PAGES,
  PAGES_PER_PIECE_OPENING,
  WORDS_PER_PRINT_PAGE,
  estimatePageCount,
} from "./pages.js";
export {
  KDP_SPECS,
  barcodeZone,
  fullWrapDimensions,
  inchesToPixels,
  spineTextAllowed,
  spineWidthIn,
  type BarcodeZone,
  type FullWrapDimensions,
  type PanelGeometry,
  type PaperType,
} from "./kdp-specs.js";
