/**
 * La checklist d'export d'une édition (docs/13 §3, annexe 99 K.6) — des DONNÉES, pas un
 * affichage : l'UI est un autre chantier, le kit KDP en tire son `checklist-publication.md`,
 * et un test doit pouvoir vérifier la même vérité que l'écran.
 *
 * LA DOCTRINE, et c'est tout le fichier : **un contrôle absent se déclare NON EXÉCUTÉ,
 * jamais vert.** C'est la même règle que le post-traitement Ghostscript de `print/pdf.ts`
 * (D-030) et que la mention PLAGIAT : on dit ce qu'on n'a pas fait. Elle est ici encodée
 * dans le TYPE — chaque entrée de `ExportChecklistInput` est optionnelle, et `undefined`
 * produit mécaniquement `not-executed`. Aucune bonne volonté n'est requise : il est
 * impossible d'obtenir un vert sans fournir la mesure qui le justifie.
 *
 * Pourquoi un statut à quatre valeurs : un booléen confond « contrôle passé et rouge » avec
 * « contrôle jamais lancé ». Les deux se ressemblent à l'écran et ne veulent pas dire la
 * même chose — l'un demande une correction, l'autre demande un outil. `checklistItemSchema`
 * (packages/shared) porte les mêmes quatre états depuis le lot 9 : la projection transmet
 * donc le statut TEL QUEL, au lieu de l'encoder dans une chaîne d'affichage que personne
 * n'aurait pu filtrer ni compter.
 */

import { z } from "zod";
import { checklistItemSchema } from "@bookforge/shared";
import { EPUB_WEIGHT_BUDGET_BYTES } from "../epub/validate.js";
import { KDP_SPECS } from "../kdp-specs.js";

/* -------------------------------------------------------------------- statuts */

/**
 * Les quatre états d'un contrôle.
 *
 * - `passed` / `failed` : le contrôle a RÉELLEMENT tourné et a rendu un verdict.
 * - `not-executed` : l'outil n'a pas pu conclure (binaire absent, donnée manquante,
 *   étape non jouée). Ce n'est ni un succès ni un échec, et le confondre avec l'un des
 *   deux est précisément l'erreur que ce fichier existe pour empêcher.
 * - `manual` : le contrôle n'appartient pas à l'outil (Kindle Previewer ne tourne pas sous
 *   Linux — docs/13 §1.5 ; le compte KDP et le GPSR vivent chez Amazon). Le déclarer
 *   `not-executed` serait un reproche adressé à l'outil pour un travail qui n'est pas le
 *   sien ; le déclarer `passed` serait un mensonge. Il attend un humain, et il le dit.
 */
export const EXPORT_CHECK_STATUSES = ["passed", "failed", "not-executed", "manual"] as const;
export const exportCheckStatusSchema = z.enum(EXPORT_CHECK_STATUSES);
export type ExportCheckStatus = (typeof EXPORT_CHECK_STATUSES)[number];

/**
 * Une ligne de la checklist. `detail` est OBLIGATOIRE et non optionnel : une ligne rouge
 * sans motif n'est pas corrigeable, et une ligne « NON EXÉCUTÉ » sans cause ne dit pas
 * quoi installer. C'est la même exigence que les motifs bloquants d'un verdict (docs/08 §2).
 */
export const exportCheckSchema = z
  .object({
    key: z.string().min(1),
    label: z.string().min(1),
    status: exportCheckStatusSchema,
    /** Un contrôle bloquant en échec interdit la publication (docs/13 §1.4). */
    blocking: z.boolean(),
    detail: z.string().min(1),
    /** D'où vient le verdict : `epubcheck`, `paged.js`, `sharp`, `humain`… */
    source: z.string().min(1).optional(),
  })
  .strict();
export type ExportCheck = z.output<typeof exportCheckSchema>;

