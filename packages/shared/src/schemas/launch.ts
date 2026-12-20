/**
 * Les options de lancement d'un livre — docs/10 §1, « le formulaire de lancement (wizard,
 * doc 14) : champs CONTRACTUELS ».
 *
 * Ce fichier n'est pas un miroir de champ `Json` comme ses voisins : c'est le contrat
 * d'entrée du pipeline. docs/10 §1 est explicite sur deux points qui gouvernent tout ce
 * qui suit :
 *
 * 1. « Tout sauf le titre a un défaut : *je colle un titre, je clique Générer* reste le
 *    parcours minimal. » Chaque champ porte donc son défaut ICI, une seule fois, plutôt
 *    que dans l'UI, dans le worker et dans les tests — trois endroits qui auraient dérivé.
 * 2. Ces options « cascadent » (docs/06 §3) : elles décident du nombre de chapitres, du
 *    nombre de visuels, des branches de fabrication et de traduction du DAG. Une option
 *    mal typée ne produit donc pas un mauvais réglage, elle produit un PLAN DE RUN faux.
 *
 * Pourquoi `.strict()` partout : une clé inconnue dans les options de lancement est très
 * exactement le cas « le wizard a ajouté un réglage que le pipeline ignore ». Le silence y
 * serait le pire comportement possible — le livre serait généré comme si le réglage n'avait
 * jamais été demandé, et personne ne saurait pourquoi.
 */

import { z } from "zod";
import { audienceSchema, localeSchema } from "./common";
import { slidersSchema } from "./book";
/**
 * Formats, niveaux de marque et modes de couverture viennent de `config.ts`, où ils
 * existaient DÉJÀ pour porter les défauts globaux de l'application. Les redéclarer ici
 * aurait donné deux énumérations concurrentes pour la même notion — et elles avaient
 * effectivement divergé à l'écriture (`large-print` contre `grands-caracteres`,
 * `mention` contre `mention-discrete`). Deux vocabulaires pour un même réglage produisent
 * un livre configuré d'un côté et fabriqué de l'autre ; le duplicata est le défaut, pas
 * l'import transversal.
 */
import { BRAND_LEVELS, BRAND_MENTIONS_MAX, COVER_MODES, OUTPUT_FORMATS } from "../config";

/**
 * Bornes du nombre de mots (docs/06 §3, docs/10 §1 : « slider + saisie 5 000-50 000 »).
 *
 * Exportées parce que docs/16 §2 et docs/19 les mentionnent comme « bornes configurables » :
 * le Livre d'Or est « créé en mode test qui élargit les bornes du wizard, exception
 * documentée ». Un mode test qui contourne une constante inlinée serait un contournement
 * invisible ; ici, il passe par un paramètre nommé et traçable.
 */
export const TARGET_WORDS_MIN = 5_000;
export const TARGET_WORDS_MAX = 50_000;
export const TARGET_WORDS_DEFAULT = 25_000;

/** En dessous, l'UI signale « format court » (docs/06 §3). */
export const SHORT_FORMAT_THRESHOLD = 8_000;
/** Au-dessus, avertissement durée/quota (docs/06 §3). */
export const LONG_FORMAT_THRESHOLD = 40_000;

/**
 * Plafonds de garde-fou (docs/10 §1, dernière ligne : « temps max, boucles max — config
 * globale »). `maxLoops` borne les boucles qualité du Tribunal (docs/06 §2 : « max 3 »).
 */
export const MAX_QUALITY_LOOPS_DEFAULT = 3;

/**
 * Chaîne d'écriture (tâche 4a.1) : `"clarte-1"` ou absente. AUCUN défaut, et c'est voulu :
 * un livre existant relu depuis la base doit garder exactement ses consignes, son plan et
 * ses empreintes ; seul un nouveau livre créé par le questionnaire reçoit la valeur.
 */
export const CHAINE_CLARTE_1 = "clarte-1" as const;

export const runCapsSchema = z
  .object({
    /**
     * Durée maximale acceptée pour le run, en minutes. `undefined` = pas de plafond par
     * livre, on s'en remet à la config globale. Volontairement PAS un `0` sentinelle : un
     * plafond de zéro minute et « aucun plafond » sont deux intentions opposées, et un
     * sentinelle numérique confond les deux à la première relecture.
     */
    maxDurationMinutes: z.number().int().positive().optional(),
    /** Boucles qualité maximales par chapitre (docs/06 §2 : « re-juges (max 3) »). */
    maxQualityLoops: z.number().int().min(1).max(10).default(MAX_QUALITY_LOOPS_DEFAULT),
  })
  .strict();
