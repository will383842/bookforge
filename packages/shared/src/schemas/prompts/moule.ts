/**
 * Schémas de sortie des gabarits de MOULE (docs/10 §4).
 *
 * Ces douze gabarits ne font PAS partie des 57 : docs/10 §4 est catégorique — « les
 * gabarits de moule sont des `PromptTemplate` supplémentaires de phase `moule`, déclarés
 * par la config du moule qui les possède », et c'est cette phase qui les exclut
 * mécaniquement du référentiel. Leurs schémas vivent néanmoins ici, avec les autres :
 * docs/07 §2 — « les schémas de sortie vivent dans `packages/shared/schemas/prompts/` — un
 * par prompt, testés ».
 *
 * Douze schémas, douze gabarits :
 * `M1-cas-client`, `M2-methode-axion` (moule marque) · `P1-fiche-artefact`,
 * `P2-cas-de-test`, `P3-variantes`, `P4-erreurs-classiques` (moule prompts) ·
 * `K1-fiche-skill`, `K2-scenario-test` (moule skills) · `N1-fiche-idee`,
 * `N2-verif-faisabilite` (moule automatisations) · `X1-exercice`, `X2-corrige` (workbook).
 *
 * Deux règles s'appliquent partout ici, comme dans `ecriture.ts` et `images.ts`, et ne se
 * discutent pas :
 *
 * - `.strict()` — une clé inconnue signale un contrat qui a dérivé ; la supprimer en
 *   silence masque la dérive jusqu'au moment où le livre est faux.
 * - `.finite()` sur TOUT nombre qui n'a ni `.int()` ni `.max()`. `JSON.stringify(Infinity)`
 *   vaut `null` : une valeur infinie ne ferait pas échouer la validation, elle
 *   DISPARAÎTRAIT au passage en base. `.min()`, `.positive()` et `.nonnegative()` laissent
 *   tous passer `Infinity` ; seuls `.int()`, `.max()` et `.finite()` le refusent. Dans cette
 *   famille, les nombres menacés sont des heures de mise en place et des heures gagnées par
 *   mois (`N1`) : un gain « infini » silencieusement effacé rendrait une fiche
 *   d'automatisation vide de sa seule donnée chiffrée.
 *
 * Le fil conducteur de la famille : **un artefact décrit n'est pas un artefact**. Les
 * sorties de `P1`, `P2`, `K1` et `N1` alimentent le Banc d'essai (docs/10 §5, annexe 99 L.3
 * — « un prompt qui n'a pas été exécuté n'existe pas ; un skill qui n'a pas été validé
 * n'existe pas »). Elles portent donc le TEXTE exécutable de l'artefact, ses emplacements à
 * remplir et des critères de réussite portant sur la SORTIE obtenue — pas une description
 * élogieuse de ce que l'artefact ferait.
 */

import { z } from "zod";
import { sourceRefSchema } from "../common";

/* ================================================================== briques communes */

/**
 * Clé d'un artefact, d'un skill, d'une idée ou d'un exercice. Même forme que `figKeySchema`
 * (docs/07, `architecture.ts`) : c'est elle qui relie une fiche à ses cas de test, ses
 * variantes, ses erreurs classiques — et un énoncé à son corrigé. Une clé libre aurait
 * laissé « P1 : Résumé de réunion » d'un côté et « resume-reunion » de l'autre, donc des
 * rattachements introuvables et un livre aux fiches orphelines.
 */
export const artifactKeySchema = z
  .string()
  .min(3)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Clé invalide : minuscules, chiffres et tirets simples uniquement.",
  );

/**
 * Modèles cibles du Banc d'essai (docs/10 §5). La liste est fermée sur les trois
 * `TestRunner` qui existent — `ClaudeRunner` toujours disponible, `OpenAiRunner` et
 * `GeminiRunner` seulement si une clé est fournie. Une cible hors de cette liste
 * désignerait un exécuteur qui n'existe pas : la fiche promettrait un test que rien ne peut
 * lancer, et J16 jugerait sur un périmètre imaginaire.
 *
 * Ce sont des familles d'exécuteurs, jamais des identifiants de modèle : la VERSION testée
 * est relevée par le banc au moment de l'exécution et affichée dans le livre (annexe 99 L.3
 * et L.4), elle ne se code pas en dur dans une fiche qui sera imprimée.
 */
export const modelTargetSchema = z.enum(["claude", "chatgpt", "gemini"]);

/** Durabilité d'un artefact — annexe 99 L.4 : « principes durables vs recettes datées ». */
export const durabilitySchema = z.enum(["durable", "datee"]);

/** Date au format ISO court : c'est la date de test affichée dans le livre (annexe 99 L.3). */
export const isoDaySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date attendue au format AAAA-MM-JJ.");

/** Motif d'un emplacement à remplir dans un artefact copiable : `{{nom}}`. */
const SLOT_PATTERN = /\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g;

/**
 * Emplacements réellement présents dans un texte d'artefact.
 *
 * Exportée parce que le Banc d'essai en a besoin autant que la validation : pour rejouer un
 * prompt, il faut savoir ce qu'il attend qu'on remplace. La même fonction sert donc à
 * refuser une fiche incohérente ici, et à instancier le prompt là-bas — deux
 * implémentations auraient fini par diverger sur un espace dans `{{ nom }}`.
 */
export function extractPromptSlots(text: string): string[] {
  const found = new Set<string>();
  SLOT_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SLOT_PATTERN.exec(text)) !== null) {
    if (match[1]) found.add(match[1]);
  }
  return [...found];
}

/** Un emplacement déclaré : nom, rôle, et une valeur d'exemple qui le rend instanciable. */
export const promptSlotSchema = z
  .object({
    name: z
      .string()
      .regex(/^[a-zA-Z][a-zA-Z0-9_]*$/, "Nom d'emplacement : lettres, chiffres, souligné."),
    /** Ce que le lecteur doit y mettre — une consigne, pas une paraphrase du nom. */
    description: z.string().min(1),
    /**
     * Une valeur d'exemple RÉELLE. Sans elle, le lecteur doit deviner le format attendu et
     * le Banc d'essai n'a rien à injecter : le prompt devient une figure de style.
     */
    example: z.string().min(1),
    required: z.boolean().default(true),
  })
  .strict();
export type PromptSlot = z.output<typeof promptSlotSchema>;

/**
 * Vérifie qu'un texte d'artefact et ses emplacements déclarés se correspondent exactement.
 * Rend la liste des défauts, en français, prête à être remontée par `superRefine`.
 *
 * C'est LA condition mécanique du « réellement rejouable » : un `{{ton}}` employé mais non
 * déclaré part au modèle tel quel (le lecteur croira à une balise magique) ; un emplacement
 * déclaré mais jamais employé fait remplir au lecteur un champ qui ne sert à rien.
 */
function slotMismatches(text: string, slots: readonly PromptSlot[]): string[] {
  const used = new Set(extractPromptSlots(text));
  const declared = new Set(slots.map((slot) => slot.name));
  const problemes: string[] = [];
  for (const name of used) {
    if (!declared.has(name)) problemes.push(`« {{${name}}} » est employé mais non déclaré.`);
  }
  for (const name of declared) {
    if (!used.has(name))
      problemes.push(`« ${name} » est déclaré mais n'apparaît pas dans le texte.`);
  }
  return problemes;
}

