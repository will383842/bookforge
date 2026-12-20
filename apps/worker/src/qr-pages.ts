/**
 * LES DEUX PAGES QR DU LIVRE (docs/09 §6 et §6 bis).
 *
 * Le « message aux lecteurs » (page 5) et la page Axion-IA (n+6) portent chacune UN code —
 * et seulement aux niveaux de marque « mention discrète » et « livre de marque ». Au niveau
 * « aucune », il n'y a ni invitation ni QR, et le scan mécanique du manuscrit y veille
 * (docs/10 §1) : un QR laissé là ferait rougir le contrôle, et il aurait raison.
 *
 * CE MODULE EXISTE POUR UNE RAISON, ET UNE SEULE : rendre la relecture INCONTOURNABLE.
 *
 * `packages/fabrication/src/qr` sait composer et relire ; il ne sait pas qu'il FAUT relire.
 * Ici, la composition et la relecture sont le MÊME appel : on ne peut pas obtenir un QR
 * sans qu'il ait été rastérisé à sa taille d'impression et repassé dans un décodeur. Il n'y
 * a donc aucun chemin par lequel un code non vérifié atteindrait le PDF — et docs/09 §6 est
 * catégorique : « un QR qu'on n'a pas relu est un QR dont on ignore s'il marche », « un QR
 * imprimé est irrévocable ».
 *
 * UN SEUL QR PAR PAGE. La page Axion-IA propose deux portes — l'appel et le courrier — mais
 * une seule en QR : « deux QR côte à côte se cannibalisent et sèment le doute — jamais »
 * (docs/09 §6 bis). Le contact est une ligne de texte, URL en clair sur le papier.
 */

import { BookForgeError, campaignUrl, type BrandLevel } from "@bookforge/shared";
import { TAILLE_MINIMALE_MM, composerQr, relireQr } from "@bookforge/fabrication";

/** Ce qu'une page reçoit : son invitation, et le SVG déjà vérifié. */
export interface QrDePage {
  /** `page-5` ou `axion-ia` — sert au nom de fichier et au journal. */
  cle: "page-5" | "axion-ia";
  svg: string;
  /** L'URL réellement encodée, telle que le décodeur l'a relue. */
  url: string;
  tailleMm: number;
  correction: "M" | "Q";
}

export interface QrDuLivre {
  /** Vide au niveau de marque « aucune » — et c'est le cas nominal. */
  pages: QrDePage[];
}

export interface ComposerQrOptions {
  brand: BrandLevel | undefined;
  /** `campaignCode` de l'édition. Absent = aucun QR possible, et il faut le DIRE. */
  campaignCode: string | undefined;
  /** Base du site (docs/09 §6). */
  siteBaseUrl: string;
  format: "p" | "e";
  /**
   * « clarte-1 » : la place de la marque. `fin` ne compose que le QR de la page finale
   * (pas d'invitation page 5). Absent = comportement d'avant.
   */
  place?: "aucune" | "fin" | "livre";
}

/**
 * Compose les QR de l'édition ET LES RELIT. Lève si l'un d'eux ne se relit pas.
 *
 * L'échec est FRANC et arrête la fabrication : c'est ce que docs/09 §6 demande. Poser un
 * avertissement et continuer produirait un PDF d'apparence normale portant un code mort, et
 * personne ne s'en apercevrait avant que les exemplaires soient chez les lecteurs.
 */
export async function composerLesQrDuLivre(options: ComposerQrOptions): Promise<QrDuLivre> {
  if (options.brand === undefined || options.brand === "aucune" || options.place === "aucune") {
    // Cas nominal : pas de marque, pas d'invitation, pas de QR (docs/10 §1).
    return { pages: [] };
  }

  if (options.campaignCode === undefined || options.campaignCode === "") {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Marque « ${options.brand} » demandée mais l'édition n'a pas de code de campagne : ` +
        `les pages « message aux lecteurs » et Axion-IA porteraient une invitation sans ` +
        `destination. Le code naît avec l'édition (docs/15 §2 bis) ; le rattrapage du ` +
        `battement le pose au tour suivant.`,
      { brand: options.brand },
    );
  }

  const pages: QrDePage[] = [];
  const candidats = [
    // Page 5 : la lettre d'information (docs/09 §6). Page n+6 : la réservation d'appel,
    // « c'est le funnel principal » (docs/09 §6 bis).
    ["page-5", "news"],
    ["axion-ia", "appel"],
  ] as const;
  // Place « fin » : seulement la page finale, jamais d'invitation au début du livre.
  for (const [cle, destination] of candidats.filter(
    ([cle]) => options.place !== "fin" || cle === "axion-ia",
  )) {
    const url = campaignUrl({
      baseUrl: options.siteBaseUrl,
      code: options.campaignCode,
      format: options.format,
      destination,
    });
    const qr = composerQr({ donnees: url, tailleMm: TAILLE_MINIMALE_MM });

    const lu = await relireQr(qr);
    if (!lu.ok) {
      throw new BookForgeError(
        "CONFIG_INVALID",
        `Fabrication arrêtée : le QR de la page « ${cle} » ne se relit pas. ${lu.raison ?? ""}`,
        { cle, url },
      );
    }

    pages.push({ cle, svg: qr.svg, url, tailleMm: qr.tailleMm, correction: qr.correction });
  }
  return { pages };
}

