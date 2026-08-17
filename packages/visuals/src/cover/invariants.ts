/**
 * Les SEPT invariants du panneau arrière et du full-wrap (docs/11 §4.4) — « bloquants à
 * la fabrication », « violation = échec de fabrication, jamais un avertissement ».
 *
 * Les invariants 1 à 5 sont déjà refusés à la frontière I6 (`coverDirectionsSchema`) pour
 * épargner un rendu ; ils sont REJOUÉS ici parce que la fabrication ne fait pas confiance
 * à l'amont — une composition éditée à la main dans le studio (lot 8) n'est jamais
 * repassée par le schéma d'I6. Les invariants 6 (contraste sur le fond réellement rendu)
 * et 7 (non-duplication) ne peuvent vivre QU'ici : il leur faut le rendu et les autres
 * textes du livre.
 */

import sharp from "sharp";
import {
  BACK_COVER_WORD_BUDGET,
  countBackCoverWords,
  rectsOverlap,
  // ALIASÉ EXPRÈS. Deux constantes de ce dépôt portent le nom `GEOMETRY_TOLERANCE_MM` et
  // diffèrent d'un facteur cinq cent mille : celle-ci vaut 1 µm et absorbe l'arrondi binaire
  // (D-074) ; celle de `./geometry.js` vaut 0,5 mm et sert à comparer la géométrie qu'I6
  // recopie à la géométrie réelle. Importer l'une pour l'autre transformerait la tolérance
  // en permission — le défaut que D-074 dit explicitement être pire que celui qu'il corrige.
  GEOMETRY_TOLERANCE_MM as TOLERANCE_ARRONDI_MM,
  type BackCoverCopy,
  type CoverBlock,
  type CoverGeometry,
  type RectMm,
} from "@bookforge/shared";
import { CONTRAST_THRESHOLD, wcagContrastRatio } from "../color.js";
import { dosPeutPorterDuTexte, paveDeTexte, type ComposedCover } from "./compose.js";

export interface CoverInvariantViolation {
  /** Numéro docs/11 §4.4 — 1 à 7, plus le 8 ajouté ci-dessous. */
  invariant: number;
  layer?: string;
  message: string;
}

/** Numéro de l'invariant d'identité, au-delà des sept de docs/11 §4.4 — voir `checkCoverIdentity`. */
export const INVARIANT_IDENTITE = 8;

function rectContains(outer: RectMm, inner: RectMm): boolean {
  return (
    inner.xMm >= outer.xMm &&
    inner.yMm >= outer.yMm &&
    inner.xMm + inner.widthMm <= outer.xMm + outer.widthMm &&
    inner.yMm + inner.heightMm <= outer.yMm + outer.heightMm
  );
}

/** Invariant 1 — zone code-barres VIDE : aucune couche visible ne l'intersecte. */
export function checkBarcodeZone(
  blocks: readonly CoverBlock[],
  geometry: CoverGeometry,
): CoverInvariantViolation[] {
  const violations: CoverInvariantViolation[] = [];
  if (!blocks.some((block) => block.layer === "back.barcode-safe")) {
    violations.push({
      invariant: 1,
      message: "La couche « back.barcode-safe » est absente : la zone n'est pas réservée.",
    });
  }
  for (const block of blocks) {
    if (block.layer === "back.barcode-safe") continue;
    // Le fond continu passe sous le code-barres sans le gêner ; tout ce qui PORTE quelque
    // chose (texte, aplat) est fautif.
    if (block.kind === "image" && block.layer === "front.background") continue;
    if (rectsOverlap(block.rect, geometry.barcodeZone)) {
      violations.push({
        invariant: 1,
        layer: block.layer,
        message: `La couche « ${block.layer} » empiète sur la zone du code-barres KDP.`,
      });
    }
  }
  return violations;
}