export type RunCaps = z.output<typeof runCapsSchema>;

/**
 * Le formulaire de lancement au complet.
 *
 * Seul `title` n'a pas de défaut — c'est littéralement la « seule saisie OBLIGATOIRE » de
 * docs/10 §1.
 */
export const launchOptionsSchema = z
  .object({
    // Le message est FRANÇAIS et il est ici, pas dans l'UI : c'est le seul champ sans
    // défaut, donc le seul dont le refus sera lu par un humain — et docs/14 §3.4 exige
    // « une cause en français simple ». Un message zod par défaut serait anglais, et
    // chaque appelant (Studio, CLI) aurait dû le retraduire à sa façon.
    title: z.string().min(1, "Un titre est obligatoire."),
    subtitle: z.string().min(1).optional(),

    /**
     * Moule éditorial : structure, prompts additionnels, juges (annexe 99 L.2).
     *
     * Volontairement une CHAÎNE, et non l'énumération fermée `moldKeySchema` : docs/10 §4 pose
     * qu'« ajouter un moule = ajouter un fichier de config + ses gabarits + seeds, AUCUN code
     * nouveau ». Une énumération figée aurait fait mentir ce critère au premier dixième moule
     * seedé — le wizard aurait refusé un moule pourtant présent en base. L'existence RÉELLE
     * du moule est vérifiée au lancement, contre la table `Mold` : c'est le bon endroit,
     * puisque c'est là que la vérité est. `MOLD_KEYS` reste le référentiel des NEUF seedés.
     */
    mold: z.string().min(1).default("essai"),

    /**
     * Nombre de mots visé. Les bornes sont dans le schéma et non dans l'UI : c'est le
     * pipeline qui casse si elles sont violées, pas le formulaire.
     */
    targetWords: z
      .number()
      .int()
      .min(TARGET_WORDS_MIN)
      .max(TARGET_WORDS_MAX)
      .default(TARGET_WORDS_DEFAULT),

    /**
     * Nombre de chapitres FORCÉ (mode avancé, docs/10 §1 : « auto / forcé »). `undefined`
     * signifie « auto » et laisse l'architecte calculer depuis `targetWords` et le moule —
     * `chapterCount()` de `pipeline/plan.ts` fait ce calcul, une seule fois.
     */
    forcedChapters: z.number().int().min(1).max(60).optional(),

    audience: audienceSchema.default("grand-public"),

    /**
     * Curseurs injectés à la compilation des prompts (docs/10 §1). Sans défaut explicite,
     * un livre lancé « au minimum » n'aurait aucun curseur et S2 compilerait des prompts
     * avec des variables non résolues — que VÉRIF-PROMPTS refuserait, à raison, mais très
     * tard. Le milieu de gamme (50) est le seul défaut neutre défendable ; le moule et le
     * public le déplacent ensuite (docs/10 §1, colonne « Défaut »).
     */
    sliders: slidersSchema.default({ technicite: 50, ton: 50, densite: 50, humour: 30 }),

    /**
     * Langues demandées. Défaut `["fr"]` (tâche 2.1, LANGUES.md) : les autres langues se
     * demandent ensuite, une par une. Une demande explicite de plusieurs langues reste
     * acceptée et le plan ne change pas. `.min(1)` : un livre sans langue n'est pas un livre.
     */
    locales: z.array(localeSchema).min(1).default(["fr"]),

    /** Formats de fabrication (docs/10 §1, défaut ebook+print). */
    formats: z.array(z.enum(OUTPUT_FORMATS)).min(1).default(["ebook", "print"]),

    /** Toggle de marque à trois niveaux (docs/10 §1). */
    brand: z.enum(BRAND_LEVELS).default("aucune"),

    /**
     * Combien de fois la marque peut paraître dans le corps, en « mention discrète ».
     * `undefined` rend le défaut du niveau (`BRAND_MENTIONS_DEFAUT`). Le plafond est le
     * MÊME pour la consigne envoyée au modèle et pour le scan qui refuse le manuscrit :
     * `plafondDeMentions()` est leur unique source (cf. `config.ts`).
     */
    brandMentions: z.number().int().min(0).max(BRAND_MENTIONS_MAX).optional(),

    /** Mode de couverture (ADR-3). `undefined` = « selon config » (docs/10 §1). */
    cover: z.enum(COVER_MODES).optional(),

    /**
     * CHECKPOINT-1 — validation humaine du sommaire et de la bible.
     *
     * Défaut `false`, et ce défaut est CONTRACTUEL, pas une commodité : docs/10 §1 et
     * docs/19 (audit v1.1) posent tous deux que « le parcours par défaut va jusqu'au bout
     * sans pause ». L'inverser transformerait chaque génération en attente humaine
     * silencieuse — le run paraîtrait planté.
     */
    checkpointToc: z.boolean().default(false),

    /**
     * CHECKPOINT-DEBUT — l'auteur lit le chapitre 1 (écrit, jugé) avant que le chapitre 2 ne
     * soit payé. Vient de `Book.checkpointTrial`. SANS défaut (absent = éteint) : les options
     * d'un livre qui ne le demande pas restent octet pour octet les mêmes qu'avant.
     */
    checkpointTrial: z.boolean().optional(),

    caps: runCapsSchema.default({}),

    chaine: z.literal(CHAINE_CLARTE_1).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    // Les doublons ne sont pas anodins : `locales: ["fr","fr"]` produirait DEUX branches de
    // fabrication FR dans le plan, avec des clés d'étape en double — que `validatePlan`
    // refuserait, mais avec un message parlant de DAG plutôt que du formulaire.
    if (new Set(value.locales).size !== value.locales.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["locales"],
        message: "Langue demandée deux fois.",
      });
    }
    if (new Set(value.formats).size !== value.formats.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["formats"],
        message: "Format demandé deux fois.",
      });
    }

    // docs/12 : la traduction EN part du FR. Demander `en` sans `fr` décrirait une chaîne
    // que le pipeline ne sait pas exécuter — mieux vaut le dire au lancement qu'au moment
    // où l'étape de traduction cherche un manuscrit source qui n'existe pas.
    if (value.locales.includes("en") && !value.locales.includes("fr")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["locales"],
        message: "La traduction EN part du manuscrit FR (docs/12) : `fr` est requis.",
      });
    }

    // docs/10 §1 écrit « ebook / +print / +grands caractères / +audio(V1.1) » : le `+` dit
    // que les trois derniers s'AJOUTENT à l'ebook, ils ne le remplacent pas. Un livre livré
    // en audio seul, ou en papier seul, ne serait pas le livre que le pipeline fabrique — et
    // le manuscrit source n'aurait aucune sortie lisible.
    if (!value.formats.includes("ebook")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["formats"],
        message:
          "L'ebook est la sortie de base : les autres formats s'y ajoutent (docs/10 §1, « +print », " +
          "« +grands caractères », « +audio »).",
      });
    }

    // « Grands caractères » est une variante de mise en page du PDF d'impression
    // (docs/10 §1 : « ebook / +print / +grands caractères ») : la commander sans `print`
    // décrirait un tirage papier qu'on n'a pas demandé à fabriquer.
    if (value.formats.includes("grands-caracteres") && !value.formats.includes("print")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["formats"],
        message:
          "Le format grands caractères est une variante du tirage papier : `print` est requis.",
      });
    }
  });

export type LaunchOptions = z.output<typeof launchOptionsSchema>;
export type LaunchOptionsInput = z.input<typeof launchOptionsSchema>;

/**
 * Avertissements NON bloquants sur la longueur demandée (docs/06 §3).
 *
 * Rendus comme des données plutôt qu'affichés : l'UI (docs/14) et la CLI doivent dire la
 * même chose, et un test doit pouvoir les vérifier. Un livre de 6 000 mots reste parfaitement
 * légitime — il est simplement présenté autrement.
 */
export function lengthWarnings(targetWords: number): string[] {
  const warnings: string[] = [];
  if (targetWords < SHORT_FORMAT_THRESHOLD) {
    warnings.push(
      "Format court : le livre sera présenté comme un guide compact / essai bref (docs/06 §3).",
    );
  }
  if (targetWords > LONG_FORMAT_THRESHOLD) {
    warnings.push(
      "Format long : durée de génération et consommation de quota élevées (docs/06 §3).",
    );
  }
  return warnings;
}