/** Le bilan d'une checklist : quatre grandeurs, toutes DÉDUITES des lignes. */
export interface ExportChecklistSummary {
  /** Contrôles bloquants réellement en échec — la cause d'un refus de publication. */
  blockingFailures: string[];
  /** Contrôles que l'outil n'a pas pu exécuter. Jamais comptés comme verts. */
  notExecuted: string[];
  /** Contrôles qui attendent une action humaine (Previewer, compte KDP, GPSR). */
  awaitingHuman: string[];
  /**
   * Vrai seulement si TOUT contrôle bloquant a réellement tourné ET est vert. Un bloquant
   * non exécuté suffit à le rendre faux : « on ne sait pas » n'est pas « c'est bon ». Les
   * lignes `manual` n'entrent pas dans ce calcul — l'outil ne peut ni les exécuter ni les
   * certifier, et le kit existe justement pour les remettre à un humain.
   */
  publishable: boolean;
}

/**
 * Déduit le bilan des seules lignes. C'est le SEUL calcul de ces quatre grandeurs dans tout
 * le paquet, et il est appelé à chaque lecture (voir `exportChecklistSchema`).
 */
export function deriveChecklistSummary(items: readonly ExportCheck[]): ExportChecklistSummary {
  return {
    blockingFailures: items
      .filter((item) => item.blocking && item.status === "failed")
      .map((item) => item.key),
    notExecuted: items.filter((item) => item.status === "not-executed").map((item) => item.key),
    awaitingHuman: items.filter((item) => item.status === "manual").map((item) => item.key),
    publishable: items.filter((item) => item.blocking).every((item) => item.status === "passed"),
  };
}

/**
 * La checklist complète d'une édition.
 *
 * Le bilan (`publishable` et les trois listes de clés) n'est PAS une donnée transportée : il
 * est RECALCULÉ des lignes à chaque lecture, par le `.transform` ci-dessous. Les champs
 * restent acceptés en entrée — une checklist relue depuis la colonne JSON `Edition.kdpKit`
 * les porte, et `.strict()` refuserait une clé inconnue — mais leur valeur est ignorée.
 *
 * Pourquoi recalculer plutôt que refuser l'incohérence : ces quatre champs voyagent dans une
 * colonne JSON, écrits par une version du code, relus par une autre. Un `publishable: true`
 * posé à côté de deux bloquants en échec faisait écrire au README du kit « tous les contrôles
 * bloquants sont verts », et c'est ce README que l'humain lit avant de téléverser chez Amazon.
 * Refuser produirait une erreur là où l'utilisateur veut son kit ; recalculer rend le
 * mensonge structurellement impossible, ce qui est mieux que le détecter.
 */
export const exportChecklistSchema = z
  .object({
    items: z.array(exportCheckSchema).min(1),
    blockingFailures: z.array(z.string()).optional(),
    notExecuted: z.array(z.string()).optional(),
    awaitingHuman: z.array(z.string()).optional(),
    publishable: z.boolean().optional(),
  })
  .strict()
  .transform((brut) => ({ items: brut.items, ...deriveChecklistSummary(brut.items) }));
export type ExportChecklist = z.output<typeof exportChecklistSchema>;

/* -------------------------------------------------------------------- entrées */

/**
 * Ce que la fabrication SAIT de l'édition. Tout est optionnel, et c'est le mécanisme
 * central : une clé absente n'est pas un défaut d'appelant, c'est un contrôle non exécuté,
 * et la checklist le dira à voix haute.
 */
