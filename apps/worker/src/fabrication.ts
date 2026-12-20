/**
 * La fabrication branchée au pipeline (docs/13) : EPUB, PDF print, kit KDP, paquet web.
 * La MÉCANIQUE (générateur EPUB, chaîne print, validations, prix) vit dans
 * `@bookforge/fabrication` ; ce fichier lit la base, assemble, écrit sur disque et en
 * base (`Export.checksLog`) — rien d'autre.
 */

import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { z } from "zod";
import {
  BookForgeError,
  amazonUrlSchema,
  asinSchema,
  authorPageSchema,
  campaignCodeSchema,
  getPaths,
  getRuntime,
  validateLiminaires,
  launchPlanSchema,
  printIsbnSchema,
  kdpKitSchema,
  retainedKeywordSchema,
  shareableQuotesSchema,
  englishBuzzSchema,
  type EnglishBuzz,
  type LaunchOptions,
  type RetainedKeyword,
} from "@bookforge/shared";
import {
  EPUB_WEIGHT_BUDGET_BYTES,
  buildEpub,
  buildExportChecklist,
  FormatInconnuError,
  GouttiereInstableError,
  buildPrintHtml,
  estimatePageCount,
  formatDuLivre,
  gutterIn,
  ordonnerDebutAllege,
  stabiliserGouttiere,
  type TrimFormat,
  loadTheme,
  renderPrintPdf,
  royaltyGrid,
  runEpubcheck,
  toKdpChecklistItems,
  validateEpubReport,
  writeKdpKit,
  writeWebPackage,
  type EpubCheckEntry,
  type EpubImage,
  type JacketResizer,
  type KdpKitInput,
  type Marketplace,
} from "@bookforge/fabrication";
import { compressPng, getRenderBrowser } from "@bookforge/visuals";
import {
  composerLesQrDuLivre,
  invitationPage5,
  pageAxionIa,
  qrEnImages,
  type QrDuLivre,
} from "./qr-pages";
import { planDesVisuels, type RunContext } from "./context";
import {
  alerteHomonymes,
  controlerMarqueFinale,
  nomAuteurAffiche,
  placeMarqueDuLivre,
} from "./clarte/controles-marque";
import { figKeysRetirees } from "./clarte/schemas-livre";
import { reserverCodeCampagne } from "./editions";
import { controlerLaCouverture } from "./recalcul-couverture";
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
/** `{ place }` pour `composerLesQrDuLivre` sous l'option « clarte-1 », `{}` sinon. */
function placeDuQr(ctx: RunContext): { place?: "aucune" | "fin" | "livre" } {
  const place = placeMarqueDuLivre(ctx);
  return place === null ? {} : { place };
}

/**
 * Contrôles de « clarte-1 » communs aux fabrications : marque absente des fichiers finaux
 * (place « aucune », bloquant) et alerte d'homonyme (jamais bloquante, le titre ne change pas).
 */
function controlesClarte(
  ctx: RunContext,
  fichiers: readonly { nom: string; contenu: string }[],
): { check: string; ok: boolean; detail: string; blocking: boolean }[] {
  const sortie: { check: string; ok: boolean; detail: string; blocking: boolean }[] = [];
  const marque = controlerMarqueFinale(ctx, fichiers, EDITEUR);
  if (marque !== null) sortie.push(marque);
  const homonymes = alerteHomonymes(ctx);
  if (homonymes.length > 0) {
    sortie.push({
      check: "titre : livre de même titre",
      ok: false,
      detail: homonymes.join(" | "),
      blocking: false,
    });
  }
  return sortie;
}

export function checkQr(
  ctx: RunContext,
  qr: QrDuLivre,
): {
  check: string;
  ok: boolean;
  detail: string;
  blocking: boolean;
} {
  const base = { check: "QR et invitations (docs/09 §6)", blocking: true };
  const placeDuLivre = placeMarqueDuLivre(ctx);
  const sansMarque =
    placeDuLivre === null
      ? ctx.options.brand === "aucune" || ctx.options.brand === undefined
      : placeDuLivre === "aucune";
  if (sansMarque) {
    return {
      ...base,
      // Au niveau « aucune », l'ABSENCE est l'exigence, et on la vérifie plutôt que de la
      // supposer : un QR qui aurait survécu ici ferait rougir le scan de marque.
      ok: qr.pages.length === 0,
      detail:
        qr.pages.length === 0
          ? "niveau « aucune » : absence exigée et tenue — aucun QR, aucune invitation, " +
            "aucune page Axion-IA dans le livre assemblé"
          : `niveau « aucune » mais ${qr.pages.length} QR composé(s) : le livre porterait une ` +
            `référence que le document interdit`,
    };
  }
  /**
   * Aux niveaux de marque, les deux QR doivent être là — ET ils ont été RELUS pour en
   * arriver là : `composerLesQrDuLivre` lève si un décodeur n'a pas retrouvé l'URL dans
   * le code rastérisé à sa taille d'impression. Ce contrôle constate donc un fait déjà
   * établi ; il ne le remplace pas.
   */
  // Place « fin » (« clarte-1 ») : seule la page finale porte un QR.
  const attendus = placeDuLivre === "fin" ? ["axion-ia"] : ["page-5", "axion-ia"];
  const presents = qr.pages.map((page) => page.cle);
  const manquants = attendus.filter((cle) => !presents.includes(cle as "page-5"));
  return {
    ...base,
    ok: manquants.length === 0,
    detail:
      manquants.length === 0
        ? `niveau « ${ctx.options.brand} » : ${attendus.length === 1 ? "le QR de la page finale est" : "les deux QR (page 5 et page Axion-IA) sont"} ` +
          `composés en vectoriel et RELUS par un décodeur à ${qr.pages[0]?.tailleMm ?? 0} mm, ` +
          `correction ${qr.pages[0]?.correction ?? "?"} — ils rendent l'URL attendue`
        : `niveau « ${ctx.options.brand} » : QR manquant(s) — ${manquants.join(", ")}`,
  };
}

/* ========================================== le contrôle de longueur (docs/06 §3) */

/**
 * L'écart maximal toléré entre le livre LIVRÉ et le contrat de longueur.
 *
 * Le chiffre n'est pas choisi ici : docs/06 §3 l'écrit — « le compteur de mots réel est
 * suivi par chapitre et le Juge Structure BLOQUE si l'écart au contrat dépasse ±15 % du
 * total ». C'est la seule exigence de longueur du dossier, et rien ne l'appliquait : le
 * livre pilote est sorti à 5 278 mots pour 8 000 visés — 34 % sous l'objectif — et il est
 * parti vers le kit KDP sans un mot nulle part.
 */
export const TOLERANCE_LONGUEUR = 0.15;

/**
 * Compte les mots d'un texte PIVOT, tags retirés.
 *
 * Les `{{fig:…}}`, `{{lexique:…}}` et compagnie ne sont pas des mots du livre : les compter
 * gonflerait la mesure d'exactement ce qui ne se lit pas, et le contrôle passerait au vert
 * grâce à des balises. La leçon vient d'ailleurs mais elle vaut ici : ce qu'on mesure doit
 * être ce que le lecteur reçoit.
 */
export function compterLesMots(contenu: string): number {
  return contenu
    .replace(/\{\{[^}]*\}\}/g, " ")
    .split(/\s+/)
    .filter((mot) => /[\p{L}\p{N}]/u.test(mot)).length;
}

/**
 * LE CONTRÔLE DE LONGUEUR FINALE — mesuré sur le livre ASSEMBLÉ, pas sur les chapitres.
 *
 * **Où il vit, et pourquoi ici.** À la fabrication, sur les pièces réellement remises au
 * générateur (liminaires, chapitres, essentiel, lexique compris) : c'est le livre LIVRÉ.
 * Compter les `Chapter` en base aurait mesuré la matière première — un manuscrit dont une
 * pièce n'entre pas dans l'assemblage serait passé au vert alors que le fichier remis au
 * lecteur, lui, est court. Et la fabrication est le dernier endroit AVANT le kit KDP :
 * c'est exactement le passage que le livre pilote a franchi en silence.
 *
 * **S'il bloque, et pourquoi la réponse est « cela dépend, et le contrôle le dit ».**
 * docs/06 §3 veut un blocage. Mais en mode SIMULÉ, les textes sont des fixtures de longueur
 * fixe : la mesure ne dit rien de la rédaction, elle dit la taille des fixtures. Un blocage
 * y arrêterait toute fabrication de démonstration — y compris le Livre d'Or — pour un
 * constat qui n'a aucun sens dans ce mode. Le contrôle est donc BLOQUANT en mode réel, et
 * MESURÉ, ARCHIVÉ et DIT en mode simulé, avec la raison écrite dans son détail plutôt que
 * cachée dans un `if`.
 *
 * Ce n'est pas « un avertissement que personne ne lit » : un rouge non bloquant atterrit
 * dans `Export.checksLog`, remonte au point de contrôle humain avec les autres contrôles de
 * fabrication, et sort en `warn` dans le journal. En mode réel — le seul où la mesure
 * signifie quelque chose — il arrête la fabrication avant le kit.
 *
 * **Les langues traduites ne sont pas jugées sur `targetWords`.** Le contrat de longueur est
 * celui du livre FRANÇAIS ; un texte anglais fait mécaniquement 10 à 15 % de moins pour le
 * même contenu, et lui appliquer la même borne produirait un rouge structurel à chaque
 * traduction. La mesure est faite et écrite, la comparaison ne l'est pas.
 */
