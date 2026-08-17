/**
 * Schémas de sortie des prompts de la phase IMAGES (docs/07 §2 : « les schémas de sortie
 * vivent dans `packages/shared/schemas/prompts/` — un par prompt, testés »).
 *
 * Six prompts, six schémas : I1 charte visuelle, I2 schéma Mermaid, I3 spécification de
 * graphique, I4 prompt d'illustration, I5 verdict du juge visuel J11, I6 directions et
 * composition de couverture.
 *
 * Deux règles s'appliquent partout ici, comme dans `ecriture.ts`, et ne se discutent pas :
 *
 * - `.strict()` — une clé inconnue signale un contrat qui a dérivé ; la supprimer en
 *   silence masquerait la dérive jusqu'au moment où l'image serait fausse dans le livre.
 * - `.finite()` sur TOUT nombre qui n'a pas de `.max()`. Ce n'est pas une précaution de
 *   principe dans cette famille : les géométries de couverture SONT des nombres.
 *   `JSON.stringify(Infinity)` vaut `null` — une largeur, une abscisse ou une valeur de
 *   graphique infinie ne ferait pas échouer la validation, elle DISPARAÎTRAIT au passage
 *   en base, et la composition partirait silencieusement fausse en fabrication. `.min()`,
 *   `.positive()` et `.nonnegative()` laissent tous passer `Infinity` ; seuls `.int()`,
 *   `.max()` et `.finite()` le refusent.
 *
 * Ce fichier valide la FRONTIÈRE (ce que le modèle rend est-il cohérent avec lui-même).
 * Les sept invariants mécaniques de la quatrième de couverture (docs/11 §4.4) restent
 * vérifiés en fabrication contre la table KDP versionnée : ceux qui ne dépendent que de la
 * charge utile (zone du code-barres, marge de sécurité, budget de mots, accroche présente,
 * texte de dos) sont doublés ici pour refuser une composition fausse avant qu'elle ne coûte
 * un rendu ; ceux qui exigent le rendu réel (contraste mesuré sous le bloc, non-duplication
 * avec la description Amazon) ne peuvent l'être qu'en aval et le restent.
 */

import { z } from "zod";
import { scoreSchema } from "../common";
import { DEFAULT_JUDGE_THRESHOLD } from "../judge";

/* ------------------------------------------------------------------ briques */

/**
 * Couleur de la charte. Le dièse et les six chiffres sont imposés : le post-traitement
 * (docs/11 §1.2) applique ces valeurs telles quelles à un SVG, et un `rouge` ou un
 * `rgb(…)` y passerait sans erreur avant de rendre une couleur différente selon l'outil.
 */