export const exportChecklistInputSchema = z
  .object({
    epub: z
      .object({
        /** Rapport epubcheck. Absent = JVM/jar indisponible, ou validation non jouée. */
        epubcheck: z
          .object({
            errors: z.number().int().finite().min(0),
            warnings: z.number().int().finite().min(0),
            fatal: z.number().int().finite().min(0).default(0),
          })
          .strict()
          .optional(),
        /** Poids réel du fichier livré. Absent = pas d'EPUB fabriqué. */
        sizeBytes: z.number().int().finite().min(0).optional(),
        /** Métadonnées d'accessibilité EPUB posées ET tenues (docs/13 §1.3, N.17). */
        accessibility: z.boolean().optional(),
      })
      .strict()
      .optional(),
    print: z
      .object({
        /**
         * Le broché a-t-il été DEMANDÉ ? Un livre en ebook seul n'a pas à traîner des
         * lignes print rouges : elles noieraient les vraies. Sans cette distinction, la
         * checklist d'un ebook seul afficherait quatre échecs pour un livre parfait.
         */
        requested: z.boolean(),
        pageCount: z.number().int().finite().min(0).optional(),
        fontsEmbedded: z.boolean().optional(),
        grayscale: z.boolean().optional(),
      })
      .strict()
      .optional(),
    cover: z
      .object({
        ebookJpg: z.boolean(),
        fullWrapPdf: z.boolean(),
      })
      .strict()
      .optional(),
    metadata: z
      .object({
        /** Cardinalités d'Amazon : 7 et 3 (docs/13 §3, annexe 99 K.6). */
        keywordCount: z.number().int().finite().min(0),
        categoryCount: z.number().int().finite().min(0),
        descriptionHtml: z.boolean(),
        pricesComputed: z.boolean(),
        /**
         * Faux quand la moisson d'autocomplétion est tombée (docs/07 §4 bis) : « le kit KDP
         * porte la mention ». Ce n'est PAS un échec — un livre publié avec des mots-clés
         * proposés reste publiable ; c'est un livre publié en CROYANT qu'ils sont attestés
         * qui est un mensonge de l'outil.
         */
        keywordsAttested: z.boolean().optional(),
      })
      .strict()
      .optional(),
    /** Fiche de déclaration IA pré-remplie (annexe 99 K.1). */
    aiDisclosurePrepared: z.boolean().optional(),
    /** Visuels relus en N&B — J11 + mesure e-ink (annexe 99 K.3, K.6). */
    visualsBlackAndWhite: z.boolean().optional(),
  })
  .strict();
export type ExportChecklistInput = z.input<typeof exportChecklistInputSchema>;

/* ---------------------------------------------------------------- construction */

/** Fabrique une ligne verte/rouge à partir d'un verdict RÉEL. */
function verdict(
  key: string,
  label: string,
  blocking: boolean,
  ok: boolean,
  detail: string,
  source?: string,
): ExportCheck {
  return {
    key,
    label,
    blocking,
    status: ok ? "passed" : "failed",
    detail,
    ...(source === undefined ? {} : { source }),
  };
}

/** Fabrique une ligne NON EXÉCUTÉ — le cas par défaut de toute mesure absente. */
function nonExecute(key: string, label: string, blocking: boolean, cause: string): ExportCheck {
  return { key, label, blocking, status: "not-executed", detail: `NON EXÉCUTÉ — ${cause}` };
}

/** Fabrique une ligne qui attend un humain (annexe 99 K.6, docs/13 §1.5). */
function humain(key: string, label: string, consigne: string): ExportCheck {
  return { key, label, blocking: false, status: "manual", detail: consigne, source: "humain" };
}

/**
 * La checklist de publication de l'annexe 99 K.6, dans son ordre, avec le verdict RÉEL de
 * chaque point. C'est la seule fonction qui décide d'un vert dans tout le paquet kit.
 */
