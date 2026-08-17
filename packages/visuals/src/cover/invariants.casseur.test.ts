/**
 * RELECTURE ADVERSARIALE — LES SEPT INVARIANTS (docs/17 §5, rôle « casseur »).
 *
 * Attaque GÉOMÉTRIQUE : rectangles tangents bord à bord, chevauchement d'un centième de
 * millimètre, blocs exactement SUR la marge, texte de dos à la frontière 79/80 pages,
 * budget à exactement 150/151 mots, accroche d'espaces, duplication à la casse près,
 * et la question « quel bloc image a le droit de toucher la zone code-barres ? ».
 */

import { describe, expect, it } from "vitest";
import {
  backCoverCopySchema,
  coverDirectionSchema,
  type BackCoverCopy,
  type CoverBlock,
} from "@bookforge/shared";
import { composeCover, dosPeutPorterDuTexte } from "./compose.js";
import { expectedCoverGeometry } from "./geometry.js";
import {
  checkBarcodeZone,
  checkCoverIdentity,
  checkHook,
  checkNonDuplication,
  checkSafetyMargins,
  checkSpineText,
  checkContrastOnRender,
  checkWordBudget,
} from "./invariants.js";

/* ------------------------------------------------------------------ fixtures */

const { geometry } = expectedCoverGeometry({
  trimWidthIn: 6,
  trimHeightIn: 9,
  pageCount: 300,
  paper: "white",
});

const zone = geometry.barcodeZone;
const foldBack = geometry.bleedMm + geometry.pageWidthMm; // 155.58
const foldFront = foldBack + geometry.spineMm; // 172.74

function bloc(surcharges: Partial<CoverBlock> & Pick<CoverBlock, "layer" | "panel">): CoverBlock {
  return {
    kind: "text",
    content: "Contenu.",
    rect: { xMm: 20, yMm: 30, widthMm: 100, heightMm: 40 },
    ...surcharges,
  } as CoverBlock;
}

const RESERVE: CoverBlock = bloc({
  layer: "back.barcode-safe",
  panel: "back",
  kind: "reserved",
  content: undefined,
  rect: { ...zone },
});

/* ======================================== invariant 1 — zone code-barres VIDE */

describe("invariant 1 — la zone du code-barres, au millième près", () => {
  it("sans couche back.barcode-safe : violation — la zone n'est pas réservée", () => {
    const violations = checkBarcodeZone([bloc({ layer: "back.hook", panel: "back" })], geometry);
    expect(violations.some((v) => v.message.includes("back.barcode-safe"))).toBe(true);
  });

  it("TANGENT bord à bord (le bord droit du bloc SUR le bord gauche de la zone) : pas un chevauchement", () => {
    const tangent = bloc({
      layer: "back.pitch",
      panel: "back",
      rect: { xMm: zone.xMm - 50, yMm: zone.yMm, widthMm: 50, heightMm: 10 },
    });
    expect(checkBarcodeZone([RESERVE, tangent], geometry)).toEqual([]);
  });

  it("un CENTIÈME de millimètre de chevauchement : violation — rien ne s'imprime sous le code-barres", () => {
    const empiete = bloc({
      layer: "back.pitch",
      panel: "back",
      rect: { xMm: zone.xMm - 50, yMm: zone.yMm, widthMm: 50.01, heightMm: 10 },
    });
    const violations = checkBarcodeZone([RESERVE, empiete], geometry);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.layer).toBe("back.pitch");
  });

  it("le fond continu (image front.background) TRAVERSE la zone sans violation — il passe dessous", () => {
    const fond = bloc({
      layer: "front.background",
      panel: "front",
      kind: "image",
      content: undefined,
      rect: { xMm: 0, yMm: 0, widthMm: geometry.widthMm, heightMm: geometry.heightMm },
    });
    expect(checkBarcodeZone([RESERVE, fond], geometry)).toEqual([]);
  });

  it("un APLAT image qui n'est pas le fond (front.veil) posé sur la zone : violation — il PORTE quelque chose", () => {
    const voile = bloc({
      layer: "front.veil",
      panel: "front",
      kind: "image",
      content: undefined,
      rect: { xMm: zone.xMm, yMm: zone.yMm, widthMm: zone.widthMm, heightMm: zone.heightMm },
    });
    const violations = checkBarcodeZone([RESERVE, voile], geometry);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.layer).toBe("front.veil");
  });

  it("la couche réservée elle-même occupe la zone SANS violation — elle EST la zone", () => {
    expect(checkBarcodeZone([RESERVE], geometry)).toEqual([]);
  });
});