export const hexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Couleur hexadécimale à six chiffres, dièse compris (#1a2b3c).");

/**
 * `figKey` d'un visuel — DÉFINIE UNE SEULE FOIS, dans `architecture.ts`.
 *
 * Les deux familles en avaient écrit une version, de sévérités différentes : kebab-case
 * strict côté architecture, « ni espace ni accolade » ici. Deux validations pour la même clé
 * sont pires qu'une seule imparfaite — une clé acceptée d'un côté et refusée de l'autre
 * produit un visuel planifié que la fabrication ne retrouve pas, et le livre part avec un
 * trou. A5 fixe les clés définitives (c'est son rôle), donc sa forme fait autorité et les
 * prompts d'images la RECOPIENT sans jamais l'inventer.
 */
import { figKeySchema } from "./architecture";

export { figKeySchema };

/* ================================================================ I1 — charte */

/** Rôle d'une couleur dans la charte : une couleur sans rôle finit utilisée au hasard. */
export const paletteRoleSchema = z.enum(["fond", "encre", "accent", "accent-secondaire", "trame"]);

export const paletteEntrySchema = z
  .object({
    role: paletteRoleSchema,
    hex: hexColorSchema,
    /**
     * Clarté une fois la couleur convertie en niveaux de gris, de 0 (noir) à 100 (blanc).
     * L'intérieur imprimé est en noir et blanc et les liseuses e-ink aussi (annexe 99 K.3) :
     * deux couleurs porteuses d'information qui ne diffèrent QUE par la teinte deviennent
     * le même gris. Cette valeur est ce qui rend cette faute détectable avant le rendu.
     */
    grayscaleLuminance: z.number().min(0).max(100),
    /** À quoi cette couleur sert, en une phrase — pas un adjectif. */
    usage: z.string().min(1),
  })
  .strict();

/** Un couple texte/fond avec son ratio de contraste mesuré (docs/11 §1.2, seuil 4.5:1). */
export const contrastPairSchema = z
  .object({
    foreground: hexColorSchema,
    background: hexColorSchema,
    /** Ratio WCAG : borné par construction entre 1:1 et 21:1. */
    ratio: z.number().min(1).max(21),
  })
  .strict();

/**
 * `I1-directeur-artistique` — la charte visuelle du livre (annexe 99 F.1 : « TOUTES les
 * images du livre passent par cette charte → un livre visuellement cohérent, pas un
 * patchwork »).
 */
export const artDirectionSchema = z
  .object({
    /** Cinq couleurs au maximum : au-delà, la charte ne contraint plus rien. */
    palette: z.array(paletteEntrySchema).min(2).max(5),
    contrastPairs: z.array(contrastPairSchema).min(1),
    typography: z
      .object({
        /** Police des schémas et des graphiques. */
        schemaFamily: z.string().min(1),
        /** Police des légendes. */
        captionFamily: z.string().min(1),
        /** Licence de la police : la bibliothèque locale ne contient que du libre (docs/11 §3). */
        licence: z.string().min(1),
        baseSizePt: z.number().finite().positive(),
        /** Taille plancher : en dessous, le schéma devient illisible sur liseuse. */
        minSizePt: z.number().finite().positive(),
      })
      .strict(),
    diagramStyle: z
      .object({
        /** Formes autorisées, en toutes lettres : rectangle à coins arrondis, losange… */
        shapeVocabulary: z.array(z.string().min(1)).min(1),
        strokeWidthPt: z.number().finite().positive(),
        cornerRadiusPt: z.number().finite().nonnegative(),
        arrowStyle: z.enum(["plein", "ouvert", "pointille"]),
        /** Sept éléments au maximum par schéma (annexe 99 C.6 et F.2). */
        maxElements: z.number().int().min(1).max(7),
        /** Longueur maximale d'un libellé, en mots. */
        labelMaxWords: z.number().int().min(1).max(8),
      })
      .strict(),
    illustrationStyle: z
      .object({
        description: z.string().min(1),
        medium: z.string().min(1),
        lighting: z.string().min(1),
        composition: z.string().min(1),
        /** Ce que l'illustration ne montre jamais — dont le texte (ADR-3, docs/11 §2). */
        forbidden: z.array(z.string().min(1)).min(1),
      })
      .strict(),
    captionStyle: z
      .object({
        position: z.enum(["sous", "au-dessus"]),
        /** Préfixe des légendes : « Figure 1 — », « Schéma — »… */
        prefix: z.string(),
        sentenceCase: z.boolean(),
      })
      .strict(),
    /** Règles de survie en niveaux de gris : c'est le test que J11 applique (docs/11 §1.2). */
    einkRules: z.array(z.string().min(1)).min(1),
    /** Interdits visuels du livre, y compris les clichés du sujet (Carte d'Identité). */
    forbidden: z.array(z.string().min(1)).min(1),
    /** Pourquoi cette charte pour CE lecteur — pas pour le goût du modèle. */
    rationale: z.string().min(1),
  })
  .strict();
export type ArtDirection = z.output<typeof artDirectionSchema>;

/* ================================================================ I2 — schéma */

/**
 * Types de diagrammes autorisés. La liste est fermée parce que le rendu est mécanique
 * (`mmdc` → SVG, docs/11 §1.2) : un type exotique produirait un SVG que le post-traitement
 * de la charte ne saurait pas repeindre. Les camemberts et histogrammes ne sont pas ici —
 * ce sont des données chiffrées, donc l'affaire d'I3 et de la `FactBase`.
 */
export const diagramTypeSchema = z.enum([
  "flowchart",
  "sequenceDiagram",
  "stateDiagram-v2",
  "quadrantChart",
  "timeline",
  "mindmap",
]);

/** `I2-concepteur-schema` — du code Mermaid, pas une image (ADR-3). */
export const diagramSpecSchema = z
  .object({
    figKey: figKeySchema,
    diagramType: diagramTypeSchema,
    /**
     * Le code Mermaid complet. Il est rendu TEL QUEL par `mmdc` : une virgule de trop et
     * le livre a un trou. Le premier mot du code doit être le type déclaré — c'est ce que
     * vérifie le raffinement ci-dessous, et c'est la faute la plus fréquente.
     */
    mermaid: z.string().min(1),
    /** Sept éléments au maximum (annexe 99 F.2) : au-delà, J11 refuse pour encombrement. */
    elementCount: z.number().int().min(1).max(7),
    /** Les libellés tels qu'ils apparaissent : rend vérifiable la longueur imposée par I1. */
    labels: z.array(z.string().min(1)).min(1),
    /** Le message unique du schéma, repris du plan des visuels A5. */
    message: z.string().min(1),
    /** Texte alternatif : systématique (annexe 99 F.2), et il doit dire le message. */
    altText: z.string().min(10),
    caption: z.string().min(1),
    /** Termes du glossaire employés : la terminologie du livre vaut aussi dans les images. */
    glossaryTermsUsed: z.array(z.string().min(1)).default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    // Un code Mermaid qui ne commence pas par son type déclaré ne rend pas le diagramme
    // annoncé — au mieux il échoue, au pire il en rend un autre.
    const firstWord = value.mermaid.trim().split(/[\s\n]/)[0] ?? "";
    if (firstWord !== value.diagramType) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["mermaid"],
        message: `Le code Mermaid commence par « ${firstWord} » alors que le type déclaré est « ${value.diagramType} ».`,
      });
    }
  });