export function buildExportChecklist(input: ExportChecklistInput): ExportChecklist {
  const entree = exportChecklistInputSchema.parse(input);
  const items: ExportCheck[] = [];

  // ------------------------------------------------------------------- EPUB
  const epubcheck = entree.epub?.epubcheck;
  items.push(
    epubcheck === undefined
      ? nonExecute(
          "epubcheck",
          "EPUB : zéro erreur epubcheck",
          true,
          "epubcheck n'a pas rendu de rapport (jar ou JVM absents — `bookforge doctor` le signale).",
        )
      : verdict(
          "epubcheck",
          "EPUB : zéro erreur epubcheck",
          true,
          epubcheck.errors === 0 && epubcheck.fatal === 0,
          `${epubcheck.fatal} fatale(s), ${epubcheck.errors} erreur(s), ${epubcheck.warnings} avertissement(s). ` +
            `Le contrat est ZÉRO erreur ; les avertissements sont listés, pas bloquants (docs/13 §1.4).`,
          "epubcheck",
        ),
  );

  const poids = entree.epub?.sizeBytes;
  // La PRÉSENCE avant la mesure. Sans cette ligne, un fichier de 0 octet passait « poids sous
  // le budget » au vert — un budget est un plafond, et zéro est sous tous les plafonds — et
  // l'édition se déclarait publiable sans un octet de manuscrit. Le cas n'est pas théorique :
  // un EPUB tronqué par un disque plein, un flux fermé trop tôt ou une étape avortée rend un
  // fichier vide, pas un fichier absent.
  const labelPresence = "EPUB : fichier produit et non vide";
  items.push(
    poids === undefined
      ? nonExecute(
          "epub-non-vide",
          labelPresence,
          true,
          "aucun EPUB fabriqué pour cette édition : il n'y a pas de fichier à peser.",
        )
      : verdict(
          "epub-non-vide",
          labelPresence,
          true,
          poids > 0,
          poids > 0
            ? `${poids} octets sur le disque.`
            : `0 octet : le fichier existe mais ne contient RIEN. Téléversé chez Amazon, il ` +
                `serait refusé — et rien d'autre dans cette checklist ne le dirait.`,
          "fabrication",
        ),
  );

  const labelPoids = `EPUB : poids sous le budget de ${EPUB_WEIGHT_BUDGET_BYTES / 1024 / 1024} Mo`;
  items.push(
    poids === undefined
      ? nonExecute(
          "poids-epub",
          labelPoids,
          true,
          "aucun EPUB fabriqué : le poids ne peut pas être mesuré.",
        )
      : verdict(
          "poids-epub",
          labelPoids,
          true,
          // `poids > 0` fait partie du verdict : un fichier vide n'est pas « léger », il est
          // vide. Verdir cette ligne sur 0 octet serait vrai au sens strict et faux au sens
          // qui compte.
          poids > 0 && poids < EPUB_WEIGHT_BUDGET_BYTES,
          poids === 0
            ? `0,00 Mo — fichier VIDE, la mesure de poids n'a aucun sens sur un EPUB inexistant.`
            : `${(poids / 1024 / 1024).toFixed(2)} Mo. Au-delà, la livraison à 0,15 $/Mo mange la ` +
                `redevance à 70 % (annexe 99 K.3) — ce n'est pas une préférence, c'est de l'argent.`,
          "fabrication",
        ),
  );

  const accessibilite = entree.epub?.accessibility;
  items.push(
    accessibilite === undefined
      ? nonExecute(
          "accessibilite",
          "EPUB : métadonnées d'accessibilité tenues (EAA, N.17)",
          false,
          "aucune vérification d'accessibilité rapportée.",
        )
      : verdict(
          "accessibilite",
          "EPUB : métadonnées d'accessibilité tenues (EAA, N.17)",
          false,
          accessibilite,
          accessibilite
            ? "structure navigable, alt sur chaque figure, ordre de lecture linéaire."
            : "la déclaration d'accessibilité de l'OPF n'est pas tenue : la déclarer sans la tenir est un mensonge (docs/13 §1.3).",
          "fabrication",
        ),
  );

  // ------------------------------------------------------------------ print
  // Un livre en ebook seul ne porte AUCUNE ligne print : voir le commentaire de `requested`.
  if (entree.print?.requested === true) {
    const pages = entree.print.pageCount;
    items.push(
      pages === undefined
        ? nonExecute(
            "pages-minimum",
            `Broché : au moins ${KDP_SPECS.minPageCount} pages (minimum KDP)`,
            true,
            "le PDF intérieur n'a pas été paginé.",
          )
        : verdict(
            "pages-minimum",
            `Broché : au moins ${KDP_SPECS.minPageCount} pages (minimum KDP)`,
            true,
            pages >= KDP_SPECS.minPageCount,
            `${pages} pages.`,
            "paged.js",
          ),
    );

    const fontes = entree.print.fontsEmbedded;
    items.push(
      fontes === undefined
        ? nonExecute(
            "fontes-embarquees",
            "Broché : toutes les fontes embarquées",
            true,
            "aucune inspection du PDF (pdffonts arrive avec les binaires du lot 10, D-030).",
          )
        : verdict(
            "fontes-embarquees",
            "Broché : toutes les fontes embarquées",
            true,
            fontes,
            fontes
              ? "flux de fontes présents dans le PDF."
              : "AUCUN flux de fontes : l'imprimeur substituerait ses propres caractères.",
            "fabrication",
          ),
    );

    const gris = entree.print.grayscale;
    items.push(
      gris === undefined
        ? nonExecute(
            "niveaux-de-gris",
            "Broché : intérieur en niveaux de gris (post-traitement Ghostscript)",
            false,
            "ghostscript absent de cette machine (D-030) ; l'intérieur est déjà composé " +
              "en N&B par les variantes e-ink, mais la conversion d'espace colorimétrique " +
              "n'a pas été vérifiée.",
          )
        : verdict(
            "niveaux-de-gris",
            "Broché : intérieur en niveaux de gris (post-traitement Ghostscript)",
            false,
            gris,
            gris
              ? "intérieur converti en niveaux de gris."
              : "l'intérieur contient de la couleur : le coût d'impression triple (annexe 99 K.3).",
            "ghostscript",
          ),
    );

    items.push(
      humain(
        "depot-legal",
        "Broché : dépôt légal BnF effectué",
        "Obligation française pour tout livre imprimé (N.13) : à faire une fois le tirage disponible.",
      ),
    );
    items.push(
      humain(
        "gpsr",
        "Broché : personne responsable UE renseignée dans le compte KDP (GPSR)",
        "Obligatoire pour l'imprimé vendu en UE (annexe 99 K.5). Réglage de COMPTE : à faire une seule fois, pas par livre.",
      ),
    );
  }

  // ------------------------------------------------------------- couvertures
  const couverture = entree.cover;
  items.push(
    couverture === undefined
      ? nonExecute(
          "couverture-ebook",
          `Couverture ebook conforme (${KDP_SPECS.ebookCover.width}×${KDP_SPECS.ebookCover.height}, portrait)`,
          true,
          "aucune couverture rapportée par le studio.",
        )
      : verdict(
          "couverture-ebook",
          `Couverture ebook conforme (${KDP_SPECS.ebookCover.width}×${KDP_SPECS.ebookCover.height}, portrait)`,
          true,
          couverture.ebookJpg,
          couverture.ebookJpg
            ? "JPG portrait exporté par le studio couverture."
            : "aucun JPG de couverture ebook : KDP refuse la soumission sans couverture.",
          "studio couverture",
        ),
  );
  if (entree.print?.requested === true) {
    items.push(
      couverture === undefined
        ? nonExecute(
            "couverture-full-wrap",
            "Couverture broché : full-wrap aplati en un seul PDF",
            true,
            "aucune couverture rapportée par le studio.",
          )
        : verdict(
            "couverture-full-wrap",
            "Couverture broché : full-wrap aplati en un seul PDF",
            true,
            couverture.fullWrapPdf,
            couverture.fullWrapPdf
              ? "full-wrap PDF exporté (dos calculé sur le pageCount réel, docs/13 §2)."
              : "aucun full-wrap : le broché ne peut pas être soumis.",
            "studio couverture",
          ),
    );
  }

  // ------------------------------------------------------------- métadonnées
  const meta = entree.metadata;
  items.push(
    meta === undefined
      ? nonExecute(
          "metadonnees",
          "Métadonnées complètes (description, 7 mots-clés, 3 catégories)",
          true,
          "le Bureau du Buzz n'a rien rendu pour cette édition.",
        )
      : verdict(
          "metadonnees",
          "Métadonnées complètes (description, 7 mots-clés, 3 catégories)",
          true,
          meta.descriptionHtml && meta.keywordCount === 7 && meta.categoryCount === 3,
          `description ${meta.descriptionHtml ? "présente" : "ABSENTE"}, ` +
            `${meta.keywordCount}/7 mots-clés, ${meta.categoryCount}/3 catégories.`,
          "Z3/Z4",
        ),
  );

  // Trois états, et non deux : la moisson d'autocomplétion TOMBÉE n'est pas un échec du
  // livre, c'est une observation qui n'a pas eu lieu. « Tous les mots-clés basculent en
  // proposés, l'UI l'affiche, le kit KDP porte la mention. Un livre publié avec des
  // mots-clés non attestés reste publiable ; un livre publié en CROYANT qu'ils l'étaient
  // est un mensonge de l'outil à son utilisateur » (docs/07 §4 bis). NON EXÉCUTÉ dit
  // exactement cela ; un rouge accuserait le livre d'un défaut qu'il n'a pas.
  const attestes = meta?.keywordsAttested;
  const labelAttestation = "Mots-clés : attestation d'autocomplétion observée";
  items.push(
    attestes === true
      ? verdict(
          "attestation-mots-cles",
          labelAttestation,
          false,
          true,
          "moisson disponible : les mots-clés attestés portent leur préfixe, leur place de marché et leur date.",
          "Z4",
        )
      : nonExecute(
          "attestation-mots-cles",
          labelAttestation,
          false,
          attestes === undefined
            ? "Z4 n'a pas dit si la moisson d'autocomplétion était disponible (docs/07 §4 bis)."
            : "moisson d'autocomplétion INDISPONIBLE : les 7 mots-clés sont PROPOSÉS, aucun n'est " +
                "attesté. Le livre reste parfaitement publiable — ce qui ne le serait pas, c'est de " +
                "croire ces mots-clés observés (docs/07 §4 bis).",
        ),
  );

  items.push(
    meta === undefined
      ? nonExecute(
          "prix-marches",
          "Prix par marché et redevance nette calculés",
          true,
          "aucune grille de prix pour cette édition.",
        )
      : verdict(
          "prix-marches",
          "Prix par marché et redevance nette calculés",
          true,
          meta.pricesComputed,
          meta.pricesComputed
            ? "grille calculée sur le poids RÉEL du fichier (0,15 $/Mo encodé, annexe 99 K.3)."
            : "aucun prix calculé : la redevance nette est inconnue.",
          "kdp-pricing",
        ),
  );

  // ------------------------------------------------------------- déclaration
  const declaration = entree.aiDisclosurePrepared;
  items.push(
    declaration === undefined
      ? nonExecute(
          "declaration-ia",
          "Déclaration de contenu IA pré-remplie (annexe 99 K.1)",
          true,
          "aucune fiche de déclaration produite. Un livre ne peut pas être marqué « prêt à publier » sans elle.",
        )
      : verdict(
          "declaration-ia",
          "Déclaration de contenu IA pré-remplie (annexe 99 K.1)",
          true,
          declaration,
          declaration
            ? "trois cases pré-remplies : texte, images, traduction."
            : "fiche absente : risque réel de suppression du livre et de restriction de compte.",
          "fabrication",
        ),
  );

  // ----------------------------------------------------------------- visuels
  const visuels = entree.visualsBlackAndWhite;
  items.push(
    visuels === undefined
      ? nonExecute(
          "visuels-nb",
          "Visuels lisibles en noir et blanc (e-ink et print)",
          false,
          "aucune mesure e-ink rapportée par J11.",
        )
      : verdict(
          "visuels-nb",
          "Visuels lisibles en noir et blanc (e-ink et print)",
          false,
          visuels,
          visuels
            ? "contraste et lisibilité vérifiés en N&B."
            : "au moins un visuel devient illisible en N&B : il sera vu ainsi sur liseuse e-ink ET à l'impression.",
          "J11",
        ),
  );

  // -------------------------------------------------------- ce qui reste humain
  items.push(
    humain(
      "kindle-previewer",
      "Rendu validé dans Kindle Previewer (liseuse / tablette / téléphone, clair et sombre)",
      "Kindle Previewer ne tourne pas sous Linux ni sur serveur (docs/13 §1.5) : ouvrez `livre.epub` et parcourez les 5 points (N.8).",
    ),
  );
  items.push(
    humain(
      "select-arbitre",
      "Choix KDP Select / large diffusion arbitré",
      "Exclusivité ebook Amazon 90 jours contre visibilité Kindle Unlimited, incompatible avec Kobo/Google Play (annexe 99 K.3). Décision stratégique par livre — voir `plan-de-lancement.md`.",
    ),
  );
  items.push(
    humain(
      "titres-du-jour",
      "Pas plus de 3 NOUVEAUX titres publiés aujourd'hui (annexe 99 K.2)",
      "Limite de compte KDP. Les MISES À JOUR d'un titre existant n'entrent pas dans ce décompte (docs/15 §2).",
    ),
  );

  // Le bilan n'est plus calculé ici : le schéma le DÉDUIT des lignes à chaque lecture, et il
  // est donc impossible de le lui faire dire autre chose (voir `exportChecklistSchema`).
  return exportChecklistSchema.parse({ items });
}