/** Vrai si `needle` apparaît comme MOT dans `text` (pas à l'intérieur d'un autre mot). */
function containsWord(text: string, needle: string): boolean {
  const echappe = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^\\p{L}])${echappe}(?:[^\\p{L}]|$)`, "iu").test(text);
}

/**
 * Superlatifs de marque bannis (docs/09 §6 bis, R6 règle 7 : « aucun superlatif, aucun
 * leader, aucun n°1 — la page qui se proclame référence prouve exactement l'inverse »).
 *
 * Le contrôle est ici et pas seulement dans le texte du prompt : une consigne demandée
 * poliment au modèle est respectée la plupart du temps, ce qui est précisément le pire des
 * régimes — le jour où elle ne l'est pas, rien ne le signale et le superlatif part imprimé.
 */
const BRAND_SUPERLATIVES = [
  "leader",
  "n°1",
  "numéro 1",
  "révolutionnaire",
  "incontournable",
  "référence mondiale",
  "meilleur du marché",
  "inégalé",
] as const;

function brandSuperlativesIn(text: string): string[] {
  return BRAND_SUPERLATIVES.filter((mot) => containsWord(text, mot));
}

/* ======================================================= M1 — fiche de cas client */

/**
 * Nature d'un identifiant retiré du cas. Une énumération fermée, pas du texte libre :
 * « j'ai anonymisé » n'est pas une information, « j'ai retiré le nom, la ville et les
 * chiffres exacts » en est une, et elle se relit.
 */
export const removedIdentifierSchema = z.enum([
  "nom-du-client",
  "nom-des-personnes",
  "ville-ou-adresse",
  "secteur-trop-etroit",
  "chiffres-exacts",
  "dates-precises",
  "produits-ou-marques",
  "identifiants-administratifs",
]);

/**
 * Taille de l'organisation, en TRANCHES et jamais en effectif exact.
 *
 * C'est le cœur de l'anonymisation vérifiable : « 43 salariés, secteur du négoce de vin,
 * région bordelaise » ne désigne qu'une poignée d'entreprises et le client se reconnaîtra —
 * ses concurrents aussi. Une tranche ne se re-croise pas. Le schéma ne peut pas empêcher un
 * modèle d'écrire « quarante-trois » en toutes lettres dans un paragraphe ; il peut en
 * revanche ne lui offrir AUCUN champ où déposer un effectif exact, et c'est ce qu'il fait.
 */
export const sizeBucketSchema = z.enum([
  "tpe-1-9",
  "pme-10-49",
  "pme-50-249",
  "eti-250-4999",
  "grand-compte-5000-et-plus",
  "non-precise",
]);

/** Granularité géographique autorisée : jamais plus fin qu'un pays ou une zone. */
export const geographySchema = z.enum(["france", "europe", "international", "non-precise"]);

/** Identité maquillée du client — que des champs à granularité bornée. */
export const anonymisedClientSchema = z
  .object({
    /** Le substitut imprimé : « un cabinet d'expertise comptable », jamais un nom. */
    label: z.string().min(1),
    sector: z.string().min(1),
    sizeBucket: sizeBucketSchema,
    geography: geographySchema,
    /** Année seule, ou « non-precise » : un mois plus une année re-identifie. */
    period: z
      .string()
      .regex(/^(?:\d{4}|non-precise)$/, "Année sur quatre chiffres, ou « non-precise »."),
  })
  .strict();

/**
 * Le dossier d'anonymisation. Il ne demande pas au modèle de PROMETTRE qu'il a anonymisé :
 * il lui demande de dire QUOI il a retiré, à quel risque résiduel il estime le cas, et — si
 * un nom est publié — de produire la phrase du corpus qui l'y autorise. Publier un nom dans
 * un livre imprimé est irréversible (R6 règle 5) ; une autorisation que le modèle s'accorde
 * à lui-même n'est pas une autorisation.
 */
export const anonymisationAuditSchema = z
  .object({
    level: z.enum(["anonymise", "nom-autorise"]),
    removedIdentifiers: z.array(removedIdentifierSchema).min(1),
    /** Citation VERBATIM du corpus autorisant la publication du nom. */
    authorisationQuote: z.string().min(1).optional(),
    /** Noms réellement publiés — vide par défaut, et vide tout court si `anonymise`. */
    disclosedNames: z.array(z.string().min(1)).default([]),
    reidentificationRisk: z.enum(["faible", "moyen", "eleve"]),
    /** Pourquoi ce risque : le raisonnement est ce qu'un relecteur peut contredire. */
    riskRationale: z.string().min(1),
  })
  .strict();
export type AnonymisationAudit = z.output<typeof anonymisationAuditSchema>;

/** Un résultat chiffré du cas, tel que le corpus le formule — jamais arrondi vers le haut. */
export const caseFigureSchema = z
  .object({
    label: z.string().min(1),
    /** `.finite()` : un résultat infini sérialisé en `null` effacerait la seule preuve. */
    value: z.number().finite(),
    unit: z.string().min(1),
    /** La formulation exacte du corpus dont ce chiffre est tiré (R6 règle 4). */
    corpusQuote: z.string().min(1),
  })
  .strict();

/**
 * Fuites de contact — les motifs qui, seuls, suffisent à identifier une organisation quelle
 * que soit la prudence du reste du texte.
 *
 * Ce contrôle porte UNIQUEMENT sur les champs qui seront IMPRIMÉS. `authorisationQuote` et
 * `disclosedNames` en sont exclus à dessein : la citation du corpus nomme forcément le
 * client — c'est tout son objet — et elle reste en base comme justificatif, elle n'entre pas
 * dans le livre.
 */
const LEAK_PATTERNS: readonly { readonly kind: string; readonly pattern: RegExp }[] = [
  { kind: "adresse électronique", pattern: /[\w.+-]+@[\w-]+\.[a-z]{2,}/i },
  { kind: "numéro de téléphone international", pattern: /\+\d{1,3}[\s.-]?\d(?:[\s.-]?\d{2}){4}/ },
  { kind: "numéro de téléphone", pattern: /(?:^|[^\d])0\d(?:[\s.-]?\d{2}){4}(?![\d])/ },
  {
    kind: "adresse web",
    pattern: /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]{2,}\.(?:fr|com|net|org|io|eu|ai)\b/i,
  },
  { kind: "numéro SIREN ou SIRET", pattern: /\b\d{9}(?:\d{5})?\b/ },
  { kind: "numéro de TVA intracommunautaire", pattern: /\bFR\s?[0-9A-Z]{2}\s?\d{9}\b/i },
  { kind: "code postal suivi d'une commune", pattern: /\b\d{5}\s+\p{Lu}[\p{L}-]+/u },
];

/** `M1-cas-client` — la fiche de cas client anonymisé du moule marque (docs/10 §1 et §4). */
export const clientCaseCardSchema = z
  .object({
    caseKey: artifactKeySchema,
    title: z.string().min(1),
    client: anonymisedClientSchema,
    /** La situation de départ, telle que le corpus la décrit. */
    situation: z.string().min(1),
    problem: z.string().min(1),
    intervention: z.string().min(1),
    result: z.string().min(1),
    figures: z.array(caseFigureSchema).default([]),
    /** Étapes de la méthode maison mobilisées : c'est le fil rouge du livre de marque. */
    methodSteps: z.array(z.string().min(1)).min(1),
    /** Ce que le lecteur peut en retirer pour LUI — sinon le cas est une vitrine. */
    transferable: z.string().min(1),
    /** Ce qui ne se transpose pas : un cas sans limite n'est pas un cas, c'est une réclame. */
    limits: z.array(z.string().min(1)).min(1),
    anonymisation: anonymisationAuditSchema,
    /** Ce que le corpus ne dit pas et qu'il a fallu taire plutôt que combler (R6 règle 2). */
    gaps: z.array(z.string().min(1)).default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    // 1. Aucune fuite de contact dans ce qui sera imprimé. C'est ce qui rend
    //    l'anonymisation VÉRIFIABLE plutôt que demandée poliment dans le texte du prompt.
    const imprime: readonly (readonly [string, string])[] = [
      ["title", value.title],
      ["client.label", value.client.label],
      ["client.sector", value.client.sector],
      ["situation", value.situation],
      ["problem", value.problem],
      ["intervention", value.intervention],
      ["result", value.result],
      ["transferable", value.transferable],
      ...value.limits.map((texte, i): readonly [string, string] => [`limits.${i}`, texte]),
      ...value.methodSteps.map((texte, i): readonly [string, string] => [
        `methodSteps.${i}`,
        texte,
      ]),
      ...value.figures.map((figure, i): readonly [string, string] => [
        `figures.${i}.label`,
        figure.label,
      ]),
    ];
    for (const [champ, texte] of imprime) {
      for (const { kind, pattern } of LEAK_PATTERNS) {
        if (pattern.test(texte)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: champ.split("."),
            message: `Identifiant direct détecté (${kind}) : le cas n'est pas anonymisé.`,
          });
        }
      }
      // 2. Aucun superlatif de marque : le cas client est la surface la plus tentante.
      const superlatifs = brandSuperlativesIn(texte);
      if (superlatifs.length > 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: champ.split("."),
          message: `Superlatif de marque interdit : ${superlatifs.join(", ")}.`,
        });
      }
    }

    // 3. Publier un nom exige une autorisation CITÉE du corpus, et pas l'inverse.
    const { anonymisation } = value;
    if (anonymisation.level === "nom-autorise") {
      if (!anonymisation.authorisationQuote?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["anonymisation", "authorisationQuote"],
          message:
            "Nom publié sans citation du corpus l'autorisant : une autorisation que le modèle s'accorde n'en est pas une.",
        });
      }
      if (anonymisation.disclosedNames.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["anonymisation", "disclosedNames"],
          message: "Niveau « nom-autorise » sans aucun nom publié : le niveau est faux.",
        });
      }
    } else {
      if (anonymisation.disclosedNames.length > 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["anonymisation", "disclosedNames"],
          message: "Cas déclaré anonymisé qui publie pourtant des noms.",
        });
      }
      if (anonymisation.authorisationQuote !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["anonymisation", "authorisationQuote"],
          message: "Autorisation de publication sur un cas anonymisé : les deux se contredisent.",
        });
      }
      if (!anonymisation.removedIdentifiers.includes("nom-du-client")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["anonymisation", "removedIdentifiers"],
          message: "Cas anonymisé dont le nom du client n'est pas déclaré retiré.",
        });
      }
    }

    // 4. Un risque de ré-identification élevé n'est pas une nuance à publier : c'est un
    //    refus. Le cas se re-généralise (tranche plus large, secteur plus vague) ou il sort.
    if (anonymisation.reidentificationRisk === "eleve") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["anonymisation", "reidentificationRisk"],
        message:
          "Risque de ré-identification élevé : élargis la tranche, le secteur ou la période avant de publier.",
      });
    }
  });