export type DiagramSpec = z.output<typeof diagramSpecSchema>;

/* ============================================================= I3 — graphique */

/**
 * Un point de données. `factId` est OBLIGATOIRE, point par point : docs/11 §1.3 —
 * « les données viennent EXCLUSIVEMENT de `Fact` (id de faits référencés dans la spec —
 * vérifié mécaniquement) ». Un chiffre sans identifiant de fait est un chiffre inventé, et
 * un graphique est la forme la plus crédible que peut prendre un chiffre inventé.
 */
export const chartPointSchema = z
  .object({
    label: z.string().min(1),
    /**
     * `.finite()` est ici la protection la plus concrète du fichier : une valeur infinie
     * deviendrait `null` à la sérialisation, Chart.js sauterait le point, et le graphique
     * publié montrerait une série amputée sans qu'aucune erreur n'ait été levée.
     */
    value: z.number().finite(),
    factId: z.string().min(1),
  })
  .strict();

export const chartDatasetSchema = z
  .object({
    label: z.string().min(1),
    /** Unité affichée sur l'axe : un chiffre sans unité ne veut rien dire. */
    unit: z.string().min(1),
    points: z.array(chartPointSchema).min(2),
  })
  .strict();

/** `I3-concepteur-graphique` — une spécification Chart.js, pas une image (ADR-3). */
export const chartSpecSchema = z
  .object({
    figKey: figKeySchema,
    chartType: z.enum(["bar", "line", "scatter", "doughnut"]),
    /** `y` donne des barres horizontales — utile quand les libellés sont longs. */
    indexAxis: z.enum(["x", "y"]).default("x"),
    /**
     * Axe partant de zéro. Sur des barres, un axe tronqué multiplie visuellement un écart
     * de 2 % par dix : c'est le mensonge graphique le plus courant, et il est refusé.
     */
    beginAtZero: z.boolean(),
    datasets: z.array(chartDatasetSchema).min(1),
    axes: z
      .object({
        xLabel: z.string().min(1),
        yLabel: z.string().min(1),
      })
      .strict(),
    message: z.string().min(1),
    altText: z.string().min(10),
    caption: z.string().min(1),
    /** Mention de source imprimée sous le graphique. */
    sourceNote: z.string().min(1),
    /** Récapitulatif des faits mobilisés — recoupé point par point ci-dessous. */
    factIds: z.array(z.string().min(1)).min(1),
    /** Pourquoi CE type de graphe pour ce message (annexe 99 C.6). */
    rationale: z.string().min(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    // 1. Aucun point ne s'échappe du récapitulatif : sinon la vérification mécanique des
    //    faits porterait sur une liste incomplète et laisserait passer le chiffre inventé.
    const declared = new Set(value.factIds);
    for (const dataset of value.datasets) {
      for (const point of dataset.points) {
        if (!declared.has(point.factId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["factIds"],
            message: `Le fait « ${point.factId} » est utilisé par un point mais absent de factIds.`,
          });
        }
      }
    }

    // 2. Barres et axe tronqué : incompatible (cf. `beginAtZero`).
    if (value.chartType === "bar" && !value.beginAtZero) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["beginAtZero"],
        message: "Un graphique en barres dont l'axe ne part pas de zéro exagère l'écart.",
      });
    }

    // 3. Un anneau ne se lit qu'à peu de parts, et sur UNE série : au-delà, il devient une
    //    devinette de couleurs, illisible en niveaux de gris de surcroît.
    if (value.chartType === "doughnut") {
      if (value.datasets.length !== 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["datasets"],
          message: "Un anneau ne représente qu'une seule série.",
        });
      }
      const parts = value.datasets[0]?.points.length ?? 0;
      if (parts > 5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["datasets"],
          message: `Anneau à ${parts} parts : au-delà de 5, préférer des barres.`,
        });
      }
    }
  });
export type ChartSpec = z.output<typeof chartSpecSchema>;

/* ========================================================== I4 — illustration */

/** Motif d'un interdit de texte : au moins un doit figurer dans `forbiddenElements`. */
const TEXT_BAN_PATTERN = /texte|lettre|mot|typograph|caract/i;

/**
 * `I4-prompteur-illustration` — le prompt envoyé au générateur d'images (ADR-3 : poste
 * séparé, hors abonnement, seulement si une clé est configurée).
 */