/**
 * Invariant 2 — marge de sécurité : aucun texte près d'une coupe ni d'une pliure.
 *
 * DEUX MESURES, ET LA SECONDE EST CELLE QUI COMPTE.
 *
 * La première porte sur `block.rect` : la boîte que le modèle a DEMANDÉE. C'était la seule,
 * et elle ne prouve rien sur le papier — `composeCover` ne tronque ni ne redimensionne : si
 * le texte demande plus de lignes que la boîte n'en porte, il déborde par le haut et par le
 * bas, et le rectangle demandé, lui, reste impeccablement dans la surface de sécurité.
 *
 * La seconde porte sur `paveDeTexte` : la boîte que la composition a ÉCRITE. C'est elle que
 * le massicot rencontrera. Contrôler l'entrée d'une conversion sans jamais contrôler sa
 * sortie est la forme de vert menteur qui a déjà coûté le plus cher à ce projet (les
 * libellés mermaid en `foreignObject`) ; l'invariant 2 la portait aussi.
 */
export function checkSafetyMargins(
  blocks: readonly CoverBlock[],
  geometry: CoverGeometry,
): CoverInvariantViolation[] {
  const violations: CoverInvariantViolation[] = [];
  const foldBack = geometry.bleedMm + geometry.pageWidthMm;
  const foldFront = foldBack + geometry.spineMm;

  /** Les deux règles de l'invariant, appliquées à une boîte quelconque. */
  const fautes = (
    rect: RectMm,
    panel: CoverBlock["panel"],
  ): { coupe: boolean; pliure: boolean } => {
    const left = rect.xMm;
    const right = rect.xMm + rect.widthMm;
    /**
     * LA TOLÉRANCE D'UN MICRON, ICI AUSSI (D-155, et c'est le jumeau annoncé par D-074).
     *
     * D-074 a donné cette tolérance à `rectContains` et au contrôle de pliure du SCHÉMA
     * (`packages/shared/.../images.ts`), en notant que la pliure « n'a PAS mordu sur le
     * format 6×9 du run — mais c'est une coïncidence de gabarit ». Elle a mordu ici le
     * 2026-08-17, sur le même format : `COUVERTURE` a échoué trois fois de suite parce que
     * le bord gauche du bloc de dos manquait sa borne de **2,8 × 10⁻¹⁴ mm**.
     *
     * Le bloc n'est pas mal placé — il est placé EXACTEMENT sur la borne, et par le même
     * calcul : `mise-en-page.ts` pose `x = bleed + pageWidth + spineSafety`, l'invariant
     * compare à `foldBack + spineSafety`. Mêmes décimales, additionnées dans un autre ordre,
     * donc deux doubles distincts. Aucune composition ne pouvait satisfaire ce contrôle, et
     * le modèle n'avait aucun moyen de voir pourquoi — la dérive décrite par D-074.
     *
     * Le sens des signes est le même que dans `rectContains` : CLÉMENT d'un micron, un bloc
     * qui affleure la borne y tient. La marge de sécurité KDP reste tenue au dixième de
     * millimètre, mille fois plus grossier que cette tolérance.
     */
    const t = TOLERANCE_ARRONDI_MM;
    const loinDesPliures =
      panel === "back"
        ? right <= foldBack - geometry.safetyMm + t
        : panel === "front"
          ? left >= foldFront + geometry.safetyMm - t
          : left >= foldBack + geometry.spineSafetyMm - t &&
            right <= foldFront - geometry.spineSafetyMm + t;
    return { coupe: !rectContains(geometry.safeArea, rect), pliure: !loinDesPliures };
  };

  for (const block of blocks) {
    if (block.kind !== "text") continue;

    const demande = fautes(block.rect, block.panel);
    if (demande.coupe) {
      violations.push({
        invariant: 2,
        layer: block.layer,
        message: `La couche « ${block.layer} » sort de la surface de sécurité (coupe).`,
      });
      continue;
    }
    if (demande.pliure) {
      violations.push({
        invariant: 2,
        layer: block.layer,
        message: `La couche « ${block.layer} » passe trop près d'une pliure de dos.`,
      });
      continue;
    }

    // La boîte demandée est conforme : reste à savoir si le texte y tient.
    const pave = paveDeTexte(block);
    if (pave === undefined) continue;
    const ecrit = fautes(pave.rect, block.panel);
    if (!ecrit.coupe && !ecrit.pliure) continue;
    const cote = (valeur: number): string => valeur.toFixed(1);
    violations.push({
      invariant: 2,
      layer: block.layer,
      message:
        `Le texte de la couche « ${block.layer} » DÉBORDE de son bloc : ${pave.lignes.length} ` +
        `ligne(s) occupent ${cote(pave.rect.widthMm)} × ${cote(pave.rect.heightMm)} mm à partir de ` +
        `(${cote(pave.rect.xMm)} ; ${cote(pave.rect.yMm)}) alors que le bloc mesure ` +
        `${cote(block.rect.widthMm)} × ${cote(block.rect.heightMm)} mm à partir de ` +
        `(${cote(block.rect.xMm)} ; ${cote(block.rect.yMm)}). ` +
        (ecrit.coupe
          ? `Le texte posé sort de la surface de sécurité : il sera coupé à l'impression.`
          : `Le texte posé passe trop près d'une pliure de dos.`) +
        ` Raccourcissez le contenu, agrandissez le bloc ou baissez le corps.`,
    });
  }
  return violations;
}