export type ClientCaseCard = z.output<typeof clientCaseCardSchema>;

/* ==================================================== M2 — rappel de méthode */

/**
 * Budget de mots de l'encadré de rappel. Même logique que `BACK_COVER_WORD_BUDGET` : c'est
 * une contrainte de PAGE, pas une intention éditoriale. Un rappel de méthode qui revient à
 * chaque chapitre et qui fait vingt lignes cesse d'être un repère et devient un péage.
 */
export const METHOD_RECALL_WORD_BUDGET = 90;

/** Compte de mots réel d'un texte — jamais celui que le modèle annonce. */
function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** `M2-methode-axion` — l'encadré « où en sommes-nous dans la méthode » (docs/10 §4). */
export const methodStepRecallSchema = z
  .object({
    methodName: z.string().min(1),
    /** Rang de l'étape dans la méthode : c'est lui qui situe le lecteur. */
    stepOrder: z.number().int().min(1).max(20),
    stepName: z.string().min(1),
    /** Position du chapitre où l'encadré est posé. */
    chapterPosition: z.number().int().min(1),
    /** Le texte de l'encadré, tel qu'il sera imprimé. */
    recallText: z.string().min(1),
    /** Compte ANNONCÉ par le modèle — le compte réel est recalculé ci-dessous. */
    wordCount: z.number().int().finite().nonnegative(),
    /** Ce que le lecteur a déjà fait en arrivant ici : le rappel sert à ça. */
    whereWeAre: z.string().min(1),
    /** Le livrable concret de l'étape (R6 règle 3 : une étape sans livrable est un slogan). */
    deliverable: z.string().min(1),
    /** L'étape suivante et sa question ouverte — absente si c'est la dernière. */
    whatComesNext: z.string().min(1).optional(),
    isLastStep: z.boolean(),
  })
  .strict()
  .superRefine((value, ctx) => {
    // 1. Le budget porte sur le compte RÉEL : un modèle sous-compte volontiers ce qui le gêne.
    const reels = countWords(value.recallText);
    if (reels > METHOD_RECALL_WORD_BUDGET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["recallText"],
        message: `Encadré de ${reels} mots : le budget de page est de ${METHOD_RECALL_WORD_BUDGET}.`,
      });
    }

    // 2. Une méthode se déroule : dire « et ensuite » est la moitié de l'intérêt du rappel.
    //    La dernière étape, elle, ne promet plus rien — sinon le livre s'ouvre sur du vide.
    if (value.isLastStep && value.whatComesNext !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["whatComesNext"],
        message: "Dernière étape annonçant une suite : la méthode promettrait ce qu'elle n'a pas.",
      });
    }
    if (!value.isLastStep && !value.whatComesNext?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["whatComesNext"],
        message: "Étape intermédiaire sans suite annoncée : le lecteur reste sans repère.",
      });
    }

    // 3. Aucun superlatif de marque dans un encadré qui revient à chaque chapitre : c'est la
    //    répétition qui transforme une formule tolérable en matraquage publicitaire.
    for (const [champ, texte] of [
      ["recallText", value.recallText],
      ["whereWeAre", value.whereWeAre],
      ["deliverable", value.deliverable],
    ] as const) {
      const superlatifs = brandSuperlativesIn(texte);
      if (superlatifs.length > 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [champ],
          message: `Superlatif de marque interdit : ${superlatifs.join(", ")}.`,
        });
      }
    }
  });
export type MethodStepRecall = z.output<typeof methodStepRecallSchema>;

/* ================================================== P1 — fiche d'artefact prompt */

/**
 * Identifiants de modèle VERSIONNÉS, interdits dans le texte d'un artefact imprimé.
 *
 * Deux raisons qui vont dans le même sens. D'abord annexe 99 L.4 : « un livre de prompts
 * 2026 peut être obsolète en 2027 » — un prompt qui s'ouvre sur « tu es <modèle> <version> »
 * périme le jour de la sortie suivante, alors que le prompt lui-même reste bon. Ensuite
 * docs/05 §3 : la résolution de modèle a UN point de vérité, la passerelle ; la version
 * réellement testée est relevée par le Banc d'essai et affichée à côté de la fiche, elle ne
 * se fige pas dans le corps du texte.
 */