export const illustrationPromptSchema = z
  .object({
    figKey: figKeySchema,
    /** Le prompt lui-même, assez précis pour être reproductible. */
    imagePrompt: z.string().min(40),
    /** Ce que l'image ne doit pas contenir, dans la forme attendue par le générateur. */
    negativePrompt: z.string().min(1),
    aspectRatio: z.enum(["1:1", "3:2", "2:3", "16:9"]),
    /** Ancrages de style repris de la charte I1 : c'est ce qui évite le patchwork. */
    styleAnchors: z.array(z.string().min(1)).min(1),
    paletteHex: z.array(hexColorSchema).min(1),
    /**
     * Éléments interdits. L'un d'eux DOIT viser le texte : docs/11 §2 — « interdiction de
     * texte dans l'image (consigne + détection OCR au contrôle J11 : texte détecté → rejet
     * automatique) ». La consigne écrite ne garantit rien à elle seule ; son absence, elle,
     * garantit l'échec du contrôle, autant le refuser tout de suite.
     */
    forbiddenElements: z.array(z.string().min(1)).min(1),
    altText: z.string().min(10),
    caption: z.string().min(1),
    rationale: z.string().min(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.forbiddenElements.some((entry) => TEXT_BAN_PATTERN.test(entry))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["forbiddenElements"],
        message:
          "Aucun interdit ne vise le texte dans l'image : J11 rejette toute image où l'OCR lit quelque chose.",
      });
    }
  });
export type IllustrationPrompt = z.output<typeof illustrationPromptSchema>;

/* =========================================================== I5 — juge visuel */

/** Cible du regard de J11 : un visuel intérieur, la face avant, ou le full-wrap déplié. */
export const visualTargetSchema = z.enum([
  "visuel-interne",
  "couverture-face",
  "couverture-depliee",
  /** Pages intérieures composées, jugées par J18-maquette (D-090). */
  "maquette-interieure",
]);

/** Critères de J11 (annexe 99 D.1 J11, docs/11 §1.4 et §4.5). */
export const visualCriterionSchema = z.enum([
  "lisibilite",
  "message-compris",
  "conformite-charte",
  "encombrement",
  "contraste",
  "lisibilite-eink",
  "absence-de-texte-parasite",
  "hierarchie-couverture",
  "zone-code-barres",
  /* Les trois regards de J18-maquette (D-090) : pages intérieures composées. */
  "gris-typographique",
  "hierarchie-maquette",
  "ouvertures-chapitre",
]);

/**
 * Un reproche visuel. Il n'a pas de `quote` — on ne cite pas une image — mais il a une
 * `zone` et une `observation` : le juge doit désigner CE QU'IL VOIT et OÙ, faute de quoi
 * il juge la description de l'image au lieu de l'image (docs/08 §2, anti-complaisance).
 */
export const visualChargeSchema = z
  .object({
    criterion: visualCriterionSchema,
    severity: z.enum(["mineur", "important", "majeur"]),
    /** Ce qui est visible, décrit sans interprétation. */
    observation: z.string().min(1),
    /** Où : « quart supérieur droit », « libellé du troisième bloc »… */
    zone: z.string().min(1),
    /** La correction à appliquer à la régénération — sinon le reproche ne sert à rien. */
    correction: z.string().min(1),
  })
  .strict();
export type VisualCharge = z.output<typeof visualChargeSchema>;

export const visualScoreSchema = z
  .object({
    criterion: visualCriterionSchema,
    score: scoreSchema,
    /** Ce qui, dans l'image, justifie cette note. */
    evidence: z.string().min(1),
  })
  .strict();

/** `I5-juge-visuel` — le verdict de J11, juge multimodal (docs/08 §3, docs/05 §1). */
export const visualVerdictSchema = z
  .object({
    target: visualTargetSchema,
    /** Absente pour une couverture : une couverture n'est pas une figure du texte. */
    figKey: figKeySchema.optional(),
    /**
     * Description de ce qui est réellement visible, écrite AVANT toute note. C'est le
     * garde-fou anti-hallucination du juge : un verdict rendu sur l'intention du visuel
     * plutôt que sur son rendu se repère immédiatement ici.
     */
    seen: z.string().min(20),
    scores: z.array(visualScoreSchema).min(3),
    overall: scoreSchema,
    threshold: scoreSchema.default(DEFAULT_JUDGE_THRESHOLD),
    passed: z.boolean(),
    /** Obligation de charge : J11 a `minCharges` à 1 (docs/08 §2). */
    charges: z.array(visualChargeSchema).min(1),
    /** Vrai si l'œil (ou l'OCR) lit du texte dans une image qui ne doit pas en porter. */
    textDetected: z.boolean(),
    textDetectedContent: z.string().optional(),
    /** Lisibilité une fois l'image passée en niveaux de gris (liseuses e-ink, print N&B). */
    einkReadable: z.boolean(),
    /**
     * Temps estimé de compréhension du message. Sans `.max()`, donc `.finite()` obligatoire :
     * un « temps infini » sérialisé en `null` effacerait précisément le défaut mesuré.
     * Repères : 3 secondes pour un visuel interne, 15 secondes pour la quatrième (docs/11 §4.5).
     */
    secondsToUnderstand: z.number().finite().nonnegative(),
    decision: z.enum(["accepter", "regenerer", "replier-sur-gabarit"]),
    /** Consignes de régénération — exigées dès que la décision est « regenerer ». */
    regenerationBrief: z.string().optional(),
    /** Contrôles propres au full-wrap déplié (docs/11 §4.5). */
    backCoverCheck: z
      .object({
        readableIn15s: z.boolean(),
        /** Accroche, bénéfices, preuve : trois niveaux visibles, pas un pavé. */
        hierarchyLevelsVisible: z.number().int().min(0).max(3),
        /** Rien d'important sous le gabarit du code-barres imprimé par KDP. */
        barcodeZoneClear: z.boolean(),
        notes: z.string().min(1),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    // 1. `passed` ne peut pas contredire la note : un juge qui déclare recevable une image
    //    sous son propre seuil abaisse le seuil en silence, ce que docs/08 §2 interdit.
    const dixiemes = (n: number): number => Math.round(n * 10);
    if (value.passed !== dixiemes(value.overall) >= dixiemes(value.threshold)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["passed"],
        message: `Verdict incohérent : note ${value.overall}, seuil ${value.threshold}, passed=${value.passed}.`,
      });
    }

    // 2. Demander une régénération sans dire quoi corriger coûte un appel pour rien et
    //    reproduit le même défaut : les trois essais de docs/11 §1.4 seraient gaspillés.
    if (value.decision === "regenerer" && !value.regenerationBrief?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["regenerationBrief"],
        message: "Décision « regenerer » sans consignes de correction.",
      });
    }

    // 3. Le full-wrap déplié se juge avec ses contrôles propres, ou ne se juge pas.
    if (value.target === "couverture-depliee" && value.backCoverCheck === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["backCoverCheck"],
        message: "Couverture dépliée jugée sans les contrôles de quatrième (docs/11 §4.5).",
      });
    }
  });