/* ==================================== invariant 2 — marges de sécurité EXACTES */

describe("invariant 2 — blocs exactement SUR la marge (la frontière est inclusive)", () => {
  it("un bloc posé PILE sur le coin de la surface sûre : conforme", () => {
    const surLaMarge = bloc({
      layer: "back.hook",
      panel: "back",
      rect: { xMm: geometry.safeArea.xMm, yMm: geometry.safeArea.yMm, widthMm: 40, heightMm: 20 },
    });
    expect(checkSafetyMargins([surLaMarge], geometry)).toEqual([]);
  });

  it("un CENTIÈME de millimètre dans le fond perdu : violation « coupe »", () => {
    const dehors = bloc({
      layer: "back.hook",
      panel: "back",
      rect: { xMm: geometry.safeArea.xMm - 0.01, yMm: 30, widthMm: 40, heightMm: 20 },
    });
    const violations = checkSafetyMargins([dehors], geometry);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain("coupe");
  });

  it("panneau ARRIÈRE : bord droit PILE à safetyMm de la pliure — conforme ; 0,01 mm plus loin — violation « pliure »", () => {
    const limite = foldBack - geometry.safetyMm;
    const pile = bloc({
      layer: "back.pitch",
      panel: "back",
      rect: { xMm: limite - 40, yMm: 30, widthMm: 40, heightMm: 20 },
    });
    expect(checkSafetyMargins([pile], geometry)).toEqual([]);
    const tropLoin = bloc({
      layer: "back.pitch",
      panel: "back",
      rect: { xMm: limite - 40, yMm: 30, widthMm: 40.01, heightMm: 20 },
    });
    const violations = checkSafetyMargins([tropLoin], geometry);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain("pliure");
  });

  it("panneau AVANT : bord gauche PILE à safetyMm de la pliure — conforme ; 0,01 mm plus près — violation", () => {
    const limite = foldFront + geometry.safetyMm;
    const pile = bloc({
      layer: "front.title",
      panel: "front",
      rect: { xMm: limite, yMm: 40, widthMm: 60, heightMm: 30 },
    });
    expect(checkSafetyMargins([pile], geometry)).toEqual([]);
    const tropPres = bloc({
      layer: "front.title",
      panel: "front",
      rect: { xMm: limite - 0.01, yMm: 40, widthMm: 60, heightMm: 30 },
    });
    expect(checkSafetyMargins([tropPres], geometry)).toHaveLength(1);
  });

  it("DOS : le dégagement propre au dos (spineSafetyMm), pas la marge du texte courant", () => {
    // Avec la marge courante (6,35 mm), un dos de 17,16 mm n'aurait aucune place : la
    // contrainte serait insatisfiable. Le bloc suivant ne vit QUE grâce à spineSafetyMm.
    const dosPile = bloc({
      layer: "spine.title",
      panel: "spine",
      rect: {
        xMm: foldBack + geometry.spineSafetyMm,
        yMm: 40,
        widthMm: geometry.spineMm - 2 * geometry.spineSafetyMm,
        heightMm: 150,
      },
    });
    expect(checkSafetyMargins([dosPile], geometry)).toEqual([]);
    const deborde = bloc({
      layer: "spine.title",
      panel: "spine",
      rect: {
        xMm: foldBack + geometry.spineSafetyMm - 0.01,
        yMm: 40,
        widthMm: geometry.spineMm - 2 * geometry.spineSafetyMm,
        heightMm: 150,
      },
    });
    expect(checkSafetyMargins([deborde], geometry)).toHaveLength(1);
  });

  it("les blocs image et réservés ne sont PAS soumis aux marges du texte", () => {
    const fond = bloc({
      layer: "front.background",
      panel: "front",
      kind: "image",
      content: undefined,
      rect: { xMm: 0, yMm: 0, widthMm: geometry.widthMm, heightMm: geometry.heightMm },
    });
    expect(checkSafetyMargins([fond, RESERVE], geometry)).toEqual([]);
  });
});