const HARDCODED_MODEL_PATTERN = /\b(?:claude|gpt|chatgpt|gemini|llama|mistral)[\s-]?\d/i;

/** Un critère de réussite : il porte sur la SORTIE obtenue, jamais sur le prompt. */
export const successCriterionSchema = z
  .object({
    id: z.string().min(1),
    /** Formulé comme une assertion vraie ou fausse, pas comme un souhait. */
    statement: z.string().min(1),
    /** Qui peut trancher : un contrôle de code, ou un œil humain (docs/10 §5). */
    checkedBy: z.enum(["automatique", "juge", "humain"]),
  })
  .strict();
export type SuccessCriterion = z.output<typeof successCriterionSchema>;

/**
 * `P1-fiche-artefact` — la fiche complète d'un prompt (annexe 99 L.3, point 5 : « objectif,
 * prompt copiable, variables à remplacer, exemple réel d'entrée/sortie, variantes, erreurs
 * classiques »).
 *
 * DÉCISION EXPLICITE : cette fiche n'a AUCUN champ d'exemple de sortie. L.3 point 4 est sans
 * ambiguïté — « les sorties d'exemple montrées dans le livre sont de VRAIES sorties, pas des
 * sorties inventées ». Offrir ici un champ `sampleOutput` reviendrait à demander au modèle
 * qui rédige la fiche de fabriquer la preuve que le Banc d'essai est censé produire, et rien
 * ne distinguerait ensuite la sortie réelle de la sortie plausible. L'exemple d'entrée vit
 * dans `P2` (les cas de test), l'exemple de sortie vient de `ArtifactTest.output` après
 * exécution réelle, et de nulle part ailleurs.
 */
export const promptArtifactCardSchema = z
  .object({
    artifactKey: artifactKeySchema,
    title: z.string().min(1),
    /** Ce que le prompt fait, en une phrase — le lecteur choisit sur cette ligne. */
    objective: z.string().min(1),
    /** Le cas d'usage du catalogue auquel cette fiche répond (docs/10 §4). */
    useCase: z.string().min(1),
    /** Quand NE PAS l'utiliser : un catalogue sans contre-indications se retourne. */
    notFor: z.array(z.string().min(1)).min(1),
    /**
     * Le prompt lui-même, copiable tel quel. `.min(120)` : en dessous, ce n'est pas un
     * artefact d'ingénierie de prompt (rôle, contexte, contraintes, format de sortie —
     * annexe 99 L.3 point 1), c'est une phrase que le lecteur aurait écrite seul.
     */
    promptText: z.string().min(120),
    slots: z.array(promptSlotSchema).min(1),
    /** Le format de sortie attendu, en clair : c'est ce que les critères vont contrôler. */
    outputContract: z.string().min(1),
    /** Au moins deux critères : un critère unique se satisfait par hasard. */
    successCriteria: z.array(successCriterionSchema).min(2),
    modelTargets: z.array(modelTargetSchema).min(1),
    durability: durabilitySchema,
    /** Ce que le prompt ne garantit pas — la limite assumée et affichée (annexe 99 L.3). */
    limits: z.array(z.string().min(1)).min(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    // 1. Le prompt et ses emplacements se correspondent, sinon il n'est pas instanciable.
    for (const probleme of slotMismatches(value.promptText, value.slots)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["slots"], message: probleme });
    }

    // 2. Noms d'emplacements uniques : deux `{{ton}}` de sens différents rendraient
    //    l'injection ambiguë au Banc d'essai comme sous les doigts du lecteur.
    const vus = new Set<string>();
    for (const slot of value.slots) {
      if (vus.has(slot.name)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["slots"],
          message: `Emplacement « ${slot.name} » déclaré deux fois.`,
        });
      }
      vus.add(slot.name);
    }

    // 3. Identifiants de critères uniques : P2 et J16 s'y réfèrent par identifiant.
    const idsVus = new Set<string>();
    for (const critere of value.successCriteria) {
      if (idsVus.has(critere.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["successCriteria"],
          message: `Critère « ${critere.id} » déclaré deux fois.`,
        });
      }
      idsVus.add(critere.id);
    }

    // 4. Aucun identifiant de modèle versionné dans le texte imprimé (cf. le motif ci-dessus).
    if (HARDCODED_MODEL_PATTERN.test(value.promptText)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["promptText"],
        message:
          "Identifiant de modèle versionné dans le prompt : il périmerait le livre à la sortie suivante. Les cibles vivent dans modelTargets.",
      });
    }
  });
export type PromptArtifactCard = z.output<typeof promptArtifactCardSchema>;

/* ======================================================== P2 — cas de test */

/**
 * Nature d'un cas d'entrée. `nominal` seul ne prouve rien : un prompt qui marche sur son cas
 * idéal est le comportement par défaut, pas un résultat. Le contrôle plus bas exige donc au
 * moins un cas qui ne soit pas nominal.
 */
export const testCaseKindSchema = z.enum(["nominal", "limite", "adversarial"]);

/** Un cas d'entrée réellement exécutable par le Banc d'essai. */
export const artifactTestCaseSchema = z
  .object({
    caseId: z.string().min(1),
    kind: testCaseKindSchema,
    /** Ce que ce cas cherche à mettre en défaut — sinon c'est une répétition du précédent. */
    intent: z.string().min(1),
    /**
     * Valeur concrète pour CHAQUE emplacement de la fiche. C'est ce qui sépare un cas de
     * test d'un exemple : le banc injecte ces valeurs telles quelles et exécute. Un `record`
     * ne peut pas être `.strict()` — c'est une table ouverte par nature ; le contrôle de
     * complétude se fait contre les emplacements de `P1`, par `missingSlotValues`.
     */
    slotValues: z.record(z.string().min(1)),
    /** Le comportement attendu, décrit assez précisément pour être contredit. */
    expectedBehaviour: z.string().min(1),
    /** Les critères de la fiche que ce cas met à l'épreuve, par identifiant. */
    criteriaChecked: z.array(z.string().min(1)).min(1),
    modelTargets: z.array(modelTargetSchema).min(1),
  })
  .strict();
export type ArtifactTestCase = z.output<typeof artifactTestCaseSchema>;

/**
 * `P2-cas-de-test` — les 2 à 3 cas d'entrée du Banc d'essai (annexe 99 L.3, point 2 :
 * « réellement exécuté […] sur 2-3 cas d'entrée différents »).
 */
export const artifactTestPlanSchema = z
  .object({
    /** Rattachement à la fiche `P1` : sans lui, les cas sont orphelins. */
    artifactKey: artifactKeySchema,
    cases: z.array(artifactTestCaseSchema).min(2).max(5),
    /** Ce que ce jeu de cas NE couvre pas : le périmètre réellement testé (docs/10 §5). */
    outOfScope: z.array(z.string().min(1)).min(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    const vus = new Set<string>();
    for (const cas of value.cases) {
      if (vus.has(cas.caseId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["cases"],
          message: `Cas « ${cas.caseId} » déclaré deux fois.`,
        });
      }
      vus.add(cas.caseId);

      if (Object.keys(cas.slotValues).length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["cases"],
          message: `Cas « ${cas.caseId} » sans aucune valeur d'emplacement : il n'est pas exécutable.`,
        });
      }
    }

    // Un jeu de cas entièrement nominal ne mesure rien : il confirme.
    if (!value.cases.some((cas) => cas.kind !== "nominal")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cases"],
        message:
          "Tous les cas sont nominaux : un prompt qui réussit son cas idéal n'a rien prouvé.",
      });
    }
  });