/**
 * L'invitation de la page 5, sous le mot de l'auteur (docs/09 §6).
 *
 * « Ton du gabarit : chaleureux, jamais commercial. Un encart d'inscription qui sonne comme
 * une publicité en page 5 fait refermer le livre. » D'où deux phrases, pas un encart.
 */
export function invitationPage5(url: string, en: boolean): string {
  return en
    ? `\n\nIf you'd like to keep going: the Axion-IA.com newsletter shares one concrete idea a ` +
        `month on deploying AI at work. Scan the code, or go to ${url}.`
    : `\n\nSi vous voulez continuer : la lettre d'information d'Axion-IA.com partage une idée ` +
        `concrète par mois sur le déploiement de l'IA au travail. Scannez le code, ou ` +
        `rendez-vous sur ${url}.`;
}

/**
 * La page Axion-IA (docs/09 §6 bis) — « le pont du livre vers les services ».
 *
 * 120 mots maximum hors invitation, des verbes et des faits, aucun superlatif : « la page
 * qui se proclame référence prouve exactement l'inverse ». Le niveau « livre de marque »
 * injecte le corpus R6 ; le niveau discret s'en tient au gabarit.
 */
export function pageAxionIa(options: {
  urlAppel: string;
  brand: BrandLevel;
  en: boolean;
  /** Une preuve chiffrée tirée du corpus R6, au niveau « livre de marque » seulement. */
  preuve?: string;
}): { title: string; content: string } {
  const { en } = options;
  // Aucune preuve inventée : sans preuve fournie (ou vide), le paragraphe n'existe pas.
  const preuve = options.preuve?.trim() ? options.preuve : undefined;

  const corps = en
    ? [
        `Axion-IA.com deploys AI inside companies, trains the teams who will use it, audits ` +
          `what is already in place, and coaches executives one to one.`,
        `For whom: leaders and teams of small and mid-sized companies.`,
        ...(preuve === undefined ? [] : [preuve]),
        `To talk it through, scan the code below and book a call. If you would rather ` +
          `write: axion-ia.com`,
      ]
    : [
        `Axion-IA.com déploie l'IA dans les entreprises, forme les équipes qui vont s'en servir, ` +
          `audite l'existant et accompagne les dirigeants en coaching individuel.`,
        `Pour qui : dirigeants et équipes de TPE et PME.`,
        ...(preuve === undefined ? [] : [preuve]),
        `Pour en parler, scannez le code ci-dessous et réservez un appel. Si vous préférez ` +
          `écrire : axion-ia.com`,
      ];

  return {
    title: en ? "About Axion-IA.com" : "À propos d'Axion-IA.com",
    content: corps.join("\n\n"),
  };
}

/**
 * Les QR en IMAGES pour l'EPUB, dérivées du SVG **déjà relu**.
 *
 * L'EPUB embarque du PNG (`EpubImage` n'accepte que PNG et JPEG) ; le PDF d'impression, lui,
 * veut du vectoriel — docs/09 §6 est explicite, « un QR pixellisé à 300 DPI perd ses angles
 * et cesse d'être scannable », et c'est le papier qui est visé. La rastérisation ci-dessous
 * est donc réservée à l'écran, et elle part du MÊME SVG que le décodeur vient de lire : on
 * n'encode jamais deux fois, sinon la version imprimée et la version vérifiée seraient deux
 * codes différents.
 *
 * Définition : quatre fois la taille d'impression. Un QR de 2 cm à 300 DPI fait 236 points ;
 * une liseuse à écran dense en réclame davantage, et le poids d'un carré noir et blanc est
 * négligeable devant le budget EPUB de docs/11 §1.
 */
export async function qrEnImages(
  qr: QrDuLivre,
  rasteriser: (svg: string, cotePx: number) => Promise<Buffer>,
): Promise<{ figKey: string; data: Buffer; mediaType: "image/png"; alt: string }[]> {
  const images: { figKey: string; data: Buffer; mediaType: "image/png"; alt: string }[] = [];
  for (const page of qr.pages) {
    const cotePx = Math.round((page.tailleMm / 25.4) * 300 * 4);
    images.push({
      figKey: `qr-${page.cle}`,
      data: await rasteriser(page.svg, cotePx),
      mediaType: "image/png",
      // L'alternative textuelle porte l'URL : un lecteur d'écran ne scanne pas un QR, et
      // docs/14 §3.6 fait de l'accessibilité une exigence contractuelle.
      alt: `Code QR menant à ${page.url}`,
    });
  }
  return images;
}