/* ======================================= invariant 3 — texte de dos, 79/80 pages */

describe("invariant 3 — texte de dos à la frontière KDP (79/80 pages)", () => {
  const geo79 = expectedCoverGeometry({
    trimWidthIn: 6,
    trimHeightIn: 9,
    pageCount: 79,
    paper: "white",
  }).geometry;
  const geo80 = expectedCoverGeometry({
    trimWidthIn: 6,
    trimHeightIn: 9,
    pageCount: 80,
    paper: "white",
  }).geometry;
  const geoPage = (pageCount: number) =>
    expectedCoverGeometry({ trimWidthIn: 6, trimHeightIn: 9, pageCount, paper: "white" }).geometry;
  const geoEpais = geoPage(300);
  const blocDos = bloc({ layer: "spine.title", panel: "spine", content: "Titre du dos" });

  it("79 pages + texte de dos : violation — KDP refusera l'impression", () => {
    expect(geo79.spineTextAllowed).toBe(false);
    const violations = checkSpineText([blocDos], undefined, geo79);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain("mince");
  });

  it("80 pages : KDP autorise, mais le dos n'a PAS la place — un texte de dos est refusé", () => {
    // Le seuil KDP est bien franchi ; c'est la géométrie qui refuse. 80 pages font un dos de
    // 4,6 mm, dont 1,4 mm entre les marges de sécurité, pour une ligne qui en demande 3,24.
    expect(geo80.spineTextAllowed, "KDP autorise dès 80 pages").toBe(true);
    expect(dosPeutPorterDuTexte(geo80), "la place, elle, manque").toBe(false);
    const violations = checkSpineText([blocDos], undefined, geo80);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain("marges de sécurité");
  });

  it("80 pages et dos MUET : CONFORME — on n'exige pas un texte qui ne tient pas (D-156)", () => {
    // C'est l'inversion de D-156 : la règle exigeait ce texte, et l'invariant 2 le refusait
    // ensuite. Entre 80 et 112 pages, aucun livre n'était fabricable.
    expect(checkSpineText([], undefined, geo80)).toEqual([]);
  });

  it("un spineText fait d'ESPACES ne compte pas comme texte de dos (79 pages : conforme)", () => {
    expect(checkSpineText([], "   ", geo79)).toEqual([]);
  });

  it("un bloc de dos au contenu d'espaces ne compte pas non plus (79 pages : conforme)", () => {
    const vide = bloc({ layer: "spine.title", panel: "spine", content: "  " });
    expect(checkSpineText([vide], undefined, geo79)).toEqual([]);
  });

  it("le spineText hors blocs suffit à satisfaire un dos épais", () => {
    expect(checkSpineText([], "Titre — Auteur", geoEpais)).toEqual([]);
  });

  it("112 → 113 pages : la SECONDE frontière, celle de la place", () => {
    // Le dos gagne 0,057 mm par page. À 113 pages il atteint 3,28 mm utiles, la première
    // valeur qui porte une ligne au plancher de la charte (3,2385 mm).
    expect(dosPeutPorterDuTexte(geoPage(112)), "112 pages : encore trop mince").toBe(false);
    expect(dosPeutPorterDuTexte(geoPage(113)), "113 pages : la place y est").toBe(true);
    // Et le si-et-seulement-si joue de nouveau dans les deux sens, une fois la place acquise.
    expect(checkSpineText([blocDos], undefined, geoPage(113))).toEqual([]);
    const muet = checkSpineText([], undefined, geoPage(113));
    expect(muet).toHaveLength(1);
    expect(muet[0]?.message).toContain("muet");
  });
});

/* ============================================ invariant 4 — accroche présente */