export type ArtifactTestPlan = z.output<typeof artifactTestPlanSchema>;

/**
 * Emplacements de la fiche qu'un cas de test ne remplit pas.
 *
 * Le contrôle ne peut pas vivre dans `artifactTestPlanSchema` : le plan de test ne connaît
 * pas la fiche. Il est donc exporté, et c'est le Banc d'essai (comme les tests de docs/16)
 * qui le passe avant d'exécuter — un cas incomplet partirait sinon au modèle avec un
 * `{{ton}}` littéral dans le prompt, et la sortie obtenue serait jugée pour de bon.
 */
export function missingSlotValues(card: PromptArtifactCard, testCase: ArtifactTestCase): string[] {
  return card.slots
    .filter((slot) => slot.required && !(slot.name in testCase.slotValues))
    .map((slot) => slot.name);
}

/* ========================================================= P3 — variantes */

/** Une variante du prompt : autonome, donc testable comme la fiche mère. */
export const promptVariantSchema = z
  .object({
    variantKey: artifactKeySchema,
    label: z.string().min(1),
    /** Dans quelle situation elle bat la version de base — sinon elle n'a pas lieu d'être. */
    whenToUse: z.string().min(1),
    /** Ce qu'elle change, en une phrase : le lecteur doit voir le levier. */
    difference: z.string().min(1),
    /** Ce qu'elle coûte en échange. Une variante sans contrepartie remplacerait la base. */
    tradeoff: z.string().min(1),
    /**
     * Le texte complet de la variante, pas un diff. Une variante décrite comme
     * « le même prompt mais plus court » n'est ni copiable ni testable, donc absente du
     * livre au sens de L.3.
     */
    promptText: z.string().min(120),
    slots: z.array(promptSlotSchema).min(1),
  })
  .strict();
export type PromptVariant = z.output<typeof promptVariantSchema>;

/** `P3-variantes` — les variantes d'un prompt du catalogue (docs/10 §4). */
export const promptVariantsSchema = z
  .object({
    artifactKey: artifactKeySchema,
    /** Deux au minimum : une « variante » unique est une hésitation, pas un choix. */
    variants: z.array(promptVariantSchema).min(2).max(5),
  })
  .strict()
  .superRefine((value, ctx) => {
    const cles = new Set<string>();
    const textes = new Set<string>();
    for (const variante of value.variants) {
      if (cles.has(variante.variantKey)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["variants"],
          message: `Variante « ${variante.variantKey} » déclarée deux fois.`,
        });
      }
      cles.add(variante.variantKey);

      // Deux variantes au texte identique gonflent le livre sans rien ajouter — et le
      // Banc d'essai paierait deux fois la même exécution.
      const empreinte = variante.promptText.replace(/\s+/g, " ").trim();
      if (textes.has(empreinte)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["variants"],
          message: `La variante « ${variante.variantKey} » a le même texte qu'une autre.`,
        });
      }
      textes.add(empreinte);

      for (const probleme of slotMismatches(variante.promptText, variante.slots)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["variants"],
          message: `${variante.variantKey} : ${probleme}`,
        });
      }

      if (HARDCODED_MODEL_PATTERN.test(variante.promptText)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["variants"],
          message: `${variante.variantKey} : identifiant de modèle versionné dans le texte imprimé.`,
        });
      }
    }
  });
export type PromptVariants = z.output<typeof promptVariantsSchema>;

/* ================================================= P4 — erreurs classiques */

/**
 * Une erreur classique. Le triplet symptôme / cause / correction est imposé : une « erreur »
 * réduite à un conseil (« soyez précis ») ne se reconnaît pas quand on la commet, et c'est
 * précisément à ce moment-là que le lecteur ouvre cette page.
 */
export const promptPitfallSchema = z
  .object({
    id: z.string().min(1),
    /** Ce que le lecteur OBSERVE — pas ce qu'il a mal fait, ce qu'il voit arriver. */
    symptom: z.string().min(1),
    cause: z.string().min(1),
    /** Le geste fautif, tel qu'on l'écrit vraiment. */
    wrongExample: z.string().min(1),
    /** Le même geste corrigé : la paire avant/après vaut mieux que dix adjectifs. */
    fixedExample: z.string().min(1),
    fix: z.string().min(1),
    severity: z.enum(["mineure", "importante", "bloquante"]),
  })
  .strict();
export type PromptPitfall = z.output<typeof promptPitfallSchema>;

/** `P4-erreurs-classiques` — les erreurs classiques d'un prompt du catalogue (docs/10 §4). */
export const promptPitfallsSchema = z
  .object({
    artifactKey: artifactKeySchema,
    /** Trois au minimum : en dessous, la page est un remplissage. */
    pitfalls: z.array(promptPitfallSchema).min(3).max(8),
  })
  .strict()
  .superRefine((value, ctx) => {
    const ids = new Set<string>();
    for (const erreur of value.pitfalls) {
      if (ids.has(erreur.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["pitfalls"],
          message: `Erreur « ${erreur.id} » déclarée deux fois.`,
        });
      }
      ids.add(erreur.id);

      // Un avant/après identique est le symptôme d'une erreur inventée pour remplir la page.
      if (erreur.wrongExample.trim() === erreur.fixedExample.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["pitfalls"],
          message: `Erreur « ${erreur.id} » : l'exemple corrigé est identique à l'exemple fautif.`,
        });
      }
    }
  });
export type PromptPitfalls = z.output<typeof promptPitfallsSchema>;

/* ========================================================= K1 — fiche skill */

/**
 * Une étape du skill. `precondition` et `observableResult` sont ce qui répond au test ultime
 * d'annexe 99 L.3 : « un débutant peut-il l'utiliser sans rien deviner ? ». Une étape sans
 * résultat observable est exactement l'étape implicite que le juge de complétude cherche.
 */
export const skillStepSchema = z
  .object({
    order: z.number().int().min(1),
    instruction: z.string().min(1),
    /** Ce qui doit être vrai avant : c'est là que se cachent les prérequis oubliés. */
    precondition: z.string().min(1),
    /** Ce qu'on constate quand l'étape a réussi — sinon on ne sait pas qu'on a réussi. */
    observableResult: z.string().min(1),
  })
  .strict();
export type SkillStep = z.output<typeof skillStepSchema>;

/** Le déclencheur du skill, avec son revers : quand il ne doit PAS se déclencher. */
export const skillTriggerSchema = z
  .object({
    description: z.string().min(1),
    /** Formulations réelles qui doivent le déclencher — deux au minimum. */
    phrasings: z.array(z.string().min(1)).min(2),
    /**
     * Formulations proches qui ne doivent PAS le déclencher. Un skill qui se déclenche tout
     * le temps est plus nuisible qu'un skill absent : il détourne des demandes qu'il ne sait
     * pas traiter, et l'utilisateur n'a aucun moyen de comprendre pourquoi.
     */
    antiTriggers: z.array(z.string().min(1)).min(1),
  })
  .strict();