export type VisualVerdict = z.output<typeof visualVerdictSchema>;

/* ============================================================ I6 — couverture */

/** Un rectangle en millimètres, dans le repère du full-wrap (origine en haut à gauche). */
export const rectMmSchema = z
  .object({
    xMm: z.number().finite(),
    yMm: z.number().finite(),
    widthMm: z.number().finite().positive(),
    heightMm: z.number().finite().positive(),
  })
  .strict();
export type RectMm = z.output<typeof rectMmSchema>;

/**
 * Géométrie du full-wrap, RECOPIÉE par le modèle depuis ce qui lui a été fourni
 * (`packages/fabrication/kdp-specs.ts`, docs/11 §4.1). Le modèle ne la calcule pas : il
 * l'écho. C'est ce qui permet, en aval, de comparer la géométrie contre laquelle il a
 * composé à la géométrie réelle du livre — une composition juste dans un mauvais gabarit
 * est aussi inutilisable qu'une composition fausse.
 */
export const coverGeometrySchema = z
  .object({
    widthMm: z.number().finite().positive(),
    heightMm: z.number().finite().positive(),
    /** Largeur d'UNE page : elle situe les deux pliures du dos. */
    pageWidthMm: z.number().finite().positive(),
    spineMm: z.number().finite().nonnegative(),
    bleedMm: z.number().finite().nonnegative(),
    safetyMm: z.number().finite().nonnegative(),
    /**
     * Marge propre au DOS, distincte de `safetyMm`. Un dos fait une dizaine de millimètres :
     * lui appliquer la marge de sécurité du texte courant sur ses deux bords ne laisse
     * aucune place — la contrainte deviendrait impossible à satisfaire, donc toujours en
     * échec, donc désactivée par quelqu'un un jour. KDP a sa propre valeur, plus petite,
     * qui vit dans la table `kdp-specs.ts` comme toutes les autres.
     */
    spineSafetyMm: z.number().finite().nonnegative(),
    /** Surface où le texte a le droit de vivre, fond perdu et marge de sécurité retirés. */
    safeArea: rectMmSchema,
    /** Gabarit du code-barres imprimé par KDP, en bas à droite du panneau arrière. */
    barcodeZone: rectMmSchema,
    /** Texte de dos autorisé : vrai si et seulement si `pageCount` atteint le seuil KDP. */
    spineTextAllowed: z.boolean(),
  })
  .strict();
export type CoverGeometry = z.output<typeof coverGeometrySchema>;

/**
 * Couches nommées du studio couverture (docs/11 §3 et §4.2). `CoverDesign.layers` porte
 * « chaque couche avec son panneau » : la liste est fermée pour que l'éditeur de l'UI et la
 * fabrication parlent des mêmes noms qu'I6.
 */
export const coverLayerNameSchema = z.enum([
  "front.background",
  "front.veil",
  "front.title",
  "front.subtitle",
  "front.author",
  "front.banner",
  "spine.title",
  "spine.author",
  "spine.publisher",
  "back.category",
  "back.hook",
  "back.bullets",
  "back.pitch",
  "back.comparables",
  "back.proof",
  "back.bio",
  "back.footer",
  "back.barcode-safe",
]);

export const coverBlockSchema = z
  .object({
    layer: coverLayerNameSchema,
    panel: z.enum(["back", "spine", "front"]),
    /** `reserved` : la zone du code-barres, qui occupe de la place et ne montre rien. */
    kind: z.enum(["text", "image", "reserved"]),
    content: z.string().optional(),
    fontSizePt: z.number().finite().positive().optional(),
    rect: rectMmSchema,
  })
  .strict();
