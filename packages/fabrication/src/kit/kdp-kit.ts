/**
 * Le kit KDP empaqueté (docs/13 §3) : `exports/<bookId>/<edition>/kit-kdp/`.
 *
 * « Objectif : publier sur KDP en ~10 minutes sans réfléchir. » Ce fichier prend cette
 * phrase au mot : le kit contient les fichiers à téléverser, les textes à coller, et un
 * `README.md` qui dit dans quel ORDRE — parce qu'un dossier de sept fichiers sans mode
 * d'emploi ne fait pas gagner dix minutes, il en fait perdre.
 *
 * Deux règles gouvernent tout le fichier :
 *
 * 1. **Le kit ne calcule rien qu'il ne puisse prouver.** Les redevances viennent de
 *    `kdp-pricing.ts` (table datée, zone ARGENT) et les prix déjà décidés y sont RECOUPÉS :
 *    un `netRoyalty` stocké qui ne retombe pas sur le calcul refait avec le poids réel du
 *    fichier fait ÉCHOUER la production du kit. Un chiffre d'argent périmé imprimé dans un
 *    document « prêt à coller » est un mensonge qui se recopie dans KDP.
 * 2. **Ce qui manque est écrit, pas omis.** Un kit sans plan de lancement le DIT ; il ne
 *    livre pas un dossier silencieusement amputé. C'est la leçon de D-014 : Z6 et Z7
 *    consommaient du quota pour une sortie qui n'atteignait jamais l'utilisateur.
 */

import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { z } from "zod";
import {
  assertInsideRoot,
  authorPageSchema,
  campaignCodeSchema,
  KDP_MARKETPLACE_CURRENCY,
  kdpKitSchema,
  launchPlanSchema,
  retainedKeywordSchema,
  shareableQuotesSchema,
  type KdpKit,
} from "@bookforge/shared";
import {
  KDP_PRICING,
  ebookRoyalty,
  printingCost,
  prixMinimumBroche,
  type Marketplace,
} from "../kdp-pricing.js";
import { exportChecklistSchema, renderChecklistMarkdown } from "./checklist.js";
import { cheminDansDossier, estNomDeSortieSur, purgerFichiersGeres } from "./dossier.js";

/* ------------------------------------------------------------------ artefacts */

/**
 * Les pièces FABRIQUÉES que le kit rassemble. Elles sont COPIÉES depuis leur emplacement
 * de production : le kit ne régénère jamais un EPUB ni une couverture, sinon le fichier
 * livré et le fichier validé seraient deux fichiers différents — et c'est le second qui
 * porterait le rapport epubcheck.
 */
export const KIT_ARTIFACT_ROLES = [
  "epub",
  "print-pdf",
  "cover-ebook",
  "cover-full-wrap",
  "capture",
] as const;
export type KitArtifactRole = (typeof KIT_ARTIFACT_ROLES)[number];

/** Nom du fichier dans le kit, par rôle. Un nom stable : le README y renvoie nommément. */
const NOM_PAR_ROLE: Record<Exclude<KitArtifactRole, "capture">, string> = {
  epub: "livre.epub",
  "print-pdf": "interieur-print.pdf",
  "cover-ebook": "couverture-ebook.jpg",
  "cover-full-wrap": "couverture-full-wrap.pdf",
};

const kitArtifactSchema = z
  .object({
    role: z.enum(KIT_ARTIFACT_ROLES),
    sourcePath: z.string().min(1),
    /** Nom imposé dans le kit — obligatoire pour les captures, qui sont multiples. */
    fileName: z.string().min(1).optional(),
  })
  .strict();

/* -------------------------------------------------------------------- entrées */

/**
 * UN CHAMP DE FORMULAIRE KDP, pas un document.
 *
 * `metadonnees.md` porte en tête « copiez-collez, ne reformulez pas », et interpole ces
 * valeurs dans des sections Markdown. Un titre contenant `

## Auteur

Usurpateur` y
 * ajoutait donc une SECONDE section « Auteur », dans le seul document que l'utilisateur a
 * pour consigne de recopier sans lire. Un `U+0000` traversait aussi, et KDP refuse ces
 * octets — l'erreur ne se serait vue qu'à la soumission, sans rapport apparent avec le kit.
 *
 * La borne à 200 signes est celle d'Amazon : au-delà, la saisie est tronquée côté KDP, et un
 * titre coupé au milieu d'un mot sur la fiche produit ne se rattrape qu'en republiant.
 */
const champKdp = (max: number, quoi: string) =>
  z
    .string()
    .min(1)
    .max(max, `${quoi} : KDP tronque au-delà de ${max} signes`)
    .refine((valeur) => !/[\u0000-\u0008\u000A-\u001F\u007F]/.test(valeur), {
      message:
        `${quoi} : saut de ligne ou caractère de contrôle interdit — ce champ se colle ` +
        `tel quel dans un formulaire KDP, et un retour à la ligne y forge une section entière.`,
    });

const kitBookSchema = z
  .object({
    title: champKdp(200, "Titre"),
    subtitle: champKdp(200, "Sous-titre").optional(),
    /**
     * Le nom d'auteur, RIGOUREUSEMENT identique au livre, à Author Central et au site
     * (docs/13 §3 ter). Une seule source l'alimente — `AuthorPersona` — et il traverse ce
     * module sans jamais être reformaté : ni capitalisation, ni translittération.
     */
    author: z.string().min(1),
    publisher: z.string().min(1),
    language: z.string().min(2),
    /** Libellé de version de l'édition (« 1.0 », « 1.1 ») — docs/15 §2. */
    editionLabel: z.string().min(1),
    /** Date du run, jamais `new Date()` : le kit doit être reproductible (docs/16). */
    publishedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** Code de campagne du QR de la page 5 — « le code figure dans le kit KDP » (docs/09 §6). */
    campaignCode: campaignCodeSchema.optional(),
  })
  .strict();