/** `K1-fiche-skill` — la fiche complète d'un skill (annexe 99 L.3, section skills). */
export const skillCardSchema = z
  .object({
    skillKey: artifactKeySchema,
    name: z.string().min(1),
    purpose: z.string().min(1),
    trigger: skillTriggerSchema,
    /**
     * Le skill COMPLET, copiable et chargeable tel quel. C'est la condition d'existence au
     * sens de L.3 : « le Banc d'essai le CHARGE et lui soumet des scénarios ». Une fiche qui
     * décrit un skill sans le contenir ne peut être ni testée ni utilisée.
     */
    skillText: z.string().min(200),
    prerequisites: z.array(z.string().min(1)).default([]),
    /** Outils ou accès nécessaires : un skill qui suppose un accès non dit échoue en silence. */
    toolsRequired: z.array(z.string().min(1)).default([]),
    steps: z.array(skillStepSchema).min(2),
    edgeCases: z
      .array(
        z
          .object({
            situation: z.string().min(1),
            expectedBehaviour: z.string().min(1),
          })
          .strict(),
      )
      .min(1),
    /** Comment le skill échoue, et comment on le voit : un échec muet ne se corrige pas. */
    failureModes: z.array(z.string().min(1)).min(1),
    successCriteria: z.array(successCriterionSchema).min(2),
    modelTargets: z.array(modelTargetSchema).min(1),
    durability: durabilitySchema,
    limits: z.array(z.string().min(1)).min(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    // 1. Les rangs se suivent à partir de 1, sans trou ni doublon. Un skill dont l'étape 3
    //    manque est le cas type de l'étape implicite : personne ne remarque son absence,
    //    tout le monde bute dessus.
    const attendus = value.steps.map((_, index) => index + 1).join(",");
    const reels = [...value.steps]
      .map((etape) => etape.order)
      .sort((a, b) => a - b)
      .join(",");
    if (attendus !== reels) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["steps"],
        message: `Rangs d'étapes attendus 1..${value.steps.length}, reçus ${reels}.`,
      });
    }

    // 2. Aucune formulation ne peut être à la fois déclencheur et anti-déclencheur : le
    //    skill serait indéterminé, et le scénario de test K2 ne pourrait rien conclure.
    const declencheurs = new Set(value.trigger.phrasings.map((p) => p.trim().toLowerCase()));
    for (const anti of value.trigger.antiTriggers) {
      if (declencheurs.has(anti.trim().toLowerCase())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["trigger", "antiTriggers"],
          message: `« ${anti} » est à la fois déclencheur et anti-déclencheur.`,
        });
      }
    }

    // 3. Même règle de péremption que pour les prompts (annexe 99 L.4).
    if (HARDCODED_MODEL_PATTERN.test(value.skillText)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["skillText"],
        message:
          "Identifiant de modèle versionné dans le skill imprimé : les cibles vivent dans modelTargets.",
      });
    }
  });
export type SkillCard = z.output<typeof skillCardSchema>;

/* ================================================== K2 — scénario de test skill */

/** Un scénario soumis au skill par le Banc d'essai. */
export const skillScenarioSchema = z
  .object({
    scenarioId: z.string().min(1),
    kind: z.enum(["declenchement", "non-declenchement", "execution", "cas-limite"]),
    /** Le message d'entrée RÉEL, tel qu'il sera envoyé — pas sa description. */
    userMessage: z.string().min(1),
    /** L'état du monde au moment du scénario : fichiers présents, accès disponibles… */
    context: z.string().min(1),
    shouldTrigger: z.boolean(),
    /** Les rangs d'étapes du skill que le scénario doit faire exécuter. */
    expectedSteps: z.array(z.number().int().min(1)).default([]),
    /** Ce qu'on vérifie sur la sortie obtenue — au moins une assertion, sinon rien n'est testé. */
    assertions: z.array(z.string().min(1)).min(1),
    modelTargets: z.array(modelTargetSchema).min(1),
  })
  .strict();
export type SkillScenario = z.output<typeof skillScenarioSchema>;

/** `K2-scenario-test` — les scénarios de déclenchement et d'exécution (docs/10 §4). */
export const skillTriggerScenarioSchema = z
  .object({
    skillKey: artifactKeySchema,
    scenarios: z.array(skillScenarioSchema).min(2).max(6),
    outOfScope: z.array(z.string().min(1)).min(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    const ids = new Set<string>();
    for (const scenario of value.scenarios) {
      if (ids.has(scenario.scenarioId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["scenarios"],
          message: `Scénario « ${scenario.scenarioId} » déclaré deux fois.`,
        });
      }
      ids.add(scenario.scenarioId);

      // Le genre et l'attente ne peuvent pas se contredire : c'est le verdict de J16 qui
      // deviendrait ininterprétable.
      if (scenario.kind === "non-declenchement" && scenario.shouldTrigger) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["scenarios"],
          message: `« ${scenario.scenarioId} » : scénario de non-déclenchement qui attend un déclenchement.`,
        });
      }
      if (scenario.kind === "execution" && !scenario.shouldTrigger) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["scenarios"],
          message: `« ${scenario.scenarioId} » : scénario d'exécution qui n'attend aucun déclenchement.`,
        });
      }
      if (scenario.shouldTrigger && scenario.expectedSteps.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["scenarios"],
          message: `« ${scenario.scenarioId} » déclenche le skill sans dire quelles étapes doivent s'exécuter.`,
        });
      }
    }

    // Sans un seul scénario de non-déclenchement, on ne teste jamais le faux positif — le
    // défaut le plus courant et le plus coûteux d'un skill.
    if (!value.scenarios.some((scenario) => !scenario.shouldTrigger)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["scenarios"],
        message:
          "Aucun scénario de non-déclenchement : le faux positif n'est jamais mis à l'épreuve.",
      });
    }
  });
export type SkillTriggerScenarios = z.output<typeof skillTriggerScenarioSchema>;

/* ================================================ N1 — fiche d'idée d'automatisation */

/**
 * Un outil cité par une idée d'automatisation. `attestation` est une `sourceRef` — donc une
 * URL http(s) obligatoire (docs/04, N.1 : « une source sans URL n'est pas une source ») :
 * annexe 99 L.3 exige que « les outils cités existent », vérifié par recherche web au moment
 * de la production. Un outil sans lien vérifiable est un outil plausible, et un livre
 * d'automatisations plein d'outils plausibles est un livre inutilisable.
 *
 * `sourceRefSchema` n'est pas `.strict()` — c'est une brique partagée que cette famille ne
 * redéfinit pas : une seconde définition locale, fût-elle plus sévère, ferait diverger deux
 * validations de la même chose, ce que `figKeySchema` a déjà coûté une fois (cf. `images.ts`).
 */
export const automationToolSchema = z
  .object({
    name: z.string().min(1),
    /** À quoi il sert DANS cette automatisation — pas ce qu'il sait faire en général. */
    role: z.string().min(1),
    pricing: z.enum(["gratuit", "freemium", "payant", "inconnu"]),
    attestation: sourceRefSchema,
  })
  .strict();
export type AutomationTool = z.output<typeof automationToolSchema>;

/**
 * Le gain estimé. Les trois nombres portent `.finite()` sans exception : ce sont les seules
 * données chiffrées de la fiche, et `JSON.stringify(Infinity)` vaut `null` — un gain infini
 * ne ferait pas échouer la validation, il DISPARAÎTRAIT en base et la fiche s'imprimerait
 * sans son chiffre, ou pire, avec un zéro. `.nonnegative()` seul laisse passer `Infinity`.
 */