describe("invariant 4 — l'accroche, jusque dans la couche posée", () => {
  it("une accroche d'ESPACES est une accroche absente", () => {
    const violations = checkHook([bloc({ layer: "back.hook", panel: "back", content: " \n\t " })]);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.invariant).toBe(4);
  });

  it("aucun bloc back.hook : violation", () => {
    expect(checkHook([bloc({ layer: "back.pitch", panel: "back" })])).toHaveLength(1);
  });

  it("une accroche réelle : conforme", () => {
    expect(checkHook([bloc({ layer: "back.hook", panel: "back", content: "Et si… ?" })])).toEqual(
      [],
    );
  });
});

/* ===================================== invariant 5 — budget à 150/151 mots pile */

function quatrieme(motsDePitch: number): BackCoverCopy {
  // category + hook + proof.quote + proof.attribution + bio + footer = 6 mots exactement.
  return backCoverCopySchema.parse({
    category: "Pratique",
    hook: "Agissez.",
    bullets: [],
    pitch: Array.from({ length: motsDePitch }, (_, i) => `mot${i}`).join(" "),
    proof: { quote: "Indispensable.", attribution: "Presse" },
    bio: "Auteur.",
    footer: "editions.example",
    wordCount: 6 + motsDePitch,
  });
}

describe("invariant 5 — budget RECALCULÉ, frontière exacte", () => {
  it("exactement 150 mots : conforme — le budget est « au plus 150 », pas « moins de 150 »", () => {
    expect(checkWordBudget(quatrieme(144))).toEqual([]);
  });

  it("151 mots : violation, avec le compte RÉEL dans le message", () => {
    const violations = checkWordBudget(quatrieme(145));
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain("151");
  });

  it("le wordCount ANNONCÉ par le modèle n'est pas cru : 151 mots déclarés « 10 » restent 151", () => {
    const menteur = { ...quatrieme(145), wordCount: 10 };
    expect(checkWordBudget(menteur)).toHaveLength(1);
  });
});

/* ============================ invariant 8 — identité du livre, aux deux frontières */

describe("invariant 8 — les deux seuils de tolérance, testés de part et d'autre", () => {
  const face = (titre: string, auteur: string): CoverBlock[] => [
    bloc({ layer: "front.title", panel: "front", content: titre }),
    bloc({ layer: "front.author", panel: "front", content: auteur }),
  ];
  const identite = (title: string): { title: string; penName: string } => ({
    title,
    penName: "Camille Verne",
  });

  it("SEUIL DU PRÉFIXE : 40 % du titre passe, un caractère de moins ne passe plus", () => {
    // Titre normalisé de 40 caractères : le préfixe doit en couvrir 16.
    const titre = "abcde fghij klmno pqrst uvwxy zabcd efghi"; // 41 caractères
    const seuil = Math.ceil(titre.length * 0.4);
    const assez = titre.slice(0, seuil).trimEnd();
    const troisPeu = titre.slice(0, Math.floor(titre.length * 0.4) - 4).trimEnd();
    expect(checkCoverIdentity(face(assez, "Camille Verne"), identite(titre))).toEqual([]);
    expect(checkCoverIdentity(face(troisPeu, "Camille Verne"), identite(titre)).length).toBe(1);
  });

  it("SEUIL DE COUVERTURE : sept mots sur dix passent, six ne passent pas", () => {
    const titre = "alpha bravo charlie delta echo foxtrot golf hotel india juliett";
    const sept = "alpha bravo charlie delta echo foxtrot golf en pratique";
    const six = "alpha bravo charlie delta echo foxtrot en pratique";
    // Ni l'un ni l'autre n'est un préfixe du titre — les deux mots ajoutés cassent la
    // comparaison littérale. C'est donc bien la couverture de mots qui tranche.
    expect(checkCoverIdentity(face(sept, "Camille Verne"), identite(titre))).toEqual([]);
    expect(checkCoverIdentity(face(six, "Camille Verne"), identite(titre)).length).toBe(1);
  });

  it("un titre POSÉ fait d'espaces vaut un titre absent", () => {
    const violations = checkCoverIdentity(face("   \n ", "Camille Verne"), identite("Un titre"));
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain("aucun titre");
  });

  it("un titre de livre VIDE ne laisse rien passer — il ne rend pas le contrôle complaisant", () => {
    const violations = checkCoverIdentity(face("N'importe quoi", "Camille Verne"), {
      title: "   ",
      penName: "Camille Verne",
    });
    expect(violations.some((violation) => violation.layer === "front.title")).toBe(true);
  });

  it("les deux défauts à la fois : deux violations distinctes, une par couche", () => {
    const violations = checkCoverIdentity(face("Autre chose", "Quelqu'un d'autre"), {
      title: "Sauvegarder ses fichiers",
      penName: "Camille Verne",
    });
    expect(violations).toHaveLength(2);
    expect(violations.map((violation) => violation.layer)).toEqual(["front.title", "front.author"]);
  });

  it("un homonyme partiel ne suffit pas : « Verne » seul n'est pas « Camille Verne »", () => {
    const violations = checkCoverIdentity(face("Sauvegarder ses fichiers", "Verne"), {
      title: "Sauvegarder ses fichiers",
      penName: "Camille Verne",
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]?.layer).toBe("front.author");
  });
});