export function controleDeLongueur(input: {
  /** `targetWords` du livre — le contrat du wizard (docs/06 §3). */
  cible: number;
  /** Mots réellement présents dans les pièces assemblées. */
  mots: number;
  locale: string;
  /** Mode simulé : les textes sont des fixtures, la mesure ne juge pas la rédaction. */
  simule: boolean;
}): { check: string; ok: boolean; detail: string; blocking: boolean } {
  const check = `longueur du livre livré vs contrat (docs/06 §3, ±${Math.round(
    TOLERANCE_LONGUEUR * 100,
  )} %)`;
  const mesure = `${input.mots} mots livrés pour ${input.cible} visés`;

  if (input.locale !== "fr") {
    return {
      check,
      ok: true,
      blocking: false,
      detail:
        `${mesure} — SANS OBJET pour la locale « ${input.locale} » : « ${input.cible} » est le ` +
        `contrat du livre français, et une traduction est mécaniquement plus courte. La mesure ` +
        `est archivée, elle n'est pas comparée.`,
    };
  }
  if (input.cible <= 0) {
    // Un contrat absent ne se contrôle pas, et un contrôle vert par division par zéro
    // serait pire qu'aucun contrôle.
    return {
      check,
      ok: true,
      blocking: false,
      detail: `${mesure} — aucun contrat de longueur exploitable : rien à comparer.`,
    };
  }

  const ecart = (input.mots - input.cible) / input.cible;
  const pourcent = `${ecart >= 0 ? "+" : ""}${(ecart * 100).toFixed(1)} %`;
  if (Math.abs(ecart) <= TOLERANCE_LONGUEUR) {
    return { check, ok: true, blocking: false, detail: `${mesure} (${pourcent}) — dans la borne.` };
  }
  if (input.simule) {
    return {
      check,
      ok: false,
      blocking: false,
      detail:
        `${mesure} (${pourcent}) — HORS BORNE. Non bloquant parce que la passerelle est en ` +
        `mode simulé : les textes sont des fixtures de longueur fixe, et ce nombre mesure les ` +
        `fixtures, pas la rédaction. En mode réel, ce même écart arrête la fabrication.`,
    };
  }
  return {
    check,
    ok: false,
    blocking: true,
    detail:
      `${mesure} (${pourcent}) — HORS BORNE. docs/06 §3 : « le Juge Structure bloque si l'écart ` +
      `au contrat dépasse ±${Math.round(TOLERANCE_LONGUEUR * 100)} % du total ». Le livre ne part ` +
      `pas au kit KDP dans cet état : reprenez les chapitres courts (mise à jour « update-chapter ` +
      `», docs/15 §1) ou corrigez le contrat de longueur du livre.`,
  };
}

/**
 * Le contrôle de longueur, mesuré sur les pièces réellement assemblées pour ce format.
 *
 * Exportée pour être exerçable : c'est elle, et non `controleDeLongueur`, qui lit le mode de
 * la passerelle — donc elle seule prouve qu'un écart BLOQUE en mode réel et pas en simulé.
 */