export type CoverBlock = z.output<typeof coverBlockSchema>;

/** Une des quatre directions créatives argumentées (annexe 99 F.4, docs/11 §3). */
export const coverDirectionSchema = z
  .object({
    name: z.string().min(1),
    concept: z.string().min(1),
    /** Ce que le visuel dit sans le dire — sinon c'est une décoration, pas une direction. */
    symbolique: z.string().min(1),
    palette: z.array(hexColorSchema).min(2).max(5),
    titleFont: z.string().min(1),
    bodyFont: z.string().min(1),
    /**
     * Brief du fond, SANS aucun texte : « le texte généré par IA est le marqueur n°1 de
     * l'amateurisme » (annexe 99 F.4). Le texte est toujours posé en SVG par-dessus.
     */
    backgroundBrief: z.string().min(1),
    /** Ce qui reste lisible en vignette de 80 px — le seul format où le lecteur la verra. */
    thumbnailArgument: z.string().min(1),
    /** Best-sellers de la niche dont cette direction s'inspire (S3). */
    comparablesReference: z.array(z.string().min(1)).min(1),
    /** Le risque assumé de cette direction : quatre directions sans risque n'en font qu'une. */
    risk: z.string().min(1),
  })
  .strict();
export type CoverDirection = z.output<typeof coverDirectionSchema>;

/**
 * Texte du panneau arrière (docs/11 §4.2 non-fiction, §4.3 fiction). Budget dur : 150 mots
 * une fois la zone du code-barres retirée — c'est une contrainte physique, pas éditoriale.
 */
export const backCoverCopySchema = z
  .object({
    category: z.string().min(1),
    /** Obligatoire : « un panneau arrière muet ne part pas en fabrication » (invariant 4). */
    hook: z.string().min(1),
    /** Non-fiction : 3 à 5 bénéfices, verbes d'action. Vide en fiction. */
    bullets: z.array(z.string().min(1)).max(5).default([]),
    pitch: z.string().min(1),
    /** Fiction : « pour les lecteurs de… » (docs/11 §4.3). */
    comparables: z.string().optional(),
    proof: z
      .object({
        quote: z.string().min(1),
        attribution: z.string().min(1),
      })
      .strict(),
    bio: z.string().min(1),
    footer: z.string().min(1),
    /** Compte ANNONCÉ par le modèle — le compte réel est recalculé ci-dessous. */
    wordCount: z.number().int().finite().nonnegative(),
  })
  .strict();
export type BackCoverCopy = z.output<typeof backCoverCopySchema>;

/** Budget de mots du panneau arrière (docs/11 §4.2). */
export const BACK_COVER_WORD_BUDGET = 150;