/* ================================== invariant 7 — non-duplication, casse/espaces */

describe("invariant 7 — l'accroche contre Z3, à la casse et aux espaces près", () => {
  const accroche = "Vos données méritent mieux qu'un tiroir.";

  it("recopie avec CASSE différente et espaces doublés : attrapée quand même", () => {
    const violations = checkNonDuplication(
      accroche,
      "VOS DONNÉES   MÉRITENT MIEUX QU'UN TIROIR.",
      undefined,
    );
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain("Amazon");
  });

  it("recopie du résumé intérieur avec sauts de ligne : attrapée", () => {
    const violations = checkNonDuplication(
      accroche,
      undefined,
      "vos données\nméritent mieux\nqu'un tiroir.",
    );
    expect(violations).toHaveLength(1);
  });

  it("les DEUX recopies à la fois : deux violations distinctes", () => {
    expect(checkNonDuplication(accroche, accroche, accroche)).toHaveLength(2);
  });

  it("une accroche vide ne déclenche rien ici — c'est l'invariant 4 qui la juge", () => {
    expect(checkNonDuplication("", "", "")).toEqual([]);
  });

  it("LIMITE ASSUMÉE : un point final en plus suffit à passer (« mot pour mot » strict)", () => {
    expect(checkNonDuplication(accroche, accroche.slice(0, -1), undefined)).toEqual([]);
  });

  it("une description Amazon ABSENTE (étape Z3 partielle) ne vaut pas duplication", () => {
    expect(checkNonDuplication(accroche, undefined, undefined)).toEqual([]);
  });
});

/* ============================ invariant 6 — contraste sur le fond RÉELLEMENT rendu */

describe("invariant 6 — le contraste se mesure sur les pixels, pas sur la charte", () => {
  const clair = coverDirectionSchema.parse({
    name: "Clair",
    concept: "Fond crème uni.",
    symbolique: "Calme.",
    palette: ["#f5f2ea", "#efe9dc"],
    titleFont: "Serif",
    bodyFont: "Sans",
    backgroundBrief: "Aplat clair, aucune lettre.",
    thumbnailArgument: "Contraste du titre.",
    comparablesReference: ["Essentialism"],
    risk: "Fadeur.",
  });
  const blocTitre = bloc({
    layer: "front.title",
    panel: "front",
    content: "Titre",
    rect: { xMm: 180, yMm: 40, widthMm: 120, heightMm: 60 },
  });

  it("texte BLANC sur fond crème : violation n° 6, avec le fond échantillonné dans le message", async () => {
    const style = { fontFamily: "Sans", textColor: "#ffffff" };
    const sansTexte = composeCover(clair, geometry, [blocTitre], style, {
      includeTextLayers: false,
    });
    const violations = await checkContrastOnRender(sansTexte, [blocTitre], "#ffffff");
    expect(violations).toHaveLength(1);
    expect(violations[0]?.invariant).toBe(6);
    expect(violations[0]?.layer).toBe("front.title");
  });

  it("texte NOIR sur le même fond : conforme", async () => {
    const style = { fontFamily: "Sans", textColor: "#111111" };
    const sansTexte = composeCover(clair, geometry, [blocTitre], style, {
      includeTextLayers: false,
    });
    expect(await checkContrastOnRender(sansTexte, [blocTitre], "#111111")).toEqual([]);
  });

  it("les blocs sans texte (image, réservé, vide) ne sont pas mesurés", async () => {
    const style = { fontFamily: "Sans", textColor: "#ffffff" };
    const sansTexte = composeCover(clair, geometry, [RESERVE], style, {
      includeTextLayers: false,
    });
    expect(await checkContrastOnRender(sansTexte, [RESERVE], "#ffffff")).toEqual([]);
  });
});