/**
 * Invariant 3 — texte de dos présent SI ET SEULEMENT SI le dos peut le PORTER.
 *
 * La règle disait « si et seulement si le seuil KDP est atteint », et le seuil KDP ne parle
 * que du nombre de pages. Deux conditions y sont confondues : le DROIT d'écrire sur le dos
 * (plus de 79 pages) et la PLACE d'y écrire (l'épaisseur du dos, moins ses deux marges de
 * sécurité). Entre 80 et ~112 pages, le droit existe et la place manque : le dos était alors
 * sommé de porter un texte qu'aucune composition ne pouvait y faire tenir, et l'invariant 2
 * refusait ensuite ce que l'invariant 3 avait exigé (D-156).
 *
 * `dosPeutPorterDuTexte` porte les deux conditions, et c'est la MÊME fonction que consulte
 * `mise-en-page` pour décider de poser le bloc. Un dos muet n'est une faute que si le dos
 * pouvait parler.
 */
export function checkSpineText(
  blocks: readonly CoverBlock[],
  spineText: string | undefined,
  geometry: CoverGeometry,
): CoverInvariantViolation[] {
  const aDuTexte =
    Boolean(spineText?.trim()) ||
    blocks.some(
      (block) => block.panel === "spine" && block.kind === "text" && block.content?.trim(),
    );
  const peutPorter = dosPeutPorterDuTexte(geometry);
  if (aDuTexte === peutPorter) return [];
  return [
    {
      invariant: 3,
      message: peutPorter
        ? "Le dos est assez épais pour porter du texte, et il est muet."
        : geometry.spineTextAllowed
          ? `Le dos ne fait que ${(geometry.spineMm - 2 * geometry.spineSafetyMm).toFixed(2)} mm ` +
            `entre ses marges de sécurité : aucune ligne au plancher de la charte n'y tient. ` +
            `KDP l'autoriserait, la géométrie non — ce dos se laisse muet.`
          : "Le dos est trop mince pour porter du texte : KDP refusera l'impression.",
    },
  ];
}

/** Invariant 4 — accroche présente : un panneau arrière muet ne part pas en fabrication. */
export function checkHook(blocks: readonly CoverBlock[]): CoverInvariantViolation[] {
  const hook = blocks.find((block) => block.layer === "back.hook");
  if (hook?.content?.trim()) return [];
  return [
    {
      invariant: 4,
      layer: "back.hook",
      message: "Accroche absente ou vide sur le panneau arrière.",
    },
  ];
}

/** Invariant 5 — budget de texte : 150 mots au plus, RECALCULÉS, jamais crus. */
export function checkWordBudget(backCover: BackCoverCopy): CoverInvariantViolation[] {
  const reels = countBackCoverWords(backCover);
  if (reels <= BACK_COVER_WORD_BUDGET) return [];
  return [
    {
      invariant: 5,
      message: `Panneau arrière de ${reels} mots — le budget physique est de ${BACK_COVER_WORD_BUDGET}.`,
    },
  ];
}

/**
 * Invariant 6 — contraste ≥ 4.5:1 « mesuré sur le fond réellement rendu sous le bloc
 * (pas sur la couleur nominale de la charte) ». La composition est rendue SANS ses
 * couches de texte, la couleur moyenne sous chaque bloc de texte est échantillonnée, et
 * le ratio WCAG est calculé contre la couleur du texte.
 */