export const automationGainSchema = z
  .object({
    hoursSavedPerMonth: z.number().finite().nonnegative(),
    /** Sur quoi repose ce chiffre : sans base de calcul, c'est un argument de vente. */
    basis: z.string().min(1),
    confidence: z.enum(["mesure", "estimation", "ordre-de-grandeur"]),
  })
  .strict();

/** `N1-fiche-idee` — problème, solution, outils, gain (docs/10 §4, annexe 99 L.2 et L.3). */
export const automationIdeaCardSchema = z
  .object({
    ideaKey: artifactKeySchema,
    title: z.string().min(1),
    /** Le problème vécu, pas la technologie disponible : on part du symptôme. */
    problem: z.string().min(1),
    /** Comment on reconnaît qu'on a ce problème — c'est le test de pertinence du lecteur. */
    symptoms: z.array(z.string().min(1)).min(1),
    solution: z.string().min(1),
    /**
     * Les étapes de mise en place, assez précises pour être refaites. L.3 : « au moins les
     * automatisations phares sont reproduites en test avant publication » — on ne reproduit
     * pas une intention.
     */
    steps: z.array(z.string().min(1)).min(2),
    tools: z.array(automationToolSchema).min(1),
    difficulty: z.enum(["facile", "moyenne", "avancee"]),
    /** Temps de mise en place, en heures. `.finite()` : cf. `automationGainSchema`. */
    setupHours: z.number().finite().nonnegative(),
    /** Coût récurrent en euros par mois. Un gain sans son coût est un demi-chiffre. */
    monthlyCostEur: z.number().finite().nonnegative(),
    gain: automationGainSchema,
    prerequisites: z.array(z.string().min(1)).default([]),
    /** Ce qui peut mal tourner : au moins un risque, sinon la fiche est une brochure. */
    risks: z.array(z.string().min(1)).min(1),
    /** À qui cette idée ne convient PAS. */
    notForYouIf: z.array(z.string().min(1)).min(1),
    durability: durabilitySchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    // Un gain annoncé sans mesure ni base doit au moins se déclarer comme tel : une
    // estimation présentée avec l'aplomb d'une mesure est le mensonge le plus commun de ce
    // genre de livre. La combinaison « confiance = mesure » et « aucune source d'outil
    // datée » n'est pas vérifiable ici, elle l'est par N2 ; ce qui l'est ici, c'est qu'un
    // gain nul soit cohérent avec sa base.
    if (value.gain.hoursSavedPerMonth === 0 && value.gain.confidence === "mesure") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["gain"],
        message: "Gain mesuré à zéro heure : l'idée ne gagne rien, elle n'a pas sa place au livre.",
      });
    }

    // Deux outils du même nom : la liste devient fausse et les liens de la bibliographie
    // pointeraient deux fois le même endroit.
    const noms = new Set<string>();
    for (const outil of value.tools) {
      const cle = outil.name.trim().toLowerCase();
      if (noms.has(cle)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tools"],
          message: `Outil « ${outil.name} » cité deux fois.`,
        });
      }
      noms.add(cle);
    }
  });
export type AutomationIdeaCard = z.output<typeof automationIdeaCardSchema>;

/* ============================================= N2 — vérification de faisabilité */

/** Le verdict porté sur UNE affirmation de la fiche. */
export const feasibilityFindingSchema = z
  .object({
    /** L'affirmation vérifiée, recopiée de la fiche — sinon on ne sait pas ce qui est jugé. */
    claim: z.string().min(1),
    verdict: z.enum(["confirme", "partiel", "infirme", "inverifiable"]),
    /** La preuve. Une vérification sans source n'est pas une vérification (N.1). */
    evidence: sourceRefSchema.optional(),
    note: z.string().min(1),
  })
  .strict();
export type FeasibilityFinding = z.output<typeof feasibilityFindingSchema>;

/**
 * `N2-verif-faisabilite` — la vérification de faisabilité AU MOMENT de la production
 * (annexe 99 L.3 : « les outils cités existent, les capacités décrites sont réelles —
 * recherche web systématique »), avec sa date, parce qu'une vérification sans date ne
 * vaut rien un an plus tard (annexe 99 L.4).
 */
export const feasibilityCheckSchema = z
  .object({
    ideaKey: artifactKeySchema,
    checkedOn: isoDaySchema,
    findings: z.array(feasibilityFindingSchema).min(1),
    toolsStillExist: z.boolean(),
    capabilitiesConfirmed: z.boolean(),
    /** Vrai si l'automatisation a été REFAITE, pas seulement documentée. */
    reproduced: z.boolean(),
    reproductionNotes: z.string().min(1).optional(),
    /** Corrections d'estimations : la vérification a le droit de contredire la fiche. */
    correctedSetupHours: z.number().finite().nonnegative().optional(),
    correctedHoursSavedPerMonth: z.number().finite().nonnegative().optional(),
    verdict: z.enum(["publiable", "a-corriger", "a-retirer"]),
    /** Ce qui bloque : exigé dès que le verdict n'est pas « publiable ». */
    blockingReasons: z.array(z.string().min(1)).default([]),
    /** Date au-delà de laquelle il faut revérifier (annexe 99 L.4, rappel de re-test). */
    recheckAfter: isoDaySchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    // 1. Une preuve est exigée dès qu'on tranche. « Inverifiable » est le seul verdict
    //    honnête qu'on ait le droit de rendre sans source — et c'est justement pour qu'il
    //    reste disponible qu'on interdit les autres sans preuve.
    for (const finding of value.findings) {
      if (finding.verdict !== "inverifiable" && finding.evidence === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["findings"],
          message: `« ${finding.claim} » : verdict « ${finding.verdict} » rendu sans source.`,
        });
      }
    }

    // 2. « Publiable » ne peut pas coexister avec une réfutation ou un outil disparu : ce
    //    serait un feu vert qui contredit ses propres constats, exactement ce que docs/08 §2
    //    interdit aux juges.
    const infirme = value.findings.some((finding) => finding.verdict === "infirme");
    if (value.verdict === "publiable") {
      if (infirme || !value.toolsStillExist || !value.capabilitiesConfirmed) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["verdict"],
          message:
            "Verdict « publiable » alors qu'une affirmation est infirmée ou qu'un outil ou une capacité manque.",
        });
      }
      if (value.blockingReasons.length > 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["blockingReasons"],
          message: "Verdict « publiable » assorti de motifs bloquants.",
        });
      }
    } else if (value.blockingReasons.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["blockingReasons"],
        message:
          "Verdict non publiable sans aucun motif : la correction serait impossible à faire.",
      });
    }

    // 3. Dire « reproduit » sans dire comment n'est pas reproductible.
    if (value.reproduced && !value.reproductionNotes?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reproductionNotes"],
        message: "Automatisation déclarée reproduite sans compte rendu de reproduction.",
      });
    }
  });
export type FeasibilityCheck = z.output<typeof feasibilityCheckSchema>;

/* ============================================================ X1 — exercice */

/** Un critère de réussite de l'exercice — c'est LUI que le corrigé devra couvrir un à un. */
export const exerciseCriterionSchema = z
  .object({
    id: z.string().min(1),
    statement: z.string().min(1),
    /** Vrai si le lecteur peut le vérifier seul, sans avis extérieur. */
    selfCheckable: z.boolean(),
  })
  .strict();