export const kdpKitInputSchema = z
  .object({
    book: kitBookSchema,
    /** Le contrat de sortie partagé (`Edition.kdpKit`, packages/shared). */
    kit: kdpKitSchema,
    /**
     * Les 7 mots-clés AVEC leur statut (Z4, docs/07 §4 bis). Ils sont séparés de
     * `kit.keywords` parce que `kdpKitSchema` ne porte que des chaînes : le statut
     * attesté/proposé n'a nulle part où vivre dans le contrat partagé (voir le rapport de
     * lot — c'est un manque signalé, pas un oubli).
     */
    keywords: z.array(retainedKeywordSchema).max(7).default([]),
    /** Poids RÉEL de l'EPUB livré — l'entrée du calcul de livraison (annexe 99 K.3). */
    epubSizeBytes: z.number().int().finite().min(0),
    /** Z6. Absent = le kit écrit que le plan de lancement n'a pas été produit. */
    launchPlan: launchPlanSchema.optional(),
    /** Z7. */
    authorPage: authorPageSchema.optional(),
    /** Z5 — les 20 phrases, dont les 10 retenues. */
    quotes: shareableQuotesSchema.optional(),
    checklist: exportChecklistSchema,
    artifacts: z.array(kitArtifactSchema).default([]),
    /**
     * LA RACINE DANS LAQUELLE LES PIÈCES SOURCES DOIVENT VIVRE — `~/BookForge/`.
     *
     * La DESTINATION de chaque copie était doublement gardée ; l'ORIGINE ne l'était pas du
     * tout. Or les `sourcePath` viennent de la colonne libre `Export.filePath` : un chemin
     * pointant ailleurs — une clé sous `secrets/`, un fichier personnel, un dump SQL —
     * était copié dans `kit-kdp/` sous le nom `livre.epub`. C'est-à-dire dans le SEUL
     * dossier que le README invite explicitement à téléverser chez Amazon, et rien ne le
     * signalait : pour le README, c'était l'EPUB.
     *
     * Le champ est REQUIS et non optionnel : un défaut « pas de racine, donc pas de
     * contrôle » aurait reconduit le trou en le rendant invisible. L'appelant sait où sont
     * ses données (`getPaths().root`) ; une bibliothèque, non.
     */
    sourceRoot: z.string().min(1),
    /**
     * Le compte de pages du PDF d'intérieur RÉELLEMENT paginé (docs/13 §2), quand il y en a
     * un. C'est lui qui décide du coût d'impression, donc du prix plancher du broché.
     *
     * Jamais une estimation par le nombre de mots : elle se trompe de palier, et un plancher
     * faux est pire qu'un plancher absent — on fixe un prix en croyant marger.
     */
    printPageCount: z.number().int().finite().min(1).optional(),
  })
  .strict()
  .superRefine((entree, ctx) => {
    // Les deux listes de mots-clés doivent désigner LES MÊMES phrases. Sans ce recoupement,
    // `metadonnees.md` afficherait sept mots-clés avec leur statut pendant que
    // `Edition.kdpKit.keywords` en stockerait sept autres — l'écran et le fichier collé
    // dans KDP diraient deux choses différentes, et rien ne le signalerait. C'est
    // exactement le défaut du lot 8 : deux formes de la même donnée, vertes chacune de son
    // côté (reviews/lot-8.md).
    if (entree.keywords.length > 0 && entree.kit.keywords.length > 0) {
      const avecStatut = [...entree.keywords.map((mot) => mot.phrase)].sort();
      const duContrat = [...entree.kit.keywords].sort();
      if (avecStatut.join("\u0000") !== duContrat.join("\u0000")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["keywords"],
          message:
            `Les mots-clés du contrat (${duContrat.join(", ")}) et ceux portant leur statut ` +
            `(${avecStatut.join(", ")}) divergent : le kit dirait deux choses différentes.`,
        });
      }
    }
    // Une capture sans nom de fichier écraserait la précédente en silence — plusieurs
    // captures partagent forcément un rôle.
    for (const artefact of entree.artifacts) {
      if (artefact.role === "capture" && artefact.fileName === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["artifacts"],
          message: "Une capture doit porter son propre `fileName` : sinon elles s'écrasent.",
        });
      }
      // Le `fileName` est refusé À LA FRONTIÈRE, avant la première écriture. `join` résout
      // les `..` : un nom comme « ../../evade.epub » écrivait HORS du kit, et le manifeste
      // annonçait ce chemin échappé comme faisant partie du kit — un fichier posé ailleurs
      // sur le disque, présenté comme livrable. Refuser ici plutôt qu'au moment de la copie
      // garantit qu'aucun octet n'a été écrit quand l'entrée est mauvaise.
      if (artefact.fileName !== undefined && !estNomDeSortieSur(artefact.fileName)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["artifacts"],
          message:
            `\`fileName\` invalide : « ${artefact.fileName} » écrirait HORS du kit. Un nom de ` +
            `fichier du kit est un nom simple — ni séparateur, ni « .. », ni chemin absolu.`,
        });
      }
    }
  });
export type KdpKitInput = z.input<typeof kdpKitInputSchema>;
type KdpKitInputParsed = z.output<typeof kdpKitInputSchema>;

/* ----------------------------------------------------------------- redevances */

export interface VerifiedPrice {
  marketplace: Marketplace;
  currency: string;
  listPrice: number;
  plan: 70 | 35;
  deliveryCost: number;
  netRoyalty: number;
}

/**
 * Recoupe chaque prix STOCKÉ avec le calcul refait sur le poids réel du fichier, et LÈVE à
 * la moindre divergence.
 *
 * Pourquoi lever plutôt que corriger : un prix stocké l'a été à un moment où le livre
 * pesait autre chose (une image ajoutée, une recompression). Corriger en silence ferait
 * diverger le kit de ce que l'écran et la base affichent ; imprimer la valeur périmée ferait
 * saisir dans KDP une redevance qui n'existe pas. La seule issue honnête est de refuser et
 * de dire lequel des deux chiffres a bougé. Zone ARGENT (CLAUDE.md).
 */