export async function checkContrastOnRender(
  composedWithoutText: ComposedCover,
  blocks: readonly CoverBlock[],
  textColor: string,
): Promise<CoverInvariantViolation[]> {
  const largeurPx = 600;
  const echelle = largeurPx / composedWithoutText.widthMm;
  const densite = (largeurPx / (composedWithoutText.widthMm / 25.4)) * (72 / 96);
  const png = await sharp(Buffer.from(composedWithoutText.svg, "utf8"), { density: densite })
    .resize({ width: largeurPx })
    .flatten({ background: "#ffffff" })
    .png()
    .toBuffer();
  const meta = await sharp(png).metadata();
  const hauteurPx = meta.height ?? Math.round(composedWithoutText.heightMm * echelle);

  const violations: CoverInvariantViolation[] = [];
  for (const block of blocks) {
    if (block.kind !== "text" || !block.content?.trim()) continue;
    const left = Math.max(0, Math.floor(block.rect.xMm * echelle));
    const top = Math.max(0, Math.floor(block.rect.yMm * echelle));
    const width = Math.max(1, Math.min(Math.ceil(block.rect.widthMm * echelle), largeurPx - left));
    const height = Math.max(1, Math.min(Math.ceil(block.rect.heightMm * echelle), hauteurPx - top));
    const stats = await sharp(png).extract({ left, top, width, height }).stats();
    const [r, g, b] = stats.channels;
    if (!r || !g || !b) continue;
    const hex = `#${[r.mean, g.mean, b.mean]
      .map((moyenne) => Math.round(moyenne).toString(16).padStart(2, "0"))
      .join("")}`;
    const ratio = wcagContrastRatio(textColor, hex);
    if (ratio < CONTRAST_THRESHOLD) {
      violations.push({
        invariant: 6,
        layer: block.layer,
        message:
          `Contraste ${ratio.toFixed(2)}:1 sous « ${block.layer} » (fond rendu ${hex}) — ` +
          `seuil ${CONTRAST_THRESHOLD}:1.`,
      });
    }
  }
  return violations;
}