/**
 * D-155 — LE BLOC DE DOS QUE LE DÉPÔT POSE LUI-MÊME DOIT PASSER SON PROPRE CONTRÔLE.
 *
 * `COUVERTURE` a échoué trois fois sur « Le Second » le 2026-08-17, sur un bloc que
 * `mise-en-page.ts` avait posé EXACTEMENT à la borne : bord gauche à 2,8 × 10⁻¹⁴ mm sous
 * `foldBack + spineSafetyMm`. Vingt-huit femtomètres.
 *
 * La cause est celle de D-074 : `mise-en-page.ts` calcule `bleed + pageWidth + spineSafety`,
 * l'invariant compare à `(bleed + pageWidth) + spineSafety`. Mêmes décimales, additionnées
 * dans un autre ordre, deux doubles distincts. D-074 avait donné la tolérance au contrôle du
 * schéma en écrivant que la pliure « n'a PAS mordu sur le format 6×9 du run — mais c'est une
 * coïncidence de gabarit ». Les tests ci-dessus travaillent à 300 pages, où la coïncidence
 * tient encore ; il manquait le gabarit où elle cesse.
 *
 * Ce test ne fabrique donc AUCUN rectangle à la main : il rejoue le calcul du dépôt.
 */
describe("D-155 — pliure de dos : la borne posée par le dépôt est atteignable", () => {
  const mm = (v: number): number => Math.round(v * 100) / 100;
  // 90 pages : l'estimation réelle de « Le Second » (18 736 mots), et le gabarit où les deux
  // sommes cessent de tomber sur le même double.
  const { geometry: geo90 } = expectedCoverGeometry({
    trimWidthIn: 6,
    trimHeightIn: 9,
    pageCount: 90,
    paper: "white",
  });

  /** Le bloc de dos EXACTEMENT tel que `mise-en-page.ts` le construit. */
  const dosDuDepot = (): CoverBlock =>
    bloc({
      layer: "spine.title",
      panel: "spine",
      content: "Le Second",
      // `poser()` choisit en production un corps qui TIENT dans la largeur du dos ; on le
      // fixe ici, sans quoi le contrôle du pavé écrit refuserait pour une autre raison que
      // celle qu'on éprouve — un dos de 1,97 mm ne porte pas du texte en corps 11.
      fontSizePt: 5,
      rect: {
        xMm: mm(geo90.bleedMm + geo90.pageWidthMm + geo90.spineSafetyMm),
        yMm: mm(geo90.bleedMm + geo90.safetyMm),
        widthMm: mm(geo90.spineMm - 2 * geo90.spineSafetyMm),
        heightMm: 80,
      },
    });

  it("le dos que la mise en page pose est CONFORME — sinon aucune couverture n'est composable", () => {
    expect(geo90.spineTextAllowed, "à 90 pages le dos porte du texte").toBe(true);
    // Sans la tolérance : deux violations « pliure », et trois tentatives brûlées pour rien.
    expect(checkSafetyMargins([dosDuDepot()], geo90)).toEqual([]);
  });

  it("la tolérance n'est pas une permission : un centième de millimètre dehors reste refusé", () => {
    const dehors = dosDuDepot();
    const trop = bloc({
      ...dehors,
      rect: { ...dehors.rect, xMm: dehors.rect.xMm - 0.01 },
    });
    const violations = checkSafetyMargins([trop], geo90);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.message).toContain("pliure");
  });
});