export type ExerciseCriterion = z.output<typeof exerciseCriterionSchema>;

/** Un indice, donné par paliers : un indice unique est soit inutile, soit la réponse. */
export const exerciseHintSchema = z
  .object({
    order: z.number().int().min(1),
    text: z.string().min(1),
  })
  .strict();

/** `X1-exercice` — l'énoncé d'un exercice progressif (docs/10 §4, moule workbook). */
export const exerciseStatementSchema = z
  .object({
    exerciseKey: artifactKeySchema,
    /** Palier de difficulté : c'est ce qui rend la progression lisible et vérifiable. */
    level: z.number().int().min(1).max(5),
    title: z.string().min(1),
    /** La situation posée : un exercice sans contexte est un devoir, pas un entraînement. */
    context: z.string().min(1),
    statement: z.string().min(1),
    /** Ce que le lecteur doit PRODUIRE, en une phrase : sans livrable, rien à corriger. */
    deliverable: z.string().min(1),
    /** Durée réaliste. Bornée à 4 heures : au-delà, ce n'est plus un exercice de workbook. */
    estimatedMinutes: z.number().int().min(1).max(240),
    /** Exercices dont celui-ci suppose l'acquis — c'est la progression, rendue explicite. */
    prerequisiteKeys: z.array(artifactKeySchema).default([]),
    materials: z.array(z.string().min(1)).default([]),
    /** Deux critères au minimum : un seul critère se satisfait par accident. */
    criteria: z.array(exerciseCriterionSchema).min(2),
    hints: z.array(exerciseHintSchema).default([]),
    /** Là où le lecteur va coincer — anticipé, pas découvert après publication. */
    commonBlockers: z.array(z.string().min(1)).default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    const ids = new Set<string>();
    for (const critere of value.criteria) {
      if (ids.has(critere.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["criteria"],
          message: `Critère « ${critere.id} » déclaré deux fois.`,
        });
      }
      ids.add(critere.id);
    }

    // Un exercice qui se déclare son propre prérequis rend le workbook impossible à ordonner.
    if (value.prerequisiteKeys.includes(value.exerciseKey)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["prerequisiteKeys"],
        message: "L'exercice se déclare son propre prérequis.",
      });
    }

    const rangs = new Set<number>();
    for (const indice of value.hints) {
      if (rangs.has(indice.order)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["hints"],
          message: `Deux indices au rang ${indice.order} : l'ordre de dévoilement est indéterminé.`,
        });
      }
      rangs.add(indice.order);
    }
  });
export type ExerciseStatement = z.output<typeof exerciseStatementSchema>;

/* ============================================================= X2 — corrigé */

/** La couverture d'UN critère de l'énoncé par le corrigé. */
export const criterionCoverageSchema = z
  .object({
    /** L'identifiant du critère, tel qu'il figure dans l'énoncé `X1`. */
    criterionId: z.string().min(1),
    /** Ce qui, dans le corrigé, satisfait ce critère. */
    howMet: z.string().min(1),
  })
  .strict();

/** Une erreur fréquente sur cet exercice, avec ce qui la rend tentante. */
export const exerciseMistakeSchema = z
  .object({
    mistake: z.string().min(1),
    /** Pourquoi elle semble juste : une erreur « bête » ne s'explique pas, donc ne se corrige pas. */
    whyTempting: z.string().min(1),
    correction: z.string().min(1),
  })
  .strict();

/**
 * `X2-corrige` — le corrigé commenté (docs/10 §4).
 *
 * Le rattachement à l'énoncé n'est pas une politesse : un workbook dont les corrigés sont
 * orphelins se découvre à l'impression, quand le lecteur cherche la correction de
 * l'exercice 7 et lit celle du 6. Deux mécanismes le garantissent — `exerciseKey`, de la
 * même forme que celle de `X1` (donc rapprochable par simple égalité), et `criteriaCovered`,
 * qui reprend les identifiants de critères de l'énoncé. La vérification croisée elle-même ne
 * peut pas vivre dans ce schéma, qui ne voit qu'une moitié du couple : elle est exportée
 * juste en dessous, sous `checkSolutionAgainstStatement`.
 */
export const exerciseSolutionSchema = z
  .object({
    exerciseKey: artifactKeySchema,
    /** Reformulation de l'objectif : elle permet de repérer un corrigé collé au mauvais énoncé. */
    restatedGoal: z.string().min(1),
    /** Le raisonnement, avant la réponse : c'est lui qui s'apprend, pas le résultat. */
    approach: z.string().min(1),
    solution: z.string().min(1),
    criteriaCovered: z.array(criterionCoverageSchema).min(1),
    commonMistakes: z.array(exerciseMistakeSchema).min(1),
    /**
     * Autres réponses recevables. Un corrigé qui n'en admet aucune enseigne l'obéissance :
     * le lecteur qui a trouvé une bonne solution différente conclut qu'il s'est trompé.
     */
    acceptedVariants: z.array(z.string().min(1)).default([]),
    /** Comment le lecteur note SON travail — le workbook se corrige seul ou ne se corrige pas. */
    selfAssessment: z.array(z.string().min(1)).min(1),
    /** Pour aller plus loin, sans allonger l'exercice. */
    goingFurther: z.array(z.string().min(1)).default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    const ids = new Set<string>();
    for (const couverture of value.criteriaCovered) {
      if (ids.has(couverture.criterionId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["criteriaCovered"],
          message: `Critère « ${couverture.criterionId} » traité deux fois.`,
        });
      }
      ids.add(couverture.criterionId);
    }
  });
export type ExerciseSolution = z.output<typeof exerciseSolutionSchema>;

/**
 * Rattachement mécanique d'un corrigé à son énoncé. Rend la liste des défauts, vide si le
 * couple est cohérent.
 *
 * Trois contrôles, dans l'ordre de gravité : la clé (un corrigé attaché au mauvais exercice
 * est le pire des cas, parce qu'il se lit sans qu'on remarque rien), les critères non
 * traités (le lecteur n'a aucun moyen de savoir s'il a réussi), les critères inventés (le
 * corrigé répond à un exercice que personne n'a lu).
 *
 * Exportée, comme `countBackCoverWords` dans `images.ts` : la fabrication du workbook et les
 * tests de docs/16 s'en servent tous les deux, et une deuxième implémentation aurait
 * divergé.
 */
export function checkSolutionAgainstStatement(
  statement: ExerciseStatement,
  solution: ExerciseSolution,
): string[] {
  const problemes: string[] = [];

  if (statement.exerciseKey !== solution.exerciseKey) {
    problemes.push(
      `Corrigé rattaché à « ${solution.exerciseKey} » alors que l'énoncé est « ${statement.exerciseKey} ».`,
    );
    return problemes;
  }

  const attendus = new Set(statement.criteria.map((critere) => critere.id));
  const traites = new Set(solution.criteriaCovered.map((couverture) => couverture.criterionId));

  for (const id of attendus) {
    if (!traites.has(id))
      problemes.push(`Critère « ${id} » de l'énoncé non traité par le corrigé.`);
  }
  for (const id of traites) {
    if (!attendus.has(id))
      problemes.push(`Le corrigé traite un critère « ${id} » absent de l'énoncé.`);
  }

  return problemes;
}