function normaliserTexte(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Invariant 7 — non-duplication : l'accroche n'est identique mot pour mot ni à la
 * description Amazon (Z3) ni au résumé intérieur — « contextes de lecture différents ».
 */
export function checkNonDuplication(
  hook: string,
  amazonDescription: string | undefined,
  interiorSummary: string | undefined,
): CoverInvariantViolation[] {
  const violations: CoverInvariantViolation[] = [];
  const accroche = normaliserTexte(hook);
  if (accroche.length === 0) return violations;
  if (amazonDescription !== undefined && normaliserTexte(amazonDescription) === accroche) {
    violations.push({
      invariant: 7,
      layer: "back.hook",
      message: "L'accroche recopie mot pour mot la description Amazon (Z3).",
    });
  }
  if (interiorSummary !== undefined && normaliserTexte(interiorSummary) === accroche) {
    violations.push({
      invariant: 7,
      layer: "back.hook",
      message: "L'accroche recopie mot pour mot le résumé intérieur.",
    });
  }
  return violations;
}

/* =================================== invariant 8 — la couverture porte CE livre */

/**
 * L'identité du livre que la face avant doit porter. Elle ne vient PAS d'I6 : le modèle
 * écrirait ce qu'il a composé, et la comparaison serait circulaire. Elle vient de la
 * fiche du livre — titre retenu, sous-titre, nom de plume de la persona.
 */
export interface CoverIdentity {
  /** Le titre du livre tel qu'il part en fabrication. */
  title: string;
  /** Le sous-titre, quand il existe — souvent posé dans sa propre couche. */
  subtitle?: string;
  /** Le nom de plume, celui qui doit s'imprimer sous le titre. */
  penName: string;
}

/** Part des mots attendus qu'un texte posé doit reprendre pour « porter » l'attendu. */
const COUVERTURE_MOTS_MINIMALE = 0.7;

/**
 * Normalise un titre ou un nom pour la comparaison : casse, accents, apostrophes et
 * guillemets typographiques, tirets de toutes largeurs, espaces insécables et fines.
 *
 * Cette tolérance est indispensable et strictement bornée : le modèle compose « L'Art
 * d'archiver » là où la base dit « L'art d'archiver », et refuser sur une apostrophe
 * courbe serait un faux positif. Elle ne va PAS jusqu'à ignorer les mots : c'est
 * exactement ce que l'invariant doit voir.
 */
function normaliserIdentite(valeur: string): string {
  return (
    valeur
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .replace(/[\u2018\u2019\u02bc]/g, "'")
      .replace(/[\u201c\u201d\u00ab\u00bb]/g, '"')
      .replace(/[\u2010-\u2015\u2212]/g, "-")
      .replace(/[\u00a0\u202f\u2009]/g, " ")
      // Toute ponctuation devient une coupure de mot. Sans cela, une couverture qui pose son
      // titre entre guillemets ou le termine par un point n'aurait plus AUCUN mot en commun
      // avec la fiche du livre — un faux positif garanti sur une couverture parfaitement juste.
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** Part des mots de `attendu` que l'on retrouve dans `pose`, de 0 à 1. */
function couvertureDesMots(attendu: string, pose: string): number {
  const mots = attendu.split(" ").filter(Boolean);
  if (mots.length === 0) return 0;
  const poses = new Set(pose.split(" ").filter(Boolean));
  return mots.filter((mot) => poses.has(mot)).length / mots.length;
}

/**
 * Le texte posé porte-t-il le titre du livre ? Quatre formes sont admises, et une seule
 * est refusée : celle qui n'a rien à voir.
 *
 * 1. Égalité au titre, ou au titre suivi du sous-titre (les deux couches fusionnées).
 * 2. Un PRÉFIXE de « titre + sous-titre » : la couverture porte le titre seul et laisse le
 *    sous-titre à `front.subtitle`. Le préfixe doit tout de même couvrir 40 % du titre —
 *    « Le » n'est pas un titre.
 * 3. Le titre suivi d'autre chose (accroche de couverture, mention de collection).
 * 4. Sinon, une reprise d'au moins 70 % des mots attendus : le modèle a réordonné ou
 *    ponctué autrement, mais c'est bien le titre de ce livre.
 */
function porteLeTitre(pose: string, titre: string, sousTitre: string | undefined): boolean {
  const attendu = normaliserIdentite(titre);
  const complet = normaliserIdentite(sousTitre === undefined ? titre : `${titre} ${sousTitre}`);
  if (attendu.length === 0) return false;
  if (pose === attendu || pose === complet) return true;
  if (complet.startsWith(pose) && pose.length >= attendu.length * 0.4) return true;
  if (pose.startsWith(attendu)) return true;
  return couvertureDesMots(attendu, pose) >= COUVERTURE_MOTS_MINIMALE;
}

/** Le texte posé porte-t-il le nom de plume ? « par Camille Verne » compte, « Anonyme » non. */
function porteLeNom(pose: string, nom: string): boolean {
  const attendu = normaliserIdentite(nom);
  if (attendu.length === 0) return false;
  const nu = pose.replace(/^(par|by|de)\s+/, "");
  if (nu.includes(attendu)) return true;
  return couvertureDesMots(attendu, nu) >= COUVERTURE_MOTS_MINIMALE;
}

/**
 * Invariant 8 — LA COUVERTURE PORTE LE TITRE ET L'AUTEUR DE CE LIVRE-CI.
 *
 * Il ne figure pas dans les sept de docs/11 §4.4, et il est ajouté ici parce que le premier
 * livre du produit en a montré le besoin de la façon la plus nette : sa couverture affichait
 * « Guide de test » et « Camille Verne » — le titre et l'auteur du GABARIT de démonstration,
 * pas les siens. Le texte de la face avant vient entièrement de `i6.blocks`, c'est-à-dire de
 * la sortie du modèle, et absolument rien ne le confrontait à la fiche du livre. Une
 * couverture peut donc être irréprochable sur les sept invariants — zone code-barres nette,
 * marges tenues, contraste mesuré — et vendre un autre livre.
 *
 * C'est la définition même d'un invariant de fabrication : « violation = échec de
 * fabrication, jamais un avertissement » (docs/11 §4.4).
 *
 * L'IDENTITÉ ABSENTE EST ELLE-MÊME UNE VIOLATION. Elle est optionnelle dans le TYPE d'entrée
 * pour que l'appelant reste compilable le temps d'être branché, jamais pour que le contrôle
 * puisse être sauté : un contrôle qu'on peut oublier de brancher ne protège personne.
 */
export function checkCoverIdentity(
  blocks: readonly CoverBlock[],
  identity: CoverIdentity | undefined,
): CoverInvariantViolation[] {
  if (identity === undefined) {
    return [
      {
        invariant: INVARIANT_IDENTITE,
        message:
          "Identité du livre non fournie à runCoverInvariants : impossible de vérifier que la " +
          "couverture porte le titre et l'auteur de CE livre. Passer `bookIdentity` " +
          "(titre, sous-titre, nom de plume) depuis la fiche du livre.",
      },
    ];
  }

  const violations: CoverInvariantViolation[] = [];
  const contenu = (layer: string): string =>
    blocks.find((block) => block.layer === layer)?.content?.trim() ?? "";

  const titrePose = contenu("front.title");
  if (titrePose.length === 0) {
    violations.push({
      invariant: INVARIANT_IDENTITE,
      layer: "front.title",
      message: `La face avant ne porte aucun titre : elle devrait porter « ${identity.title} ».`,
    });
  } else if (!porteLeTitre(normaliserIdentite(titrePose), identity.title, identity.subtitle)) {
    violations.push({
      invariant: INVARIANT_IDENTITE,
      layer: "front.title",
      message:
        `La face avant annonce « ${titrePose} » alors que le livre s'intitule ` +
        `« ${identity.title} ». Reprendre le titre du livre dans la couche front.title.`,
    });
  }

  const auteurPose = contenu("front.author");
  if (auteurPose.length === 0) {
    violations.push({
      invariant: INVARIANT_IDENTITE,
      layer: "front.author",
      message: `La face avant ne porte aucun nom d'auteur : elle devrait porter « ${identity.penName} ».`,
    });
  } else if (!porteLeNom(normaliserIdentite(auteurPose), identity.penName)) {
    violations.push({
      invariant: INVARIANT_IDENTITE,
      layer: "front.author",
      message:
        `La face avant signe « ${auteurPose} » alors que le livre est signé ` +
        `« ${identity.penName} ». Reprendre le nom de plume dans la couche front.author.`,
    });
  }
  return violations;
}

export interface CoverInvariantsInput {
  geometry: CoverGeometry;
  blocks: readonly CoverBlock[];
  backCover: BackCoverCopy;
  spineText?: string;
  textColor: string;
  composedWithoutText: ComposedCover;
  amazonDescription?: string;
  interiorSummary?: string;
  /**
   * Titre, sous-titre et nom de plume du livre, pris sur SA fiche et non sur la sortie du
   * modèle (invariant 8). Optionnel dans le type uniquement pour que l'appelant reste
   * compilable avant branchement : ne pas le fournir produit une violation, jamais un
   * laissez-passer. Côté worker, la source est `ctx.options.title` / `ctx.options.subtitle`
   * (ou le titre retenu par Z1 s'il fait autorité) et `ctx.persona.penName`.
   */
  bookIdentity?: CoverIdentity;
}

/** Les sept de docs/11 §4.4, plus l'identité. Une liste vide est le SEUL laissez-passer. */
export async function runCoverInvariants(
  input: CoverInvariantsInput,
): Promise<CoverInvariantViolation[]> {
  const hook = input.blocks.find((block) => block.layer === "back.hook")?.content ?? "";
  return [
    ...checkBarcodeZone(input.blocks, input.geometry),
    ...checkSafetyMargins(input.blocks, input.geometry),
    ...checkSpineText(input.blocks, input.spineText, input.geometry),
    ...checkHook(input.blocks),
    ...checkWordBudget(input.backCover),
    ...(await checkContrastOnRender(input.composedWithoutText, input.blocks, input.textColor)),
    ...checkNonDuplication(hook, input.amazonDescription, input.interiorSummary),
    ...checkCoverIdentity(input.blocks, input.bookIdentity),
  ];
}