export function verifyPrices(kit: KdpKit, epubSizeBytes: number): VerifiedPrice[] {
  return kit.prices.map((prix) => {
    const plan: 70 | 35 = prix.royaltyRate === 0.7 ? 70 : 35;
    const recalcule = ebookRoyalty({
      listPrice: prix.listPrice,
      marketplace: prix.marketplace,
      fileSizeBytes: epubSizeBytes,
      plan,
    });
    // Le centime est l'unité d'Amazon : au-delà d'un demi-centime d'écart, ce ne sont plus
    // deux arrondis du même calcul, c'est un chiffre périmé.
    if (Math.abs(recalcule.royalty - prix.netRoyalty) > 0.005) {
      throw new Error(
        `Redevance nette périmée pour ${prix.marketplace} : le kit stocke ` +
          `${prix.netRoyalty.toFixed(2)} ${prix.currency}, le recalcul sur le poids réel ` +
          `(${(epubSizeBytes / 1024 / 1024).toFixed(2)} Mo) donne ${recalcule.royalty.toFixed(2)}. ` +
          `Recalculez la grille avant de produire le kit — un prix collé dans KDP ne se rattrape pas.`,
      );
    }
    if (Math.abs(recalcule.deliveryCost - prix.deliveryCost) > 0.005) {
      throw new Error(
        `Coût de livraison périmé pour ${prix.marketplace} : ${prix.deliveryCost.toFixed(2)} stocké, ` +
          `${recalcule.deliveryCost.toFixed(2)} pour un fichier de ` +
          `${(epubSizeBytes / 1024 / 1024).toFixed(2)} Mo (0,15 $/Mo, annexe 99 K.3).`,
      );
    }
    return {
      marketplace: prix.marketplace,
      /**
       * La devise RECALCULÉE, pas la devise stockée.
       *
       * Cette ligne recopiait `prix.currency` à côté d'un montant refait avec la table du
       * MARCHÉ : un `{ marketplace: "fr", currency: "USD" }` faisait imprimer, dans le
       * document prêt à coller, « 9,99 USD » à saisir dans le champ euros d'amazon.fr, et
       * une marge annoncée dans une monnaie qui ne serait jamais versée. Le schéma refuse
       * désormais cette incohérence à la frontière ; ici, on ne peut simplement plus la
       * produire — le montant et son unité viennent du même calcul.
       */
      currency: recalcule.currency,
      listPrice: prix.listPrice,
      plan,
      deliveryCost: recalcule.deliveryCost,
      netRoyalty: recalcule.royalty,
    };
  });
}

/* -------------------------------------------------------------------- rendus */

/**
 * LE PRIX PLANCHER DU BROCHÉ — le seul chiffre d'argent que l'utilisateur ne peut pas
 * deviner (docs/13 §3).
 *
 * `printingCost` et `printRoyalty` savaient le calculer depuis le lot 6 et n'étaient
 * appelés par AUCUN module de production : le kit envoyait fixer un prix de broché sans dire
 * lequel est viable. Sous le plancher (impression ÷ taux papier, 50 % ou 60 % selon le prix), KDP refuse le prix — ou l'accepte
 * à marge nulle, ce qui est pire parce que ça ne se voit qu'au premier relevé.
 *
 * Les DEUX nombres sont écrits, pas seulement le plancher : un utilisateur qui voit d'où
 * vient la borne peut décider au-dessus en connaissance de cause, alors qu'un seuil sans
 * origine ne se discute pas et ne se vérifie pas.
 *
 * Rien n'est écrit sans `printPageCount` : une édition ebook seul n'a pas de broché à
 * tarifer, et un plancher au mauvais endroit est une information fausse.
 */
function prixPlancherBroche(entree: KdpKitInputParsed): string {
  if (entree.printPageCount === undefined) return "";
  const marche = entree.kit.prices[0]?.marketplace;
  if (marche === undefined) return "";
  let impression: number;
  try {
    impression = printingCost(entree.printPageCount, marche as Marketplace);
  } catch {
    // Marché sans barème vérifié (co.uk) : on se TAIT plutôt que d'inventer un plancher sur
    // une devise que la table ne couvre pas (D-036 §1).
    return "";
  }
  const devise = KDP_MARKETPLACE_CURRENCY[marche];
  // Même règle que `printRoyalty` : minimum par morceaux (50 % sous le seuil, 60 % dès lui).
  const plancher = prixMinimumBroche(impression, devise);
  const seuil = KDP_PRICING.printRates[devise as keyof typeof KDP_PRICING.printRates].seuil;
  // Le conseil n'a de sens que si un prix sous le seuil est permis.
  const conseilSeuil =
    plancher < seuil
      ? ` Passer de ${(seuil - 0.01).toFixed(2)} à ${seuil.toFixed(2)} ${devise} augmente nettement votre part.`
      : "";
  return (
    `- **Prix plancher** : l'impression de ${entree.printPageCount} pages coûte ` +
    `${impression.toFixed(2)} ${devise} ; KDP verse 50 % du prix hors taxe sous ${seuil.toFixed(2)} ${devise}, 60 % dès ` +
    `${seuil.toFixed(2)} ${devise}, moins l'impression. Sous **${plancher.toFixed(2)} ${devise}** ` +
    `(prix hors taxe à saisir dans KDP), le prix est refusé ou ne vous laisse rien ` +
    `(annexe 99 K.3).${conseilSeuil}\n`
  );
}

const ou = (valeur: string | undefined, defaut = "—"): string =>
  valeur === undefined || valeur.trim() === "" ? defaut : valeur;