/* ------------------------------------------------------------- projections */

/**
 * Projection vers `checklistItemSchema` (packages/shared), le format de `Edition.kdpKit`.
 *
 * Le schéma partagé ne connaît qu'un booléen `checked` : la nuance à quatre états ne peut
 * donc PAS y survivre telle quelle. Deux règles pour qu'elle ne se perde pas en silence :
 * seul `passed` coche, et tout ce qui n'est pas passé porte son état en tête de `detail`.
 * Un `not-executed` ne devient jamais un `checked: true` — ce serait exactement le vert
 * menteur que la doctrine interdit.
 */
export function toKdpChecklistItems(
  checklist: ExportChecklist,
): z.output<typeof checklistItemSchema>[] {
  return checklist.items.map((item) =>
    checklistItemSchema.parse({
      key: item.key,
      label: item.label,
      // « Automatique » = l'outil a la main dessus. Une ligne `manual` est par définition
      // à cocher par un humain, et c'est ce que ce booléen dit à l'écran.
      automatic: item.status !== "manual",
      // Le statut voyage TEL QUEL depuis le lot 9 : `checklistItemSchema` porte désormais
      // les quatre états, et `checked` en dérive. Ce champ a longtemps été un booléen, ce
      // qui obligeait à préfixer le détail en prose (« NON EXÉCUTÉ — … ») pour ne pas
      // perdre la nuance. Un état encodé dans une chaîne d'affichage est un état que
      // personne ne peut filtrer ni compter.
      status: item.status,
      detail: item.detail,
    }),
  );
}