export function checkLongueur(
  ctx: RunContext,
  pieces: readonly { content: string }[],
): { check: string; ok: boolean; detail: string; blocking: boolean } {
  return controleDeLongueur({
    cible: ctx.options.targetWords,
    mots: pieces.reduce((total, piece) => total + compterLesMots(piece.content), 0),
    locale: ctx.step.locale ?? "fr",
    // La configuration décide, comme pour la passerelle elle-même (`passerelle.ts`) : le
    // mode n'est pas devinable depuis l'objet passerelle, qui n'expose que `run`.
    simule: getRuntime().config.llm.mode === "mock",
  });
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

/**
 * Les figures que l'EPUB doit poser : celles du plan A5 (hors illustrations), moins les figures
 * RETIRÉES du livre (6.2-B2) — sinon la validation bloquerait un livre fabriqué sans l'image.
 */
export function figKeysAttendues(
  visuels: readonly { figKey: string; type: string }[],
  retirees: readonly string[],
): string[] {
  const hors = new Set(retirees);
  return visuels
    .filter((visuel) => visuel.type !== "illustration" && !hors.has(visuel.figKey))
    .map((visuel) => visuel.figKey);
}

/** Les images de l'EPUB : les Assets APPROUVÉS, recompressés pour l'ebook (K.3). */
export async function imagesPourEpub(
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
    // « clarte-1 » (6.2-B2) : seulement les images approuvées. Une image refusée a été retirée du
    // texte ; la poser dans l'EPUB y mettrait une figure que personne n'appelle.
    if (ctx.options.chaine === "clarte-1" && !asset.approved) continue;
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
  options: { copyrightInclus: boolean; qr?: QrDuLivre },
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
        `Happy reading,\n\n${nomAuteurAffiche(ctx)}`
      : `Merci d'avoir choisi ce livre. Il a été conçu pour être utile vite : lisez-le un ` +
        `chapitre à la fois, et faites les gestes proposés au fil des pages.\n\n` +
        `Bonne lecture,\n\n${nomAuteurAffiche(ctx)}`,
  });

  /**
   * L'INVITATION ET LE QR de la page 5 (docs/09 §6), aux seuls niveaux de marque
   * « mention discrète » et « livre de marque ».
   *
   * Ils viennent d'un QR déjà RELU : `composerLesQrDuLivre` compose et décode dans le même
   * appel, donc il n'existe aucun chemin par lequel un code non vérifié atteindrait cette
   * page. Au niveau « aucune », `qr.pages` est vide et la page reste le seul mot de
   * l'auteur — ce que le scan mécanique du manuscrit exige.
   */
  const qrPage5 = options.qr?.pages.find((page) => page.cle === "page-5");
  const message = avant[avant.length - 1];
  if (qrPage5 !== undefined && message !== undefined) {
    message.content += `${invitationPage5(qrPage5.url, en)}\n\n{{fig:qr-page-5}}`;
  }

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
  const qrAxion = options.qr?.pages.find((page) => page.cle === "axion-ia");
  if (qrAxion !== undefined && ctx.options.brand !== undefined) {
    // « Le pont du livre vers les services » (docs/09 §6 bis). UN SEUL QR : celui de la
    // réservation d'appel. Le courrier est une ligne de texte — « deux QR côte à côte se
    // cannibalisent et sèment le doute ».
    const page = pageAxionIa({ urlAppel: qrAxion.url, brand: ctx.options.brand, en });
    apres.push({
      position: 0,
      kind: "page-axion-ia",
      title: page.title,
      content: `${page.content}

{{fig:qr-axion-ia}}`,
    });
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

/**
 * Le compte de pages du PDF d'intérieur, s'il a été fabriqué dans ce run.
 *
 * `undefined` quand l'édition est ebook seul, ou quand l'étape print n'a pas tourné : le kit
 * se tait alors sur le prix plancher plutôt que de le calculer sur une estimation. Un
 * plancher faux est pire qu'un plancher absent — on fixe un prix en croyant marger.
 */
function comptePagesPrint(ctx: RunContext): number | undefined {
  const sortie = ctx.outputs.get(`FABRICATION:${ctx.step.locale ?? "fr"}:print`);
  const compte = (sortie as { pageCount?: unknown } | undefined)?.pageCount;
  return typeof compte === "number" && Number.isInteger(compte) && compte > 0 ? compte : undefined;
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

  /**
   * LES QR DU LIVRE (docs/09 §6 et §6 bis) — composés ET RELUS avant toute écriture.
   *
   * L'appel est ici, en tête de la fabrication, pour que l'échec de relecture arrête tout
   * AVANT que le moindre octet d'EPUB soit écrit. Un QR mort dans un livre déjà fabriqué
   * ne se voit plus : le fichier a l'air normal, et le code part à l'impression.
   *
   * Au niveau de marque « aucune », `pages` est vide et rien de tout ceci ne s'ajoute —
   * c'est le cas nominal, et le scan mécanique du manuscrit l'exige (docs/10 §1).
   */
  const editionQr = await prisma.edition.findUniqueOrThrow({
    where: { id: edition.id },
    select: { campaignCode: true },
  });
  const qr = await composerLesQrDuLivre({
    ...placeDuQr(ctx),
    brand: ctx.options.brand,
    campaignCode: editionQr.campaignCode ?? undefined,
    siteBaseUrl: baseDuSite(),
    // L'EPUB : le suffixe `f=e` distingue les scans venus de l'écran de ceux venus du
    // papier, sans quoi le suivi de docs/09 §6 confondrait les deux supports.
    format: "e",
  });
  /**
   * La rastérisation du QR pour l'EPUB passe par `sharp`, la MÊME chaîne que le reste de
   * la fabrication : `packages/fabrication` ne déclare pas `sharp` en dépendance de
   * production, c'est le worker qui la fournit (même raison que le redimensionneur des
   * jaquettes web).
   */
  for (const image of await qrEnImages(qr, async (svg, cotePx) =>
    sharp(Buffer.from(svg, "utf8")).resize(cotePx, cotePx, { fit: "fill" }).png().toBuffer(),
  )) {
    images.push({
      figKey: image.figKey,
      href: `images/${image.figKey}.png`,
      altText: image.alt,
      // Pas de légende : un QR n'a rien à légender, et « Figure 3 — code QR » sous un
      // carré noir ferait rire un lecteur.
      caption: "",
      data: image.data,
      mediaType: image.mediaType,
    });
    // Le QR est approuvé par CONSTRUCTION : il vient d'être relu par un décodeur, ce qui
    // est un contrôle plus dur que le verdict J11 des autres figures.
    approvedFigKeys.push(image.figKey);
  }

  const glossaire = await prisma.glossaryEntry.findMany({
    where: { bookId: ctx.bookId, language: ctx.step.locale ?? "fr", approved: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { term: true, definition: true },
  });
  /**
   * La couverture par la MÊME résolution que le kit et le print (D-086), et désormais
   * celle de SA LANGUE (D-100) : le plan porte une étape `COUVERTURE:<locale>`, chaque
   * édition a donc sa composition. Le repli sur la couverture du livre reste pour les
   * éditions traduites d'avant ce changement — sans lui, l'EPUB anglais repartirait SANS
   * couverture embarquée, ce qu'epubcheck ne signale pas.
   */
  const couvertureEbook = await couverturesDuLivre(prisma, ctx.bookId, edition.id);
  const couverture =
    couvertureEbook.ebookJpg === undefined
      ? undefined
      : litCouverture(deps, { exports: { ebookJpg: couvertureEbook.ebookJpg } });

  const z3 = ctx.outputs.get("Z3");
  /**
   * LES MÉTADONNÉES DE LA LANGUE (D-106, résolution de D-031). En langue traduite, titre,
   * sous-titre et description viennent du Bureau du Buzz de la langue (`T5:<locale>`) —
   * l'EPUB anglais s'annonçait sous son titre FRANÇAIS dans les métadonnées Kindle. Le
   * repli d'avant subsiste pour les éditions traduites AVANT cette étape, mais il est
   * désormais l'exception, plus la règle.
   */
  const buzz = buzzDeLaLangue(ctx);
  const description =
    (ctx.step.locale ?? "fr") === "fr"
      ? (champ(z3, "insideSummary") ?? `${ctx.options.title}.`)
      : (buzz?.insideSummary ?? `${ctx.options.title} — English edition.`);

  /**
   * LES LIMINAIRES COMPLETS (docs/09 §3) — le seul invariant de la liste qui n'avait aucun
   * code.
   *
   * Le contrôle porte sur les pièces RÉELLEMENT assemblées, pas sur l'intention : c'est la
   * même exigence que la discipline recto, vérifiée « sur le PDF produit, pas sur
   * l'intention ». Et il LÈVE plutôt qu'il n'avertit, parce que le document ne laisse pas
   * de place au doute : « un livre sans page de copyright ne part pas en fabrication ».
   */
  const piecesAssemblees = assemblerPieces(ctx, { copyrightInclus: true, qr });
  const liminaires = validateLiminaires(piecesAssemblees.map((piece) => piece.kind));
  if (!liminaires.ok) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Fabrication arrêtée — liminaires non conformes (docs/09 §1 et §3) : ` +
        liminaires.errors.map((erreur) => erreur.message).join(" "),
      { errors: liminaires.errors.map((erreur) => erreur.code) },
    );
  }
  for (const avertissement of liminaires.warnings) {
    deps.log.warn({ code: avertissement.code }, avertissement.message);
  }

  const construire = async (imagesChoisies: EpubImage[]) =>
    buildEpub(
      {
        identifier: ctx.bookId,
        // Le titre DE LA LANGUE (D-106) : celui que la boutique Kindle affiche.
        title: buzz?.title ?? ctx.options.title,
        ...(buzz?.subtitle !== undefined
          ? { subtitle: buzz.subtitle }
          : ctx.options.subtitle === undefined
            ? {}
            : { subtitle: ctx.options.subtitle }),
        author: nomAuteurAffiche(ctx),
        language: ctx.step.locale ?? "fr",
        description,
        publisher: EDITEUR,
        publishedDate: ctx.runDate.toISOString().slice(0, 10),
        modifiedAt: `${ctx.runDate.toISOString().slice(0, 19)}Z`.replace(/\.\d+Z$/, "Z"),
        // Liminaires COMPRIS (docs/09 §1) : copyright, message, avertissement, résumé,
        // puis bio et demande d'avis — assemblés depuis la matière déjà jugée.
        pieces: piecesAssemblees,
        glossary: glossaire,
        css: loadTheme({
          artifactCards: ctx.mold.fabrication.artifactCards,
          exerciseBoxes: ctx.mold.fabrication.exerciseBoxes,
        }),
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
  const retirees =
    ctx.options.chaine === "clarte-1"
      ? await figKeysRetirees(deps.prisma, ctx.bookId, ctx.outputs)
      : [];
  const visuelsPlanifies = figKeysAttendues(planDesVisuels(ctx), retirees);
  const checks = validateEpubReport(report, {
    plannedFigKeys: visuelsPlanifies,
    approvedFigKeys,
    glossaryTerms: glossaire.map((entree) => entree.term),
  });

  const dossierExports = getPaths().bookExports(ctx.bookId, edition.dossierLabel);
  mkdirSync(dossierExports, { recursive: true });
  const filePath = join(dossierExports, "livre.epub");
  writeFileSync(filePath, epub);

  checks.push(checkQr(ctx, qr));
  checks.push(
    ...controlesClarte(ctx, [
      ...piecesAssemblees.map((p) => ({
        nom: `epub:${p.kind}`,
        contenu: `${p.title}\n${p.content}`,
      })),
      { nom: "epub:description", contenu: description ?? "" },
    ]),
  );
  // Le contrôle de longueur porte sur les pièces REMISES au générateur EPUB — celles de la
  // ligne `pieces:` ci-dessus — et non sur les `Chapter` en base : c'est le livre livré.
  const longueur = checkLongueur(ctx, piecesAssemblees);
  checks.push(longueur);
  if (!longueur.ok) {
    // Le rouge non bloquant est archivé dans `checksLog` ; il est AUSSI dit au journal, sans
    // quoi il n'existerait que pour qui va le chercher dans une colonne `Json`.
    deps.log.warn({ check: longueur.check, detail: longueur.detail }, "longueur du livre en écart");
  }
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
  // UPSERT et non `create` : le fichier est réécrit sur place, donc une seconde ligne ne
  // décrirait pas un second livrable mais un fichier qui n'existe plus (D-080).
  const donneesEpub = {
    filePath,
    sizeBytes: epub.byteLength,
    epubcheckOk: verdict.ok,
    checksLog: checks as never,
  };
  await prisma.export.upsert({
    where: { editionId_type: { editionId: edition.id, type: "epub" } },
    update: donneesEpub,
    create: { editionId: edition.id, type: "epub", ...donneesEpub },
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

/**
 * Les réglages d'impression d'un livre selon `Book.trimFormat` (tâche 6.3).
 *
 * Valeur absente = livre d'avant : ni format, ni début allégé, le rendu historique. Valeur
 * connue = format de la table partagée ET début allégé (nouveaux livres). Valeur inconnue =
 * refus clair, jamais un repli silencieux sur le 6×9.
 */
export function reglagesImpression(trimFormat: string | null | undefined): {
  format?: TrimFormat;
  debutAllege: boolean;
} {
  try {
    const format = formatDuLivre(trimFormat);
    return format === undefined ? { debutAllege: false } : { format, debutAllege: true };
  } catch (erreur) {
    if (erreur instanceof FormatInconnuError) {
      throw new BookForgeError("FABRICATION_INVALID", erreur.message, {
        trimFormat: String(trimFormat).slice(0, 40),
      });
    }
    throw erreur;
  }
}

/** Positions renumérotées en séquence : elles ordonnent les sections du print, rien d'autre. */
function renumeroter<T extends { position: number }>(pieces: T[]): T[] {
  return pieces.map((piece, index) => ({ ...piece, position: index }));
}

/** L'entrée du print, factorisée : la deuxième passe gouttière la reconstruit à l'identique. */
function entreesPrint(
  ctx: RunContext,
  glossaire: { term: string; definition: string }[],
  debutAllege = false,
): Parameters<typeof buildPrintHtml>[0] {
  const assemblees = assemblerPieces(ctx, { copyrightInclus: false });
  return {
    title: ctx.options.title,
    ...(ctx.options.subtitle === undefined ? {} : { subtitle: ctx.options.subtitle }),
    author: nomAuteurAffiche(ctx),
    publisher: EDITEUR,
    language: ctx.step.locale ?? "fr",
    year: ctx.runDate.toISOString().slice(0, 4),
    aiMention: MENTION_IA,
    // Sans le copyright : `buildPrintHtml` compose déjà faux-titre, page de titre et
    // page de copyright — les autres liminaires (message, avertissement, résumé, bio,
    // avis) entrent ici comme pièces.
    pieces: debutAllege ? renumeroter(ordonnerDebutAllege(assemblees)) : assemblees,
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
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { term: true, definition: true },
  });

  const livreRow = await prisma.book.findUniqueOrThrow({
    where: { id: ctx.bookId },
    select: { trimFormat: true },
  });
  const { format, debutAllege } = reglagesImpression(livreRow.trimFormat);
  const browser = await getRenderBrowser();
  let pdf: Buffer;
  let pageCount: number;
  let checks: Awaited<ReturnType<typeof renderPrintPdf>>["checks"];
  let apercus: Awaited<ReturnType<typeof renderPrintPdf>>["apercus"];

  if (format === undefined) {
    // LIVRE D'AVANT (pas de format choisi) : le chemin historique, strictement inchangé.
    const html = buildPrintHtml(entreesPrint(ctx, glossaire), figures);
    ({ pdf, pageCount, checks, apercus } = await renderPrintPdf(browser, html));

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
      ({ pdf, pageCount, checks, apercus } = await renderPrintPdf(
        browser,
        buildPrintHtml(entreesPrint(ctx, glossaire), figures, { pageCountOverride: pageCount }),
      ));
    }
  } else {
    // NOUVEAU LIVRE : format de la table partagée, début allégé, et boucle BORNÉE entre
    // gouttière et nombre de pages — refus si elle ne se stabilise pas.
    const estimation = estimatePageCount(
      motsAssembles(ctx),
      assemblerPieces(ctx, { copyrightInclus: false }).length + 2,
      format.id,
    );
    try {
      const { resultat, passes } = await stabiliserGouttiere(estimation, (pagesSuppose) =>
        renderPrintPdf(
          browser,
          buildPrintHtml(entreesPrint(ctx, glossaire, debutAllege), figures, {
            format,
            debutAllege,
            pageCountOverride: pagesSuppose,
          }),
        ),
      );
      if (passes > 1) {
        deps.log.info({ passes, pageCountReel: resultat.pageCount }, "gouttière stabilisée");
      }
      ({ pdf, pageCount, checks, apercus } = resultat);
    } catch (erreur) {
      if (erreur instanceof GouttiereInstableError) {
        throw new BookForgeError("FABRICATION_INVALID", erreur.message, { trimFormat: format.id });
      }
      throw erreur;
    }
  }

  // L'ORDRE IMPOSÉ (docs/13 §2) : le pageCount RÉEL vient de sortir — un full-wrap
  // composé sur un autre compte est rejeté, jamais imprimé.
  const design = await prisma.coverDesign.findFirst({
    where: { editionId: edition.id },
    select: { id: true, layers: true },
  });
  const reference = (design?.layers as { pageCountReference?: unknown } | null)?.pageCountReference;
  const controles: { check: string; ok: boolean; detail: string; blocking?: boolean }[] = [
    ...checks,
  ];
  /**
   * Hors tolérance, la couverture est recomposée UNE fois sur le compte réel (tâche 6.10,
   * D-188), sans appel payant : la composition I6 déjà payée est relue. La tolérance du dos
   * ne change pas ; une recomposition encore hors tolérance, ou qui échoue, reste rouge.
   */
  const langueCouverture = ctx.step.locale ?? "fr";
  const couverture = await controlerLaCouverture({
    reference: typeof reference === "number" ? reference : undefined,
    pageCount,
    recomposer: async (compteReel) => {
      const { runCoverRender } = await import("./visuals");
      deps.log.info(
        { pageCountReel: compteReel, pageCountCompose: reference },
        "couverture recomposée sur le compte de pages réel (hors tolérance du dos)",
      );
      const sorties = new Map(ctx.outputs);
      sorties.set(`FABRICATION:${langueCouverture}:print`, { pageCount: compteReel });
      const recomposee = await runCoverRender(deps, runId, { ...ctx, outputs: sorties });
      return recomposee.pageCountReference;
    },
  });
  if (couverture.controle !== undefined) controles.push(couverture.controle);
  /**
   * Le PDF d'impression compose les QR en VECTORIEL (docs/09 §6). Ils sont recomposés ici
   * avec le format `p` — le suffixe d'URL distingue un scan venu du papier d'un scan venu
   * de l'écran — et la relecture par décodeur a lieu de la même façon : `composerLesQrDuLivre`
   * lève si l'un d'eux ne se relit pas, donc le PDF ne s'écrit pas.
   */
  const editionQrPrint = await prisma.edition.findUniqueOrThrow({
    where: { id: edition.id },
    select: { campaignCode: true },
  });
  const qrPrint = await composerLesQrDuLivre({
    ...placeDuQr(ctx),
    brand: ctx.options.brand,
    campaignCode: editionQrPrint.campaignCode ?? undefined,
    siteBaseUrl: baseDuSite(),
    format: "p",
  });
  const controleQr = checkQr(ctx, qrPrint);
  controles.push({ check: controleQr.check, ok: controleQr.ok, detail: controleQr.detail });
  // Les mêmes pièces que celles remises à la chaîne print (`entreesPrint`) : le PDF
  // intérieur est un livre livré au même titre que l'EPUB, et il part au même kit.
  controles.push(checkLongueur(ctx, entreesPrint(ctx, glossaire).pieces));
  controles.push(
    ...controlesClarte(
      ctx,
      entreesPrint(ctx, glossaire).pieces.map((p) => ({
        nom: `pdf:${p.kind}`,
        contenu: `${p.title}\n${p.content}`,
      })),
    ),
  );

  const dossierExports = getPaths().bookExports(ctx.bookId, edition.dossierLabel);
  mkdirSync(dossierExports, { recursive: true });
  const filePath = join(dossierExports, "interieur-print.pdf");
  writeFileSync(filePath, pdf);

  // Tous les rouges sont ARCHIVÉS ; seuls les bloquants arrêtent la fabrication. Le défaut
  // qui ne bloque pas reste écrit dans `checksLog` et remonte au point de contrôle : il est
  // vu, il n'est simplement pas fatal.
  const rouges = controles.filter((check) => !check.ok);
  const bloquants = rouges.filter((check) => check.blocking !== false);
  // UPSERT et non `create` : six lignes `pdf_print` s'étaient accumulées pour un seul
  // `interieur-print.pdf` sur le livre pilote, dont quatre annonçaient une taille périmée
  // et des contrôles remplacés depuis (D-080).
  const donneesPrint = {
    filePath,
    sizeBytes: pdf.byteLength,
    checksLog: controles as never,
  };
  await prisma.export.upsert({
    where: { editionId_type: { editionId: edition.id, type: "pdf_print" } },
    update: donneesPrint,
    create: { editionId: edition.id, type: "pdf_print", ...donneesPrint },
  });

  /**
   * La ligne `cover_print` que PERSONNE ne créait (D-085). Le type existait au schéma, le
   * Studio portait son libellé — « couverture broché (full-wrap) » — et l'onglet Exports ne
   * la montrait jamais : le full-wrap venait d'être RE-VALIDÉ trois écrans plus haut, puis
   * disparaissait de la liste des livrables. Le kit KDP s'en sortait par un autre chemin
   * (`CoverDesign.layers.exports`), ce qui rendait l'absence invisible.
   *
   * Elle est posée ICI parce que c'est ici que le full-wrap acquiert sa légitimité : composé
   * sur le pageCount réel (docs/13 §2), jamais avant. Le contrôle de cohérence dos/pages
   * vient d'être poussé dans `controles` — il est donc AUSSI le `checksLog` de cette ligne.
   * Un full-wrap absent (livre ebook seul) n'écrit rien : une ligne sans fichier serait le
   * mensonge inverse de celui de D-080.
   */
  const couverturePrint = await couverturesDuLivre(prisma, ctx.bookId, edition.id);
  if (couverturePrint.fullWrapPdf !== undefined) {
    const donneesCouverture = {
      filePath: couverturePrint.fullWrapPdf,
      sizeBytes: statSync(couverturePrint.fullWrapPdf).size,
      checksLog: controles.filter((check) => check.check.startsWith("full-wrap")) as never,
    };
    await prisma.export.upsert({
      where: { editionId_type: { editionId: edition.id, type: "cover_print" } },
      update: donneesCouverture,
      create: { editionId: edition.id, type: "cover_print", ...donneesCouverture },
    });
  }
  for (const signale of rouges.filter((check) => check.blocking === false)) {
    deps.log.warn({ check: signale.check, detail: signale.detail }, "contrôle print en écart");
  }
  if (bloquants.length > 0) {
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `Validations print en échec : ${bloquants.map((check) => `${check.check} — ${check.detail}`).join(" | ")}`,
      { checks: bloquants },
    );
  }
  /**
   * J18 — le juge de maquette REGARDE les pages capturées (D-090). Non bloquant : seul le
   * quota fermé remonte (le run se met en pause, comme partout) ; toute autre défaillance
   * est journalisée et la fabrication rend son PDF — les contrôles mécaniques ci-dessus
   * restent la défense bloquante.
   */
  const { jugerMaquetteSansBloquer } = await import("./maquette");
  await jugerMaquetteSansBloquer(deps, runId, ctx, ctx.step.locale ?? "fr", apercus);

  return { format: "print", filePath, sizeBytes: pdf.byteLength, pageCount, checks: controles };
}

/* ============================================================ KIT-KDP:<langue> */

/**
 * Le kit KDP et le paquet web ne sont plus écrits ICI.
 *
 * `packages/fabrication/src/kit/` compose ces deux dossiers : chemins vérifiés segment par
 * segment (aucun nom ne peut sortir du dossier), purge des fichiers de la génération
 * précédente, `metadonnees.json` validé par son schéma avant d'être écrit, redevances
 * RECOUPÉES sur le poids réel du fichier, et surtout — ce qui manque est ÉCRIT plutôt
 * qu'omis. Ce module était testé et personne ne l'appelait : le worker recomposait tout à la
 * main, sans un seul de ces garde-fous (D-034). Le rôle de ce fichier se réduit désormais à
 * ce qu'il sait faire : lire la base et le `RunContext`, et construire l'ENTRÉE du module.
 */

const listeOuVide = (sortie: unknown, nom: string): unknown[] => {
  const valeur = (sortie as Record<string, unknown> | undefined)?.[nom];
  // Les `null` sont ÉCARTÉS ici, une fois : `typeof (null).phrase` faisait exploser tout
  // le kit en TypeError brute (casseur lot 6, B11) — une ligne illisible s'ignore, elle
  // ne condamne pas le livrable entier.
  return Array.isArray(valeur)
    ? valeur.filter((element) => element !== null && typeof element === "object")
    : [];
};

/**
 * Une sortie d'étape relue par SON schéma. Invalide ⇒ `undefined`, et le module écrit alors
 * « NON PRODUIT » noir sur blanc dans le fichier concerné.
 *
 * Les sorties de Z5, Z6 et Z7 sont déjà validées à la production (`PROMPT_OUTPUT_SCHEMAS`) :
 * cette relecture est une défense en profondeur contre ce que la colonne `Json` peut contenir
 * après une évolution de schéma ou une reprise de base. Elle remplace la lecture champ par
 * champ d'avant, qui composait un « plan de lancement » à partir de miettes — un `JSON.stringify`
 * des prix collé dans un fichier annoncé « prêt à coller ».
 */
function sortieValide<T extends z.ZodTypeAny>(schema: T, sortie: unknown): z.output<T> | undefined {
  const lu = schema.safeParse(sortie);
  return lu.success ? lu.data : undefined;
}

/**
 * Les 7 mots-clés retenus, chacun relu par `retainedKeywordSchema` (docs/07 §4 bis).
 *
 * La règle du fichier : **un mot-clé n'est présenté comme ATTESTÉ que s'il porte son
 * observation complète** — préfixe, place de marché, et la date quand elle existe. Une entrée
 * qui se déclare `attested` sans cette observation est RÉTROGRADÉE en « proposé », avec le
 * motif : c'est la seule lecture honnête d'une attestation dont la preuve manque. L'ancienne
 * version recopiait le statut nu (`— **attested**`, sans rien derrière), ce qui affichait
 * comme observé ce que personne n'avait observé.
 *
 * Une entrée sans phrase lisible est ignorée : on ne peut pas nommer ce qu'on ne sait pas lire.
 */
/**
 * Le Bureau du Buzz de la LANGUE de l'étape (`T5:<locale>`, D-106) — ou `undefined` :
 * langue source (le français a sa chaîne Z), édition traduite d'avant l'étape T5, ou
 * sortie illisible. Le repli de l'appelant reste alors celui de la dette D-031, mais il
 * est devenu l'exception.
 */
function buzzDeLaLangue(ctx: RunContext): EnglishBuzz | undefined {
  const locale = ctx.step.locale ?? "fr";
  if (locale === "fr") return undefined;
  const lu = englishBuzzSchema.safeParse(ctx.outputs.get(`T5:${locale}`));
  return lu.success ? lu.data : undefined;
}

function motsClesRetenus(z4: unknown): RetainedKeyword[] {
  const mots: RetainedKeyword[] = [];
  for (const brut of listeOuVide(z4, "retained")) {
    const lu = retainedKeywordSchema.safeParse(brut);
    if (lu.success) {
      mots.push(lu.data);
      continue;
    }
    const phrase = (brut as { phrase?: unknown }).phrase;
    if (typeof phrase !== "string" || phrase.trim() === "") continue;
    mots.push({
      status: "proposed",
      phrase,
      rationale:
        "statut d'attestation incomplet dans la sortie Z4 (préfixe, place de marché ou " +
        "forme du mot-clé manquants) : rétrogradé en proposé — une attestation sans son " +
        "observation rejouable n'est pas une observation (docs/07 §4 bis).",
    });
  }
  // Cardinalité d'Amazon (docs/13 §3) : 7. Une sortie qui en porterait davantage est
  // tronquée plutôt que refusée — le kit reste livrable, et la checklist compte les vrais.
  return mots.slice(0, 7);
}

/** Les 3 catégories visées, en chemins Amazon lisibles (docs/07 §4 bis). */
function categoriesVisees(z4: unknown): string[] {
  return listeOuVide(z4, "categories")
    .map((brut) => {
      const categorie = brut as { path?: unknown; name?: unknown };
      const texte = typeof categorie.path === "string" ? categorie.path : categorie.name;
      return typeof texte === "string" && texte.trim() !== "" ? texte : undefined;
    })
    .filter((texte): texte is string => texte !== undefined)
    .slice(0, 3);
}

/**
 * Prix catalogue de départ par marché. Ce sont des POINTS DE DÉPART : la redevance nette,
 * elle, est calculée par `royaltyGrid` sur le poids réel du fichier (zone ARGENT, annexe
 * 99 K.3). Le kit d'une langue traduite ne porte que les marchés anglophones — afficher un
 * prix en euros pour un livre anglais serait un chiffre sans objet.
 */
const PRIX_EBOOK_FR: Partial<Record<Marketplace, number>> = {
  fr: 6.99,
  com: 7.99,
  de: 6.99,
  "co.uk": 5.99,
};
const PRIX_EBOOK_EN: Partial<Record<Marketplace, number>> = { com: 7.99, "co.uk": 5.99 };

/**
 * La grille de prix du kit, au format que `kdpKitSchema` attend.
 *
 * Le plan retenu par marché est celui qui rapporte le plus PAR VENTE, et les trois nombres
 * qui l'accompagnent (prix, livraison, redevance nette) sortent du même calcul : c'est ce qui
 * permet à `writeKdpKit` de les RECOUPER avant d'écrire quoi que ce soit. Un chiffre d'argent
 * qui ne retombe pas sur son recalcul fait échouer la production du kit — c'est voulu.
 */
function grilleDuKit(
  fileSizeBytes: number,
  listPrices: Partial<Record<Marketplace, number>>,
): {
  marketplace: Marketplace;
  currency: string;
  listPrice: number;
  royaltyRate: 0.7 | 0.35;
  deliveryCost: number;
  netRoyalty: number;
}[] {
  return royaltyGrid({ fileSizeBytes, listPrices }).map((ligne) => {
    const plan70 = ligne.plan70;
    if (plan70 !== undefined && ligne.recommendedPlan === 70) {
      return {
        marketplace: ligne.marketplace,
        currency: ligne.currency,
        listPrice: ligne.listPrice,
        royaltyRate: 0.7 as const,
        deliveryCost: plan70.deliveryCost,
        netRoyalty: plan70.royalty,
      };
    }
    // Plan 35 % : aucun frais de livraison n'est déduit (K.3). Le zéro est une valeur, pas
    // une absence — et `verifyPrices` le recoupe comme les autres.
    return {
      marketplace: ligne.marketplace,
      currency: ligne.currency,
      listPrice: ligne.listPrice,
      royaltyRate: 0.35 as const,
      deliveryCost: 0,
      netRoyalty: ligne.plan35.royalty,
    };
  });
}

/**
 * La déclaration de contenu IA de l'édition (annexe 99 K.1) — « le point le plus critique
 * du projet ».
 *
 * Les trois cases répondent AU PLUS DÉCLARATIF : le texte comme les schémas sont composés à
 * partir de sorties de modèle, donc « générés par IA ». La déclaration n'est pas affichée sur
 * la fiche produit et n'a aucun impact commercial connu ; en face, un livre sous-déclaré peut
 * être supprimé. Il n'y a donc aucun arbitrage à faire : dans le doute, on déclare.
 *
 * `statement` est la formulation EXACTE proposée à la soumission — elle nomme les trois cases
 * dans la langue de l'édition, parce que c'est ce texte-là que l'utilisateur recopie.
 */
const DECLARATION_IA_FR = {
  text: "ai-generated",
  images: "ai-generated",
  translation: "none",
  statement:
    "Texte : IA avec supervision éditoriale — généré par IA, dirigé, jugé et validé par un " +
    "humain. Images : générées par IA — schémas et graphiques composés localement depuis la " +
    "charte du livre, couverture composée. Traduction : sans objet — cette édition est dans " +
    "sa langue d'origine.",
} as const;

const DECLARATION_IA_EN = {
  text: "ai-generated",
  images: "ai-generated",
  translation: "ai-generated",
  statement:
    "Text: AI-generated with human editorial supervision. Images: AI-generated — diagrams " +
    "and charts composed locally from the book's design system. Translation: AI-generated " +
    "with human review.",
} as const;

/** Description absente : le kit le DIT dans le champ où elle devrait être. */
const DESCRIPTION_ABSENTE_FR =
  "NON PRODUITE — l'étape Z3 n'a pas rendu de description Amazon pour cette édition. " +
  "Le champ « Description » de la fiche KDP reste à écrire.";

/**
 * Le kit d'une langue traduite n'a PAS de description : docs/12 §1.5 exige des métadonnées
 * « PENSÉES pour le marché anglophone, pas traduites », et le Bureau du Buzz EN n'existe pas
 * (D-031). Le champ porte donc le manque, à l'endroit exact où l'utilisateur irait chercher
 * le texte à coller — plutôt que de recopier la description française, qui serait pire qu'un
 * vide : elle serait collée.
 */
const DESCRIPTION_EN_A_COMPLETER =
  "À COMPLÉTER — Bureau du Buzz EN non exécuté (D-031). Description, 7 mots-clés et 3 " +
  "catégories doivent être PENSÉS pour le marché anglophone (docs/12 §1.5), jamais traduits " +
  "du kit français. Ils sont volontairement absents tant que la chaîne buzz EN n'existe pas.";

/** Les exports de couverture du livre, tels que le studio les a rangés dans `layers`. */
async function couverturesDuLivre(
  prisma: ExecutorDeps["prisma"],
  bookId: string,
  editionId: string,
): Promise<{ ebookJpg?: string; fullWrapPdf?: string; replisurCouvertureDuLivre?: boolean }> {
  /**
   * LA COUVERTURE DE CETTE ÉDITION, quelle que soit la langue (D-100).
   *
   * Le repli d'avant était explicite : « en langue traduite, la couverture est celle du
   * LIVRE ». C'était la dette D-031, et son coût s'est vu à l'usage — l'EPUB anglais
   * partait avec la couverture FRANÇAISE, titre et 4e en français sur une édition vendue
   * en anglais, sans qu'aucun contrôle ne le dise (personne ne LIT l'image).
   *
   * Depuis que le plan porte une étape `COUVERTURE:<locale>`, chaque édition a la sienne.
   * Le repli sur la couverture du livre demeure — mais comme REPLI, et il est journalisé :
   * il sert les éditions traduites d'avant ce changement, dont la couverture n'a jamais
   * été composée. Mieux vaut une couverture en français qu'un EPUB sans couverture.
   */
  const propre = await prisma.coverDesign.findFirst({
    where: { editionId },
    orderBy: { createdAt: "desc" },
  });
  const design =
    propre ??
    (await prisma.coverDesign.findFirst({
      where: { edition: { bookId } },
      orderBy: { createdAt: "desc" },
    }));
  const exports = (
    design?.layers as { exports?: { ebookJpg?: string; fullWrapPdf?: string } } | null
  )?.exports;
  return {
    ...(typeof exports?.ebookJpg === "string" ? { ebookJpg: exports.ebookJpg } : {}),
    ...(typeof exports?.fullWrapPdf === "string" ? { fullWrapPdf: exports.fullWrapPdf } : {}),
    // Le repli est DIT à l'appelant, qui le porte en réserve : livrer une édition sous la
    // couverture d'une autre langue est acceptable en dépannage, jamais en silence.
    ...(propre === null && design !== null ? { replisurCouvertureDuLivre: true } : {}),
  };
}

/**
 * `KIT-KDP:<langue>` — docs/13 §3 : « publier sur KDP en ~10 minutes sans réfléchir ».
 *
 * Cette fonction ne compose plus un seul chemin ni un seul document : elle rassemble la
 * matière (exports fabriqués, couvertures, sorties du Bureau du Buzz, checklist) et la remet
 * à `writeKdpKit`, qui copie les pièces, écrit les huit documents, purge ce que la génération
 * précédente avait laissé et énumère dans le README ce que le kit NE contient pas.
 */
export async function runKdpKit(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<{ files: string[] }> {
  const { prisma } = deps;
  const locale = ctx.step.locale ?? "fr";
  const enFrancais = locale === "fr";
  const edition = await editionPourLocale(deps, runId, ctx);

  // ------------------------------------------------- les livrables fabriqués
  // De CETTE édition, jamais d'une autre langue : livrer l'EPUB français sous une couverture
  // anglaise serait vendre un livre pour un autre.
  const exportsFaits = await prisma.export.findMany({
    where: { editionId: edition.id, type: { in: ["epub", "pdf_print"] } },
    orderBy: { createdAt: "desc" },
  });
  const epubExport = exportsFaits.find((exportFait) => exportFait.type === "epub");
  if (epubExport === undefined) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      enFrancais
        ? "Aucun EPUB fabriqué : le kit n'a rien à livrer."
        : "Aucun EPUB de cette langue : rien à livrer.",
      { runId },
    );
  }
  const printExport = exportsFaits.find((exportFait) => exportFait.type === "pdf_print");
  const couverture = await couverturesDuLivre(prisma, ctx.bookId, edition.id);

  // Les pièces sont DÉSIGNÉES, jamais copiées ici : `writeKdpKit` les copie sous le nom
  // stable auquel le README renvoie, et écrit l'absence de celles qu'il ne trouve pas.
  const artifacts: KdpKitInput["artifacts"] = [{ role: "epub", sourcePath: epubExport.filePath }];
  if (printExport !== undefined) {
    artifacts.push({ role: "print-pdf", sourcePath: printExport.filePath });
  }
  if (couverture.ebookJpg !== undefined) {
    artifacts.push({ role: "cover-ebook", sourcePath: couverture.ebookJpg });
  }
  if (couverture.fullWrapPdf !== undefined) {
    artifacts.push({ role: "cover-full-wrap", sourcePath: couverture.fullWrapPdf });
  }

  // -------------------------------------------------------------- métadonnées
  const z3 = ctx.outputs.get("Z3");
  const z4 = ctx.outputs.get("Z4");
  // Z5, Z6 et Z7 sont des sorties FRANÇAISES : elles n'entrent pas dans le kit d'une langue
  // traduite (D-031). Absentes, le module écrit « NON PRODUIT » — un manque assumé, jamais un
  // remplissage en français dans un dossier anglais.
  /**
   * Le Bureau du Buzz DE LA LANGUE (`T5:<locale>`, D-106) fournit au kit traduit sa
   * description, son titre et ses sept mots-clés — PENSÉS pour le marché, comme docs/12
   * §1.5 l'exige. Ses mots-clés entrent PROPOSÉS, jamais attestés : l'attestation vient
   * d'une observation de la place de marché, que T5 ne fait pas (docs/07 §4 bis).
   * Les catégories restent celles de Z4 : les chemins BISAC d'Amazon sont les mêmes
   * arbres d'une boutique à l'autre.
   */
  const buzzLangue = buzzDeLaLangue(ctx);
  const motsCles = enFrancais
    ? motsClesRetenus(z4)
    : (buzzLangue?.keywords ?? []).map((phrase) => ({
        status: "proposed" as const,
        phrase,
        rationale:
          "proposé par le Bureau du Buzz EN (T5) pour le marché anglophone — sans " +
          "attestation : aucune observation de la place de marché n'a été faite (docs/07 §4 bis).",
      }));
  const categories = categoriesVisees(z4);
  const descriptionZ3 = enFrancais ? champ(z3, "descriptionHtml") : buzzLangue?.descriptionHtml;
  const attestation = (z4 as { attestationAvailable?: unknown } | undefined)?.attestationAvailable;
  const plan = enFrancais ? sortieValide(launchPlanSchema, ctx.outputs.get("Z6")) : undefined;
  const pageAuteur = enFrancais ? sortieValide(authorPageSchema, ctx.outputs.get("Z7")) : undefined;
  const citations = enFrancais
    ? sortieValide(shareableQuotesSchema, ctx.outputs.get("Z5"))
    : undefined;

  const editionEnBase = await prisma.edition.findUniqueOrThrow({
    where: { id: edition.id },
    select: { campaignCode: true },
  });
  const codeCampagne = campaignCodeSchema.safeParse(editionEnBase.campaignCode);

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
      ebookJpg: couverture.ebookJpg !== undefined,
      fullWrapPdf: couverture.fullWrapPdf !== undefined,
    },
    metadata: {
      keywordCount: motsCles.length,
      categoryCount: categories.length,
      descriptionHtml: descriptionZ3 !== undefined,
      pricesComputed: true,
      // La moisson d'autocomplétion : disponible, tombée, ou non dite par Z4. Trois états,
      // et la checklist les distingue — un « non dit » n'est pas un « indisponible ».
      ...(typeof attestation === "boolean" ? { keywordsAttested: attestation } : {}),
    },
    aiDisclosurePrepared: true,
    ...(rapportEink === undefined ? {} : { visualsBlackAndWhite: rapportEink.ok }),
  });

  // Place « aucune » : la marque ne doit paraître dans AUCUN texte du kit (fiche Amazon, mots-clés,
  // page auteur, plan de lancement, citations). Le kit ne s'écrit pas sinon.
  const controleKit = controlesClarte(ctx, [
    { nom: "kit:description", contenu: descriptionZ3 ?? "" },
    { nom: "kit:mots-cles", contenu: motsCles.map((m) => m.phrase).join("\n") },
    { nom: "kit:page-auteur", contenu: JSON.stringify(pageAuteur ?? {}) },
    { nom: "kit:plan-de-lancement", contenu: JSON.stringify(plan ?? {}) },
    { nom: "kit:citations", contenu: JSON.stringify(citations ?? {}) },
  ]).filter((c) => c.blocking && !c.ok);
  if (controleKit.length > 0) {
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `Kit refusé : ${controleKit.map((c) => `${c.check} — ${c.detail}`).join(" | ")}`,
      { checks: controleKit },
    );
  }

  const manifeste = writeKdpKit(getPaths().kdpKit(ctx.bookId, edition.dossierLabel), {
    // Les pièces copiées dans le kit doivent VENIR de la racine des données : leurs chemins
    // sortent de la colonne libre `Export.filePath`, et le kit est le dossier que le README
    // fait téléverser chez Amazon (D-037).
    sourceRoot: getPaths().root,
    /**
     * Le compte de pages RÉEL du broché, lu dans la sortie de l'étape print — jamais
     * réestimé. C'est lui qui donne le coût d'impression, donc le prix plancher que le
     * README écrit (docs/13 §3).
     *
     * Il transite par `ctx.outputs` et non par une colonne : la sortie d'étape est déjà la
     * source de vérité du DAG (docs/06 §4), et ajouter une colonne pour un nombre que le
     * pipeline connaît déjà aurait créé un second endroit où il peut devenir faux.
     */
    ...(comptePagesPrint(ctx) === undefined
      ? {}
      : { printPageCount: comptePagesPrint(ctx) as number }),
    book: {
      // Le titre DE LA LANGUE (D-106) : celui de la fiche Amazon du marché visé.
      title: buzzLangue?.title ?? ctx.options.title,
      ...(buzzLangue?.subtitle !== undefined
        ? { subtitle: buzzLangue.subtitle }
        : enFrancais && ctx.options.subtitle !== undefined
          ? { subtitle: ctx.options.subtitle }
          : {}),
      author: nomAuteurAffiche(ctx),
      publisher: EDITEUR,
      language: locale,
      editionLabel: edition.versionLabel,
      publishedDate: ctx.runDate.toISOString().slice(0, 10),
      ...(codeCampagne.success ? { campaignCode: codeCampagne.data } : {}),
    },
    kit: {
      // La description de la langue quand elle existe (T5, D-106) ; sinon le manque est
      // DIT, à l'endroit exact où l'utilisateur irait chercher le texte à coller.
      descriptionHtml:
        descriptionZ3 ?? (enFrancais ? DESCRIPTION_ABSENTE_FR : DESCRIPTION_EN_A_COMPLETER),
      // Les deux formes du même mot-clé viennent de LA MÊME liste : le module refuse une
      // divergence entre les phrases du contrat et celles qui portent leur statut.
      keywords: motsCles.map((mot) => mot.phrase),
      categories,
      prices: grilleDuKit(epubExport.sizeBytes, enFrancais ? PRIX_EBOOK_FR : PRIX_EBOOK_EN),
      aiDisclosure: enFrancais ? DECLARATION_IA_FR : DECLARATION_IA_EN,
    },
    keywords: motsCles,
    epubSizeBytes: epubExport.sizeBytes,
    ...(plan === undefined ? {} : { launchPlan: plan }),
    ...(pageAuteur === undefined ? {} : { authorPage: pageAuteur }),
    ...(citations === undefined ? {} : { quotes: citations }),
    checklist,
    artifacts,
  });

  /**
   * La colonne `Edition.kdpKit` recevait… rien (D-085). Déclarée au schéma (« description,
   * mots-clés, catégories, prix, déclaration IA »), contrat validé en zone ARGENT
   * (`kdpKitSchema`), décrite par `checklist.ts` comme ce que « l'écran Exports » lit — et
   * aucun écrivain, aucun lecteur. Les documents du kit sur le disque étaient JUSTES ; la
   * base, elle, ignorait qu'un kit existait.
   *
   * On y écrit le contrat du kit plus sa checklist, APRÈS `writeKdpKit` : le module vient de
   * valider les prix (il refuse avant d'écrire), donc la colonne ne peut pas porter une
   * grille que le kit du disque n'a pas. C'est la même discipline que `Export` : la ligne
   * décrit ce qui est réellement livré, jamais un état intermédiaire.
   */
  await prisma.edition.update({
    where: { id: edition.id },
    data: {
      // `kdpKitSchema.parse` AVANT l'écriture (zone ARGENT) : une colonne JSON qui ne passe
      // pas son propre contrat vaudrait pire que la colonne vide qu'elle remplace. La
      // checklist passe par sa projection officielle — jamais un `not-executed` re-coché.
      kdpKit: kdpKitSchema.parse({
        // Le titre et le sous-titre de la LANGUE entrent en base : c'est là que la
        // bibliothèque lit le nom sous lequel cette édition se vend (D-106).
        ...(buzzLangue?.title === undefined ? {} : { title: buzzLangue.title }),
        ...(buzzLangue?.subtitle === undefined ? {} : { subtitle: buzzLangue.subtitle }),
        descriptionHtml:
          descriptionZ3 ?? (enFrancais ? DESCRIPTION_ABSENTE_FR : DESCRIPTION_EN_A_COMPLETER),
        keywords: motsCles.map((mot) => mot.phrase),
        categories,
        prices: grilleDuKit(epubExport.sizeBytes, enFrancais ? PRIX_EBOOK_FR : PRIX_EBOOK_EN),
        aiDisclosure: enFrancais ? DECLARATION_IA_FR : DECLARATION_IA_EN,
        checklist: toKdpChecklistItems(checklist),
      }) as never,
    },
  });

  return { files: manifeste.files };
}

/* ============================================================= PAQUET-WEB:fr */

/**
 * Base du site qui hébergera la page produit (docs/13 §3 bis).
 *
 * `config.json` ne porte pas encore ce réglage et `packages/shared` est une zone à écrivain
 * unique (docs/17 §4 bis) : la valeur se lit donc dans l'environnement, avec le domaine du
 * projet par défaut. Une URL illisible RETOMBE sur le défaut plutôt que de faire échouer la
 * fabrication — le paquet web reste produit, à l'adresse connue. À remonter dans
 * `configSchema` : signalé, pas oublié.
 */
const SITE_PAR_DEFAUT = "https://axion-ia.com";

function baseDuSite(): string {
  const lu = z.string().url().safeParse(process.env["BOOKFORGE_SITE_BASE_URL"]);
  return lu.success ? lu.data : SITE_PAR_DEFAUT;
}

/**
 * Le redimensionneur des jaquettes web, INJECTÉ dans le module.
 *
 * `packages/fabrication` ne déclare pas `sharp` en dépendance de production : c'est le worker
 * qui fournit la chaîne, la MÊME que le reste de la fabrication. Les six jaquettes dérivent
 * ainsi du JPG livré à Amazon — une nouvelle composition ferait diverger la couverture du
 * site de celle vendue sur la fiche produit (docs/13 §3 bis).
 */
const redimensionnerJaquette: JacketResizer = async (source, largeur, format) => {
  const chaine = sharp(source).resize({ width: largeur });
  return (format === "webp" ? chaine.webp() : chaine.avif()).toBuffer();
};

/** `PAQUET-WEB:fr` — docs/13 §3 bis : la page du livre sur axion-ia.com, prête à reprendre. */
export async function runWebPackage(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<{ files: string[] }> {
  const { prisma } = deps;
  const locale = ctx.step.locale ?? "fr";
  const edition = await editionPourLocale(deps, runId, ctx);
  const couverture = await couverturesDuLivre(prisma, ctx.bookId, edition.id);

  // Le changelog et le retour de publication sont ceux de l'ÉDITION en base (docs/15 §2 et
  // §2 bis) — la première version écrivait le changelog en dur, faux dès la 2e édition, et
  // posait `asin: null` en dur, faux dès que l'humain avait saisi le sien.
  const editionEnBase = await prisma.edition.findUniqueOrThrow({
    where: { id: edition.id },
    select: {
      changelog: true,
      campaignCode: true,
      asin: true,
      amazonUrl: true,
      printIsbn: true,
    },
  });
  // Chaque champ est relu par SON schéma : un ASIN mal recopié ou une URL contrefaite
  // deviendrait le bouton d'achat de la page produit. Un champ refusé est traité comme
  // ABSENT — le paquet se déclare alors incomplet et dit ce qu'il attend, ce qui est
  // exactement l'état réel.
  const asin = asinSchema.safeParse(editionEnBase.asin);
  const amazonUrl = amazonUrlSchema.safeParse(editionEnBase.amazonUrl);
  const printIsbn = printIsbnSchema.safeParse(editionEnBase.printIsbn);
  const codeCampagne = campaignCodeSchema.safeParse(editionEnBase.campaignCode);

  const z3 = ctx.outputs.get("Z3");
  const z7 = ctx.outputs.get("Z7");
  const i6 = ctx.outputs.get("I6") as { backCover?: { hook?: unknown } } | undefined;
  const accroche = typeof i6?.backCover?.hook === "string" ? i6.backCover.hook : undefined;
  const resume = champ(z3, "insideSummary");
  const bio = champ(z7, "bioShort") ?? champ(z7, "bioLong");
  const preambule = ctx.pieces.find((piece) => piece.kind === "preambule");
  const essentiel = ctx.pieces.find((piece) => piece.kind === "essentiel");
  const citations = sortieValide(shareableQuotesSchema, ctx.outputs.get("Z5"));

  const manifeste = await writeWebPackage(
    join(getPaths().bookExports(ctx.bookId, edition.dossierLabel), "paquet-web"),
    {
      siteBaseUrl: baseDuSite(),
      book: {
        title: ctx.options.title,
        ...(ctx.options.subtitle === undefined ? {} : { subtitle: ctx.options.subtitle }),
        language: locale,
        editionLabel: edition.versionLabel,
        publishedDate: ctx.runDate.toISOString().slice(0, 10),
        publisher: EDITEUR,
      },
      // UNE source pour l'identité d'auteur — `AuthorPersona` : la même chaîne que la page
      // de titre et Author Central, ET la page d'autorité qui gouverne le `@id` du `Person`
      // (docs/13 §3 ter). Sans `pageUrl`, le `@id` retombe sur le slug dérivé du nom.
      author: {
        name: nomAuteurAffiche(ctx),
        ...(ctx.persona.pageUrl == null ? {} : { pageUrl: ctx.persona.pageUrl }),
        ...(ctx.persona.sameAs === undefined ? {} : { sameAs: [...ctx.persona.sameAs] }),
      },
      publication: {
        ...(asin.success ? { asin: asin.data } : {}),
        ...(amazonUrl.success ? { amazonUrl: amazonUrl.data } : {}),
        ...(printIsbn.success ? { printIsbn: printIsbn.data } : {}),
      },
      ...(codeCampagne.success ? { campaignCode: codeCampagne.data } : {}),
      ...(accroche === undefined ? {} : { hook: accroche }),
      ...(resume === undefined ? {} : { longSummary: resume }),
      ...(bio === undefined ? {} : { authorBio: bio }),
      ...(editionEnBase.changelog === null || editionEnBase.changelog === undefined
        ? {}
        : { changelog: editionEnBase.changelog }),
      excerpts: {
        ...(preambule === undefined ? {} : { preamble: preambule.content }),
        ...(essentiel === undefined ? {} : { essential: essentiel.content }),
      },
      ...(citations === undefined ? {} : { quotes: citations }),
      categories: categoriesVisees(ctx.outputs.get("Z4")),
      keywords: motsClesRetenus(ctx.outputs.get("Z4")),
    },
    {
      ...(couverture.ebookJpg === undefined ? {} : { coverEbookJpgPath: couverture.ebookJpg }),
      ...(couverture.fullWrapPdf === undefined ? {} : { fullWrapPdfPath: couverture.fullWrapPdf }),
      resizeJacket: redimensionnerJaquette,
    },
  );

  return { files: manifeste.files };
}

/* ------------------------------------------------------------------ nettoyage */

/** Utilitaire de test : un dossier temporaire jetable. */
export function dossierTemporaire(prefix: string): { path: string; supprimer: () => void } {
  const chemin = mkdtempSync(join(tmpdir(), prefix));
  return { path: chemin, supprimer: () => rmSync(chemin, { recursive: true, force: true }) };
}

export type { LaunchOptions };