/**
 * La clôture d'un bloc de code, assez longue pour que le CONTENU ne puisse pas la fermer.
 *
 * La description Amazon est enfermée dans un bloc que le README dit de sélectionner en
 * entier. Une description contenant elle-même trois accents graves — ce qu'un texte
 * marketing rédigé par un modèle produit sans prévenir — refermait le bloc au milieu :
 * l'utilisateur copiait « le bloc » et n'obtenait qu'une PARTIE de sa description, sans
 * qu'aucun des deux documents ne le signale. Le Markdown prévoit exactement ce cas : une
 * clôture plus longue que toute suite d'accents graves du contenu.
 */
function cloture(contenu: string): string {
  const plusLongue = Math.max(0, ...[...contenu.matchAll(/`+/g)].map((suite) => suite[0].length));
  return "`".repeat(Math.max(3, plusLongue + 1));
}

/** `metadonnees.md` — tout ce qui se colle dans les champs de la fiche KDP (docs/13 §3). */
export function renderMetadonneesMarkdown(entree: KdpKitInputParsed): string {
  const { book, kit } = entree;
  const prix = verifyPrices(kit, entree.epubSizeBytes);

  const motsCles =
    entree.keywords.length > 0
      ? entree.keywords
          .map((mot, index) => {
            if (mot.status === "attested") {
              const observe =
                mot.source.observedAt === undefined ? "" : `, observé le ${mot.source.observedAt}`;
              return `${index + 1}. ${mot.phrase} — **attesté** (préfixe « ${mot.source.prefix} » sur ${mot.source.marketplace}${observe})`;
            }
            return `${index + 1}. ${mot.phrase} — **proposé** (${mot.rationale})`;
          })
          .join("\n")
      : kit.keywords.map((phrase, index) => `${index + 1}. ${phrase} — statut inconnu`).join("\n");

  const lignesPrix =
    prix.length > 0
      ? prix
          .map(
            (ligne) =>
              `| ${ligne.marketplace} | ${ligne.listPrice.toFixed(2)} ${ligne.currency} | ${ligne.plan} % | ` +
              `${ligne.deliveryCost.toFixed(2)} | **${ligne.netRoyalty.toFixed(2)} ${ligne.currency}** |`,
          )
          .join("\n")
      : "| — | aucun prix décidé | — | — | — |";

  return (
    `# Métadonnées KDP — ${book.title}\n\n` +
    `Édition ${book.editionLabel}, ${book.publishedDate}. Chaque section correspond à UN champ ` +
    `du formulaire KDP : copiez-collez, ne reformulez pas.\n\n` +
    `## Titre\n\n${book.title}\n\n` +
    `## Sous-titre\n\n${ou(book.subtitle)}\n\n` +
    `## Auteur\n\n${book.author}\n\n` +
    `> À recopier **caractère pour caractère** ici, dans Author Central et sur le site. Une ` +
    `variante d'accentuation suffit à casser le rapprochement que font les moteurs et les ` +
    `modèles entre les trois (docs/13 §3 ter).\n\n` +
    `## Série Amazon\n\n${ou(kit.seriesName, "Aucune série déclarée.")}\n\n` +
    `## Langue\n\n${book.language}\n\n` +
    `## ISBN\n\n${ou(kit.isbn, "Aucun — l'ebook n'en exige pas (ASIN) ; le broché reçoit un ISBN KDP gratuit (annexe 99 K.4).")}\n\n` +
    `## Description (HTML autorisé par KDP)\n\n${cloture(kit.descriptionHtml)}html\n${kit.descriptionHtml}\n${cloture(kit.descriptionHtml)}\n\n` +
    `## 7 mots-clés (docs/07 §4 bis — le statut fait foi)\n\n${motsCles}\n\n` +
    `Un mot-clé **attesté** a été observé dans l'autocomplétion Amazon, avec son préfixe et sa ` +
    `place de marché : l'observation est rejouable. Un mot-clé **proposé** est un jugement de ` +
    `modèle, et rien d'autre. Amazon ne publie aucun volume de recherche — personne ne peut ` +
    `donc affirmer qu'un mot-clé est « le plus recherché ».\n\n` +
    `## 3 catégories\n\n${kit.categories.map((chemin) => `- ${chemin}`).join("\n") || "—"}\n\n` +
    `## Prix par marché et redevance NETTE (poids réel : ${(entree.epubSizeBytes / 1024 / 1024).toFixed(2)} Mo)\n\n` +
    `| Marché | Prix | Plan | Livraison | Redevance nette / vente |\n|---|---|---|---|---|\n` +
    `${lignesPrix}\n\n` +
    `Les frais de livraison sont déduits de la redevance à 70 % (0,15 $/Mo, annexe 99 K.3) : ` +
    `c'est le poids du fichier qui décide, pas le prix. La table de calcul est versionnée et ` +
    `datée dans \`kdp-pricing.ts\`.\n\n` +
    `## KDP Select\n\n${kit.kdpSelect ? "Exclusivité KDP Select demandée pour cette édition." : "Large diffusion (pas de KDP Select)."}\n\n` +
    `## GPSR — personne responsable UE (broché vendu en UE)\n\n${ou(kit.gpsrResponsible, "NON RENSEIGNÉ — obligatoire pour l'imprimé vendu en UE (annexe 99 K.5).")}\n\n` +
    `## Code de campagne du QR (page 5)\n\n${ou(book.campaignCode, "Aucun code posé sur cette édition.")}\n\n` +
    `Ce code est **imprimé** dans les exemplaires de cette édition et n'est jamais réutilisé ` +
    `ni retiré : un exemplaire papier circule pour toujours avec lui (docs/15 §2 bis).\n`
  );
}

/** `declaration-ia.md` — annexe 99 K.1, « le point le plus critique du projet ». */
export function renderDeclarationIaMarkdown(kit: KdpKit): string {
  const libelle: Record<string, string> = {
    "ai-generated": "**IA — à déclarer**",
    "ai-assisted": "assisté par IA (pas de déclaration exigée)",
    human: "humain",
    none: "sans objet",
  };
  return (
    `# Déclaration de contenu IA (annexe 99 K.1 — OBLIGATOIRE)\n\n` +
    `À la soumission, KDP pose **trois questions distinctes**. Voici les réponses de cette ` +
    `édition, à recopier telles quelles :\n\n` +
    `| Question KDP | Réponse |\n|---|---|\n` +
    `| Texte généré par IA ? | ${libelle[kit.aiDisclosure.text] ?? kit.aiDisclosure.text} |\n` +
    `| Images générées par IA ? | ${libelle[kit.aiDisclosure.images] ?? kit.aiDisclosure.images} |\n` +
    `| Traduction générée par IA ? | ${libelle[kit.aiDisclosure.translation] ?? kit.aiDisclosure.translation} |\n\n` +
    `## Formulation retenue\n\n${kit.aiDisclosure.statement}\n\n` +
    `## Pourquoi il n'y a aucune raison de tricher\n\n` +
    `La déclaration **n'est pas affichée** sur la fiche produit et n'a aucun impact commercial ` +
    `connu. En face : un livre non déclaré peut être supprimé, un compte récidiviste restreint, ` +
    `et un multi-comptes suspendu définitivement. Le calcul est vite fait.\n\n` +
    `À savoir : les livres avec images IA subissent un examen renforcé de 3 à 7 jours, ciblant ` +
    `les artefacts visuels (anatomies déformées, texte illisible dans les images). Le juge ` +
    `visuel J11 contrôle exactement ces critères avant soumission.\n`
  );
}

/** `plan-de-lancement.md` — Z6 (docs/13 §3, annexe 99 E.4). */
export function renderPlanDeLancementMarkdown(entree: KdpKitInputParsed): string {
  const plan = entree.launchPlan;
  if (plan === undefined) {
    return (
      `# Plan de lancement (Z6)\n\n` +
      `**NON PRODUIT pour cette édition.** L'étape Z6 n'a pas rendu de plan : ni calendrier ` +
      `des 7 jours, ni prix de lancement, ni e-mail de demande d'avis, ni posts, ni amorce ` +
      `Amazon Ads.\n\n` +
      `Ce fichier existe quand même, et il le dit : un kit silencieusement amputé laisserait ` +
      `croire que le lancement est couvert (D-014).\n`
    );
  }
  const jours = plan.days
    .slice()
    .sort((a, b) => a.day - b.day)
    .map(
      (jour) =>
        `### Jour ${jour.day} — ${jour.goal}\n\n${jour.actions.map((action) => `- ${action}`).join("\n")}`,
    )
    .join("\n\n");
  const prix = plan.prices
    .map(
      (ligne) =>
        `| ${ligne.marketplace} | ${ligne.launchPrice.toFixed(2)} ${ligne.currency} | ` +
        `${ligne.regularPrice.toFixed(2)} ${ligne.currency} | jour ${ligne.switchOnDay} |`,
    )
    .join("\n");
  const posts = plan.socialPosts
    .slice()
    .sort((a, b) => a.day - b.day)
    .map(
      (post) =>
        `**${post.network}, jour ${post.day}** (${post.charCount} signes) :\n\n> ${post.body.replace(/\n/g, "\n> ")}`,
    )
    .join("\n\n");
  const ads =
    plan.adsSeed.length === 0
      ? "Aucune amorce de campagne."
      : plan.adsSeed
          .map((graine) => `- \`${graine.matchType}\` — ${graine.phrase} (**${graine.status}**)`)
          .join("\n");

  return (
    `# Plan de lancement (Z6)\n\n## Les 7 premiers jours\n\n${jours}\n\n` +
    `## Prix de lancement et bascule\n\n` +
    `| Marché | Prix de lancement | Prix courant | Bascule |\n|---|---|---|---|\n${prix}\n\n` +
    `## E-mail de demande d'avis (prêt à coller)\n\n` +
    `**Objet :** ${plan.reviewRequestEmail.subject}\n\n${plan.reviewRequestEmail.body}\n\n` +
    `## Posts réseaux (prêts à coller)\n\n${posts}\n\n` +
    `## Amorce Amazon Ads (mots-clés Z4)\n\n${ads}\n\n` +
    `Le **statut** voyage avec le mot-clé jusque dans la campagne : dépenser sur un mot-clé ` +
    `« proposé », c'est parier sans observation derrière.\n\n` +
    `## Ce que ce plan ne garantit pas\n\n${plan.caveats.map((limite) => `- ${limite}`).join("\n")}\n`
  );
}

/** `bio-author-central.md` — Z7, prête à coller dans Amazon Author Central (docs/13 §3). */
export function renderBioAuthorCentralMarkdown(entree: KdpKitInputParsed): string {
  const page = entree.authorPage;
  if (page === undefined) {
    return (
      `# Bio Amazon Author Central (Z7)\n\n` +
      `**NON PRODUITE pour cette édition.** L'étape Z7 n'a rien rendu : la page Author Central ` +
      `reste à écrire à la main.\n`
    );
  }
  // Le nom est COMPARÉ à celui du livre, jamais recopié à sa place : c'est la contrainte
  // d'identité de docs/13 §3 ter, et elle n'a de valeur que si quelque chose la vérifie.
  const alerteNom =
    page.authorName === entree.book.author
      ? ""
      : `\n> ⚠ **Le nom d'auteur de Z7 (« ${page.authorName} ») diffère de celui du livre ` +
        `(« ${entree.book.author} »).** Author Central, la page de titre et le site doivent ` +
        `porter la MÊME chaîne, caractère pour caractère (docs/13 §3 ter). Corrigez avant de coller.\n`;
  const omis =
    page.omitted.length === 0
      ? ""
      : `\n## Ce que la bio n'affirme PAS, faute de source\n\n${page.omitted.map((trou) => `- ${trou}`).join("\n")}\n\n` +
        `Ces points sont absents volontairement : une bio n'invente jamais un diplôme, un titre ` +
        `ou une expérience vérifiable (N.14).\n`;

  return (
    `# Bio Amazon Author Central (Z7)\n\n## Nom d'auteur\n\n${page.authorName}\n${alerteNom}\n` +
    `## Bio longue — Author Central (${page.bioLongCharCount} signes, la plateforme coupe à 2 000)\n\n` +
    `${page.bioLong}\n\n` +
    `## Bio courte — page n+5 du livre et paquet web (${page.bioShortCharCount} signes)\n\n` +
    `${page.bioShort}\n${omis}`
  );
}

/** `citations.md` — les 20 phrases Z5, les 10 retenues signalées (docs/13 §3). */
export function renderCitationsMarkdown(entree: KdpKitInputParsed): string {
  const quotes = entree.quotes;
  if (quotes === undefined) {
    return (
      `# Citations partageables (Z5)\n\n` +
      `**NON PRODUITES pour cette édition.** L'étape Z5 n'a rien rendu.\n`
    );
  }
  const lignes = quotes.quotes
    .map((citation, index) => {
      const marque = citation.selected ? "**[retenue]** " : "";
      const placement =
        citation.placement === undefined ? "" : `\n      réinjectée : ${citation.placement}`;
      return (
        `${index + 1}. ${marque}« ${citation.standalone} »\n` +
        `      source : ${citation.sourceLocation} — surlignabilité ${citation.highlightability}/10${placement}`
      );
    })
    .join("\n");
  const retenues = quotes.quotes.filter((citation) => citation.selected).length;
  return (
    `# Citations partageables (Z5)\n\n` +
    `${quotes.quotes.length} phrases extraites du manuscrit, dont **${retenues} retenues** et ` +
    `réinjectées dans le livre. Les citations sont EXTRAITES, jamais inventées : une belle ` +
    `phrase absente du livre serait un mensonge sur le livre.\n\n${lignes}\n`
  );
}

/** `contenu-a-plus/blocs.md` — description A+ aux gabarits Amazon (docs/13 §3). */
export function renderContenuAPlusMarkdown(entree: KdpKitInputParsed): string {
  const retenues = entree.quotes?.quotes.filter((citation) => citation.selected).slice(0, 3) ?? [];
  const blocs =
    retenues.length === 0
      ? `_Aucune citation Z5 disponible : les blocs de texte restent à écrire._`
      : retenues
          .map(
            (citation, index) =>
              `### Bloc ${index + 1} — image + texte\n\n> « ${citation.standalone} »\n\n` +
              `Image : bandeau dérivé de \`couverture-ebook.jpg\`.`,
          )
          .join("\n\n");
  return (
    `# Contenu A+ (annexe 99 E.4, docs/13 §3)\n\n` +
    `Modules « image + texte » à composer dans l'éditeur A+ d'Amazon. Les visuels sont DÉRIVÉS ` +
    `de la couverture et des visuels déjà approuvés du livre — jamais des images nouvelles, ` +
    `qui repartiraient pour un tour de validation.\n\n${blocs}\n\n` +
    `## Gabarits Amazon\n\n` +
    `- Bandeau pleine largeur : 970 × 300 px\n` +
    `- Image + texte (colonne) : 300 × 300 px\n` +
    `- Comparatif : 150 × 300 px par colonne\n\n` +
    `Amazon refuse dans les modules A+ : prix, promesses de résultat, coordonnées, et toute ` +
    `mention d'un autre revendeur.\n`
  );
}

/**
 * `README.md` — l'ordre des gestes dans KDP, et le rappel des étapes de MISE À JOUR
 * (docs/15 §2). Ce fichier est la différence entre « un dossier » et « publier en dix
 * minutes » : sans lui, il faut deviner quel fichier va dans quel onglet.
 */
export function renderKitReadme(entree: KdpKitInputParsed, manquants: KitMissing[]): string {
  const { book, checklist } = entree;
  const print = entree.artifacts.some((artefact) => artefact.role === "print-pdf");

  const sectionManquants =
    manquants.length === 0
      ? ""
      : `\n## ⚠ Ce que ce kit ne contient PAS\n\n` +
        manquants.map((manque) => `- **${manque.what}** — ${manque.why}`).join("\n") +
        `\n\nCes absences sont écrites plutôt qu'omises : un dossier silencieusement amputé ` +
        `laisse croire qu'il est complet.\n`;

  const bilanChecklist = checklist.publishable
    ? `Tous les contrôles bloquants ont tourné et sont verts.`
    : `**L'outil n'a PAS validé la publication** — ouvrez \`checklist-publication.md\` avant de ` +
      `téléverser quoi que ce soit.`;

  return (
    `# Kit KDP — ${book.title}\n\n` +
    `Édition **${book.editionLabel}**, ${book.publishedDate}. Auteur : ${book.author}.\n\n` +
    `${bilanChecklist}\n` +
    `${sectionManquants}\n` +
    `## Dans quel ordre publier\n\n` +
    `### 1. Créer le titre\n\n` +
    `KDP → « Créer » → **Kindle eBook**. Si vous publiez une MISE À JOUR d'un livre existant, ` +
    `ne créez rien : allez directement à la section « Mettre à jour une édition » plus bas.\n\n` +
    `### 2. Onglet « Détails du livre »\n\n` +
    `Tout vient de \`metadonnees.md\`, dans l'ordre du formulaire : titre, sous-titre, auteur, ` +
    `série, langue, description (collez le HTML tel quel), 7 mots-clés, 3 catégories.\n\n` +
    `Sur la même page, KDP pose les **trois questions sur le contenu IA** : les réponses sont ` +
    `dans \`declaration-ia.md\`. C'est le point le plus critique du dossier — un livre non ` +
    `déclaré peut être supprimé (annexe 99 K.1).\n\n` +
    `### 3. Onglet « Contenu du livre »\n\n` +
    `- Manuscrit : téléverser **\`livre.epub\`**\n` +
    `- Couverture : téléverser **\`couverture-ebook.jpg\`**\n` +
    `- Lancer l'aperçu, puis ouvrir \`livre.epub\` dans **Kindle Previewer** et parcourir les ` +
    `5 points de la checklist. Le Previewer ne tourne pas sur cette machine : c'est la seule ` +
    `vérification de rendu qui vous revient (docs/13 §1.5).\n\n` +
    `### 4. Onglet « Droits et prix »\n\n` +
    `Prix par marché, plan de redevance et redevance nette : tableau de \`metadonnees.md\`. ` +
    `Le choix **KDP Select** (exclusivité 90 jours contre visibilité Kindle Unlimited) est ` +
    `argumenté dans \`plan-de-lancement.md\`.\n\n` +
    (print
      ? `### 5. Le broché\n\n` +
        `« Créer une version brochée » depuis le titre ebook, pour que les deux soient LIÉS sur ` +
        `la même fiche produit.\n\n` +
        `- Intérieur : **\`interieur-print.pdf\`**\n` +
        `- Couverture : **\`couverture-full-wrap.pdf\`** (panneau arrière + dos + face avant, ` +
        `aplati, sans traits de coupe)\n` +
        `- ISBN : accepter l'ISBN KDP gratuit, ou saisir le vôtre (annexe 99 K.4)\n` +
        `- **GPSR** : renseigner la personne responsable UE dans les réglages du COMPTE — une ` +
        `seule fois, pas par livre (annexe 99 K.5)\n` +
        prixPlancherBroche(entree) +
        `\n`
      : `### 5. Le broché\n\nAucun PDF d'intérieur dans ce kit : cette édition est ebook seul.\n\n`) +
    `### 6. Publier\n\n` +
    `Limite KDP : **3 nouveaux titres par jour et par compte** (annexe 99 K.2). Ne jamais ` +
    `contourner par multi-comptes — la suspension y est définitive.\n\n` +
    `### 7. Après la mise en ligne\n\n` +
    `- \`plan-de-lancement.md\` : les 7 premiers jours, prix de lancement et bascule, e-mail de ` +
    `demande d'avis, posts prêts à coller, amorce Amazon Ads\n` +
    `- \`bio-author-central.md\` : à coller dans Amazon Author Central\n` +
    `- \`contenu-a-plus/\` : modules A+ de la fiche produit\n` +
    `- \`citations.md\` : les phrases partageables du livre\n\n` +
    `**Revenez ensuite saisir l'ASIN et l'URL de la fiche** dans l'écran « Publication » de ` +
    `l'édition. Tant qu'ils manquent, le paquet web (\`../paquet-web/\`) reste **incomplet** et ` +
    `le bouton d'achat de la page produit n'a aucune destination (docs/15 §2 bis).\n\n` +
    `## Mettre à jour une édition (docs/15 §2)\n\n` +
    `Une mise à jour ne crée **jamais** un nouveau titre : elle remplace le fichier du titre ` +
    `existant.\n\n` +
    `1. Bibliothèque KDP → le titre → « Modifier le contenu du livre ».\n` +
    `2. Téléverser le nouveau **\`livre.epub\`** (et \`interieur-print.pdf\` pour le broché) à la ` +
    `place de l'ancien ; téléverser aussi la couverture si elle a changé.\n` +
    `3. Mettre à jour la description dans « Détails du livre » si le contenu a changé, avec le ` +
    `texte « ce qui change » du changelog de l'édition.\n` +
    `4. Publier la modification. **L'ASIN ne change pas**, les avis et le classement sont ` +
    `conservés.\n\n` +
    `Deux points qui font gagner du temps :\n\n` +
    `- **Les mises à jour ne comptent PAS dans la limite des 3 nouveaux titres par jour** ` +
    `(annexe 99 K.2) : vous pouvez en publier autant que nécessaire le même jour.\n` +
    `- Le **numéro de version** de l'édition est imprimé en page de copyright du livre : c'est ` +
    `lui qui dit au lecteur quelle version il tient.\n\n` +
    `Le \`campaignCode\` de la page 5, lui, appartient à CETTE édition et ne sera jamais ` +
    `réutilisé : les exemplaires imprimés circulent pour toujours avec leur QR (docs/15 §2 bis).\n`
  );
}

/* -------------------------------------------------------------------- écriture */

/** Une pièce attendue mais absente — écrite dans le README plutôt que passée sous silence. */
export interface KitMissing {
  what: string;
  why: string;
}

export interface KdpKitManifest {
  dir: string;
  /** Chemins absolus des fichiers réellement écrits ou copiés. */
  files: string[];
  missing: KitMissing[];
}

/**
 * Les entrées que le kit GÈRE, et qu'une régénération retire avant de réécrire les siennes.
 *
 * Sans cette liste, une nouvelle édition sans EPUB laissait le `livre.epub` de l'édition
 * PRÉCÉDENTE dans un dossier dont le README annonce « aucun EPUB fabriqué » : deux affirmations
 * contradictoires, et c'est le fichier qu'on téléverse chez Amazon qui gagne.
 *
 * ⚠ Limite assumée : une pièce copiée sous un `fileName` choisi par l'appelant (hors captures,
 * dont le sous-dossier est purgé en entier) ne peut pas être devinée d'une génération à
 * l'autre. Le kit ne retire que ce qu'il sait nommer.
 */
const ENTREES_GEREES: readonly string[] = [
  ...Object.values(NOM_PAR_ROLE),
  "captures",
  "contenu-a-plus",
  "metadonnees.md",
  "declaration-ia.md",
  "checklist-publication.md",
  "plan-de-lancement.md",
  "bio-author-central.md",
  "citations.md",
  "README.md",
];

/** Libellé lisible d'un rôle, pour la liste des absents. */
const LIBELLE_ROLE: Record<KitArtifactRole, string> = {
  epub: "l'EPUB final (`livre.epub`)",
  "print-pdf": "le PDF intérieur du broché (`interieur-print.pdf`)",
  "cover-ebook": "la couverture ebook (`couverture-ebook.jpg`)",
  "cover-full-wrap": "la couverture full-wrap du broché (`couverture-full-wrap.pdf`)",
  capture: "les captures du rendu",
};

/**
 * Écrit le kit complet dans `targetDir` (typiquement `paths.kdpKit(bookId, edition)`).
 *
 * Le répertoire est reçu en paramètre et JAMAIS composé ici : `packages/shared/paths.ts` est
 * le seul module autorisé à composer un chemin de données utilisateur (docs/02 §4). Cette
 * fonction ne sait donc pas où vit la racine, et les tests l'exécutent dans un dossier
 * temporaire sans détourner quoi que ce soit.
 */
export function writeKdpKit(targetDir: string, input: KdpKitInput): KdpKitManifest {
  const entree = kdpKitInputSchema.parse(input);
  // Le recoupement des redevances passe AVANT la première écriture : un kit à moitié
  // copié, avorté sur une erreur d'argent, laisserait un dossier qui a l'air d'un kit et
  // n'en est pas. On refuse avant de toucher au disque (zone ARGENT).
  verifyPrices(entree.kit, entree.epubSizeBytes);
  mkdirSync(targetDir, { recursive: true });
  // La purge vient APRÈS le recoupement des prix (qui peut refuser) et AVANT la première
  // écriture : un kit régénéré ne doit rien conserver de l'édition précédente, et un kit
  // refusé pour cause de prix périmé ne doit pas avoir détruit le kit valide qui était là.
  purgerFichiersGeres(targetDir, ENTREES_GEREES);

  const files: string[] = [];
  const missing: KitMissing[] = [];
  const ecrire = (nom: string | readonly string[], contenu: string): void => {
    const chemin = cheminDansDossier(targetDir, ...(typeof nom === "string" ? [nom] : nom));
    mkdirSync(dirname(chemin), { recursive: true });
    writeFileSync(chemin, contenu, "utf8");
    files.push(chemin);
  };

  // ---------------------------------------------------- les pièces fabriquées
  for (const artefact of entree.artifacts) {
    const nom =
      artefact.fileName ??
      (artefact.role === "capture" ? basename(artefact.sourcePath) : NOM_PAR_ROLE[artefact.role]);
    // Second garde-fou, après celui du schéma : la composition elle-même refuse de sortir du
    // kit. `basename` d'un chemin source biscornu rend « .. » sans se plaindre.
    const destination =
      artefact.role === "capture"
        ? cheminDansDossier(targetDir, "captures", nom)
        : cheminDansDossier(targetDir, nom);
    /**
     * L'origine est confinée à la racine des données, comme la destination l'est au kit.
     * Le refus est FRANC et non un simple « manquant » : un chemin qui sort de la racine
     * n'est pas une pièce absente, c'est une pièce qu'on n'aurait pas dû nous donner, et la
     * ranger parmi les manques la ferait passer pour un incident de fabrication.
     */
    assertInsideRoot(entree.sourceRoot, resolve(artefact.sourcePath));
    if (!existsSync(artefact.sourcePath)) {
      // Une pièce introuvable ne fait pas exploser le kit entier : les autres restent
      // utiles, et l'absence est écrite noir sur blanc dans le README.
      missing.push({
        what: LIBELLE_ROLE[artefact.role],
        why: `fichier source introuvable : ${artefact.sourcePath}`,
      });
      continue;
    }
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(artefact.sourcePath, destination);
    files.push(destination);
  }

  const roles = new Set(entree.artifacts.map((artefact) => artefact.role));
  if (!roles.has("epub")) {
    missing.push({
      what: LIBELLE_ROLE.epub,
      why: "aucun EPUB fabriqué pour cette édition — il n'y a rien à téléverser dans KDP.",
    });
  }
  if (!roles.has("cover-ebook")) {
    missing.push({
      what: LIBELLE_ROLE["cover-ebook"],
      why: "aucune couverture ebook exportée : KDP refuse une soumission sans couverture.",
    });
  }
  if (roles.has("print-pdf") && !roles.has("cover-full-wrap")) {
    missing.push({
      what: LIBELLE_ROLE["cover-full-wrap"],
      why: "un intérieur de broché sans full-wrap ne peut pas être soumis.",
    });
  }
  if (!roles.has("capture")) {
    missing.push({
      what: LIBELLE_ROLE.capture,
      why: "aucune capture du rendu de contrôle n'a été archivée (docs/13 §1.4).",
    });
  }
  if (entree.launchPlan === undefined) {
    missing.push({ what: "le plan de lancement Z6", why: "l'étape Z6 n'a rien rendu." });
  }
  if (entree.authorPage === undefined) {
    missing.push({ what: "la bio Author Central Z7", why: "l'étape Z7 n'a rien rendu." });
  }
  if (entree.quotes === undefined) {
    missing.push({ what: "les citations partageables Z5", why: "l'étape Z5 n'a rien rendu." });
  }

  // ------------------------------------------------------------ les documents
  ecrire("metadonnees.md", renderMetadonneesMarkdown(entree));
  ecrire("declaration-ia.md", renderDeclarationIaMarkdown(entree.kit));
  ecrire("checklist-publication.md", renderChecklistMarkdown(entree.checklist));
  ecrire("plan-de-lancement.md", renderPlanDeLancementMarkdown(entree));
  ecrire("bio-author-central.md", renderBioAuthorCentralMarkdown(entree));
  ecrire("citations.md", renderCitationsMarkdown(entree));
  ecrire(["contenu-a-plus", "blocs.md"], renderContenuAPlusMarkdown(entree));
  // Le README est écrit EN DERNIER : il porte la liste des absents, qui n'est complète
  // qu'une fois toutes les pièces traitées.
  ecrire("README.md", renderKitReadme(entree, missing));

  return { dir: targetDir, files, missing };
}