/** Le symbole de case d'une ligne — jamais coché sans un `passed`. */
function caseMarkdown(status: ExportCheckStatus): string {
  return status === "passed" ? "[x]" : "[ ]";
}

/**
 * `checklist-publication.md` du kit (docs/13 §3 : « cases pré-cochées par les validations
 * automatiques »). Le rendu est SÉPARÉ du calcul : la même checklist alimente ce fichier,
 * `Edition.kdpKit.checklist` et l'écran Exports, sans qu'aucun des trois ne recalcule.
 */
export function renderChecklistMarkdown(entrant: ExportChecklist): string {
  // Re-parsé, donc re-DÉDUIT. `ExportChecklist` est un type, pas une garantie : un objet
  // littéral relu d'un JSON stocké, ou construit à la main par un appelant, peut porter un
  // `publishable: true` que ses lignes contredisent. C'est ce fichier-ci qui écrit « tous les
  // contrôles bloquants sont verts » dans le kit ; il ne fait donc confiance qu'aux lignes.
  const checklist = exportChecklistSchema.parse(entrant);
  const lignes = checklist.items.map((item) => {
    const marque =
      item.status === "not-executed"
        ? " ⚠ NON EXÉCUTÉ"
        : item.status === "failed"
          ? " ✗ ÉCHEC"
          : item.status === "manual"
            ? " — à faire à la main"
            : "";
    return `- ${caseMarkdown(item.status)} ${item.label}${marque}\n      ${item.detail}`;
  });

  const entete =
    `# Checklist de publication (annexe 99 K.6)\n\n` +
    `Les cases cochées l'ont été par une validation qui a RÉELLEMENT tourné. Une case vide ` +
    `signale soit un échec, soit un contrôle non exécuté, soit une vérification qui vous ` +
    `revient — la ligne le dit toujours. Aucune case n'est cochée « par défaut ».\n\n`;

  const bilan: string[] = [];
  bilan.push(
    checklist.publishable
      ? `**Aucun obstacle automatique détecté** : tous les contrôles bloquants ont tourné et sont verts.`
      : `**Publication non validée par l'outil.**`,
  );
  if (checklist.blockingFailures.length > 0) {
    bilan.push(`Contrôles bloquants EN ÉCHEC : ${checklist.blockingFailures.join(", ")}.`);
  }
  if (checklist.notExecuted.length > 0) {
    bilan.push(
      `Contrôles NON EXÉCUTÉS (donc ni verts ni rouges — on ne sait pas) : ${checklist.notExecuted.join(", ")}.`,
    );
  }
  if (checklist.awaitingHuman.length > 0) {
    bilan.push(`Vérifications qui vous reviennent : ${checklist.awaitingHuman.join(", ")}.`);
  }

  return `${entete}${lignes.join("\n")}\n\n## Bilan\n\n${bilan.map((ligne) => `- ${ligne}`).join("\n")}\n`;
}