/** Compte de mots réel du panneau arrière, tout bloc de texte confondu. */
export function countBackCoverWords(copy: BackCoverCopy): number {
  const parts = [
    copy.category,
    copy.hook,
    ...copy.bullets,
    copy.pitch,
    copy.comparables ?? "",
    copy.proof.quote,
    copy.proof.attribution,
    copy.bio,
    copy.footer,
  ];
  return parts.join(" ").trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Tolérance des comparaisons géométriques, en millimètres — UN MICRON.
 *
 * TUÉ EN PRODUCTION LE 2026-08-12. Le modèle pose le titre de face avant sur toute la
 * largeur utile : `xMm: 165.02, widthMm: 139.69`, dans une surface sûre qui va de 9,53 à
 * 9,53 + 295,18. Les deux bords valent 304,71 mm pour un imprimeur. En double :
 *
 *     9.53  + 295.18 = 304.70999999999997954
 *     165.02 + 139.69 = 304.71000000000003638
 *
 * Le bloc « sortait » donc de la surface sûre de 5,68 × 10⁻¹⁴ mm — cinquante-sept
 * femtomètres, moins qu'un noyau atomique. **Huit réponses d'Opus complètes et justes ont
 * été rejetées d'affilée**, une cinquantaine de minutes, sur une étape que tout livre
 * traverse. Le modèle a cherché la faute là où elle ne pouvait pas être : il a reculé le
 * titre, changé la géométrie, inventé des `kind` — sans jamais pouvoir gagner.
 *
 * Un micron est mille fois plus fin que le centième de millimètre où vit cette géométrie,
 * donc invisible à l'impression ; et des dizaines de millions de fois plus grand que
 * l'erreur de représentation binaire, donc suffisant. La marge de sécurité KDP, elle,
 * reste tenue au dixième de millimètre près.
 */
export const GEOMETRY_TOLERANCE_MM = 1e-6;

/** Un point typographique en millimètres. */
export const PT_TO_MM = 25.4 / 72;

/**
 * Le corps le plus petit qu'on accepte d'imprimer, en points.
 *
 * J11 a relevé des blocs « sous le plancher de 8 pt de la charte » à taille réelle
 * (2026-08-11) : un texte de quatrième qui ne se lit pas en librairie ne sert à rien.
 */
export const CORPS_PLANCHER_PT = 9;

/**
 * Hauteur du jambage supérieur et profondeur du jambage inférieur, en part de corps — les
 * valeurs d'une serif de labeur. Elles bornent la bande d'encre autour d'une ligne de base.
 */
export const ASCENDANTE_EM = 0.78;
export const DESCENDANTE_EM = 0.24;

/** L'épaisseur d'encre qu'occupe UNE ligne, corps compris. */
export function epaisseurLigneMm(corpsPt: number): number {
  return corpsPt * PT_TO_MM * (ASCENDANTE_EM + DESCENDANTE_EM);
}

/**
 * LE DOS PEUT-IL PORTER UN TEXTE LISIBLE ? (D-156)
 *
 * `spineTextAllowed` répond à une AUTRE question — celle de KDP : « ce livre a-t-il plus de
 * 79 pages ? ». Franchir ce seuil donne le DROIT d'écrire sur le dos, jamais la PLACE. Sur
 * un livre de 92 pages, le dos fait 5,3 mm : les deux marges de sécurité KDP en prennent
 * 3,18, et il reste 2,1 mm pour une ligne de 9 pt qui en demande 3,24. La bascule est à
 * 113 pages.
 *
 * ELLE VIT DANS `shared`, ET C'EST LE POINT. Le schéma d'I6 et les invariants de fabrication
 * appliquent la même règle en deux endroits : les laisser diverger est exactement ce qui a
 * produit D-155, où la tolérance d'arrondi existait d'un côté et pas de l'autre. `visuals`
 * importe donc celle-ci au lieu d'en tenir une copie.
 */
export function dosPeutPorterDuTexte(geometry: {
  spineMm: number;
  spineSafetyMm: number;
  spineTextAllowed: boolean;
}): boolean {
  if (!geometry.spineTextAllowed) return false;
  return geometry.spineMm - 2 * geometry.spineSafetyMm >= epaisseurLigneMm(CORPS_PLANCHER_PT);
}

/**
 * Vrai si deux rectangles se recouvrent VRAIMENT — se toucher bord à bord n'est pas un
 * recouvrement.
 *
 * La tolérance joue ici dans le sens sévère, l'inverse de `rectContains` : un bloc posé
 * juste au-dessus de la zone du code-barres la touche sans l'occuper, et la même erreur
 * d'arrondi le ferait passer pour un empiètement — donc pour un échec de fabrication.
 */
export function rectsOverlap(a: RectMm, b: RectMm): boolean {
  return (
    a.xMm < b.xMm + b.widthMm - GEOMETRY_TOLERANCE_MM &&
    b.xMm < a.xMm + a.widthMm - GEOMETRY_TOLERANCE_MM &&
    a.yMm < b.yMm + b.heightMm - GEOMETRY_TOLERANCE_MM &&
    b.yMm < a.yMm + a.heightMm - GEOMETRY_TOLERANCE_MM
  );
}

/** Vrai si `inner` tient dans `outer`, au micron près ({@link GEOMETRY_TOLERANCE_MM}). */
export function rectContains(outer: RectMm, inner: RectMm): boolean {
  return (
    inner.xMm >= outer.xMm - GEOMETRY_TOLERANCE_MM &&
    inner.yMm >= outer.yMm - GEOMETRY_TOLERANCE_MM &&
    inner.xMm + inner.widthMm <= outer.xMm + outer.widthMm + GEOMETRY_TOLERANCE_MM &&
    inner.yMm + inner.heightMm <= outer.yMm + outer.heightMm + GEOMETRY_TOLERANCE_MM
  );
}

/**
 * `I6-prompteur-couverture` — quatre directions créatives ET la composition full-wrap qui
 * les porte (docs/11 §3 et §4).
 */
export const coverDirectionsSchema = z
  .object({
    /** Quatre, exactement : « pas 4 variations de la même idée » (annexe 99 F.4). */
    directions: z.array(coverDirectionSchema).length(4),
    /** Nom de la direction recommandée — doit être l'une des quatre. */
    recommended: z.string().min(1),
    recommendationRationale: z.string().min(1),
    geometry: coverGeometrySchema,
    backCover: backCoverCopySchema,
    /** Toutes les couches placées, les trois panneaux confondus. */
    blocks: z.array(coverBlockSchema).min(1),
    /** Texte du dos, s'il est autorisé par le nombre de pages. */
    spineText: z.string().optional(),
    notes: z.string().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const { geometry, blocks } = value;

    // 0. La recommandation désigne une direction qui existe.
    if (!value.directions.some((direction) => direction.name === value.recommended)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["recommended"],
        message: `« ${value.recommended} » ne fait pas partie des quatre directions proposées.`,
      });
    }

    const byLayer = new Map(blocks.map((block) => [block.layer, block]));

    // 1. INVARIANT 1 — zone du code-barres vide. « Violation = échec de fabrication, jamais
    //    un avertissement » (docs/11 §4.4). La couche `back.barcode-safe` EST la zone : elle
    //    doit exister, et elle est la seule autorisée à l'occuper.
    if (!byLayer.has("back.barcode-safe")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["blocks"],
        message:
          "Couche « back.barcode-safe » absente : la zone du code-barres n'est pas réservée.",
      });
    }
    for (const block of blocks) {
      if (block.layer === "back.barcode-safe") continue;
      // Le fond traverse les trois panneaux par construction (docs/11 §3) : il passe sous
      // le code-barres sans le gêner. Seul ce qui porte de l'information est fautif.
      if (block.kind === "image") continue;
      if (rectsOverlap(block.rect, geometry.barcodeZone)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["blocks"],
          message: `La couche « ${block.layer} » empiète sur la zone du code-barres KDP.`,
        });
      }
    }

    // 2. INVARIANT 2 — marge de sécurité : aucun texte à moins de la marge d'un bord de
    //    coupe. La surface sûre est fournie, la vérification est donc un simple confinement.
    for (const block of blocks) {
      if (block.kind !== "text") continue;
      if (!rectContains(geometry.safeArea, block.rect)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["blocks"],
          message: `La couche « ${block.layer} » sort de la surface de sécurité.`,
        });
      }
    }

    // 2 bis. …ni à moins de la marge d'une PLIURE de dos. Un texte de face avant qui déborde
    //        sur le dos se retrouve plié en deux sur le livre imprimé.
    const foldBack = geometry.bleedMm + geometry.pageWidthMm;
    const foldFront = foldBack + geometry.spineMm;
    for (const block of blocks) {
      if (block.kind !== "text") continue;
      const left = block.rect.xMm;
      const right = block.rect.xMm + block.rect.widthMm;
      // Au micron près, comme `rectContains` : ces bornes sont des sommes de décimales
      // (fond perdu + largeur de page + dos + marge) et souffrent du même arrondi binaire.
      // Elle n'a pas mordu sur le format 6×9 du 2026-08-12 — les deux sommes y tombaient
      // sur le même double — mais c'est une coïncidence de gabarit, pas une garantie.
      const t = GEOMETRY_TOLERANCE_MM;
      const dansLePanneau =
        block.panel === "back"
          ? right <= foldBack - geometry.safetyMm + t
          : block.panel === "front"
            ? left >= foldFront + geometry.safetyMm - t
            : left >= foldBack + geometry.spineSafetyMm - t &&
              right <= foldFront - geometry.spineSafetyMm + t;
      if (!dansLePanneau) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["blocks"],
          message: `La couche « ${block.layer} » passe trop près d'une pliure de dos (panneau ${block.panel}).`,
        });
      }
    }

    // 3. INVARIANT 3 — texte de dos présent SI ET SEULEMENT SI le dos peut le PORTER.
    //    Pas « si le seuil KDP est atteint » : le seuil donne le droit, pas la place (D-156).
    const aDuTexteDeDos =
      Boolean(value.spineText?.trim()) ||
      blocks.some((block) => block.panel === "spine" && block.kind === "text");
    const dosPortant = dosPeutPorterDuTexte(geometry);
    if (aDuTexteDeDos !== dosPortant) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["spineText"],
        message: dosPortant
          ? "Le dos est assez épais pour porter du texte, et il est muet."
          : geometry.spineTextAllowed
            ? `Le dos ne fait que ${(geometry.spineMm - 2 * geometry.spineSafetyMm).toFixed(2)} mm ` +
              `entre ses marges de sécurité : aucune ligne au plancher de la charte n'y tient. ` +
              `KDP l'autoriserait, la géométrie non — laissez ce dos muet.`
            : "Le dos est trop mince pour porter du texte : KDP refusera l'impression.",
      });
    }

    // 4. INVARIANT 4 — accroche présente et non vide, jusque dans la couche posée.
    const hook = byLayer.get("back.hook");
    if (!hook || !hook.content?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["blocks"],
        message: "Couche « back.hook » absente ou vide : un panneau arrière muet ne part pas.",
      });
    }

    // 5. INVARIANT 5 — budget de mots. Recalculé, jamais cru sur parole : `wordCount` est
    //    une déclaration du modèle, et un modèle sous-compte volontiers ce qui le gêne.
    const reels = countBackCoverWords(value.backCover);
    if (reels > BACK_COVER_WORD_BUDGET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["backCover"],
        message: `Panneau arrière de ${reels} mots : le budget physique est de ${BACK_COVER_WORD_BUDGET}.`,
      });
    }

    // INVARIANTS 6 (contraste mesuré sous le bloc réellement rendu) et 7 (non-duplication
    // avec la description Amazon et le résumé intérieur) ne sont PAS vérifiables ici : le
    // premier exige le rendu, le second exige les autres textes du livre. Ils restent aux
    // tests de fabrication (docs/11 §4.4, docs/16 §1) et aux auto-vérifications du prompt.
  });
export type CoverDirections = z.output<typeof coverDirectionsSchema>;
