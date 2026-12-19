/**
 * Schémas de sortie des prompts de la phase ARCHITECTURE (docs/07 §2 : « les schémas de
 * sortie vivent dans `packages/shared/schemas/prompts/` — un par prompt, testés »).
 *
 * Cette phase décide de la FORME du livre : combien de chapitres, dans quel ordre, avec
 * quel budget de mots, quel vocabulaire et quels visuels. Tout ce qui passe ici se
 * répercute en cascade sur l'écriture entière (docs/06 §3) — une erreur de budget acceptée
 * à l'architecture se paie en trente mille mots réécrits.
 *
 * Deux règles s'appliquent partout, comme pour la phase écriture, et ne se discutent pas :
 * `.strict()` (une clé inconnue signale un contrat qui a dérivé ; la supprimer en silence
 * masquerait la dérive) et `.finite()` sur tout nombre non borné (`JSON.stringify(Infinity)`
 * vaut `null` : une valeur infinie disparaîtrait au lieu d'échouer, et un `targetWords`
 * infini traverserait tous les contrôles de budget).
 */

import { z } from "zod";
import { scoreSchema } from "../common";
import { bibleTermSchema, chapterBriefSchema, recurringExampleSchema } from "../book";

/**
 * Position d'un chapitre dans le sommaire : entier ≥ 1. Le zéro est refusé parce que tout
 * le reste du projet numérote les chapitres à partir de 1 (docs/09 §1) — une position 0
 * ferait un chapitre orphelin dans le sommaire généré.
 */
const chapterPositionSchema = z.number().int().finite().positive();

/** Nombre de mots : entier ≥ 0, fini. Le budget du livre est fait de ces nombres. */
const wordCountSchema = z.number().int().finite().nonnegative();

/**
 * Clé stable d'un visuel (docs/09 §2, docs/11 §1). C'est elle que le manuscrit appelle par
 * `{{fig:<figKey>}}` : la forme est CONTRAINTE parce qu'une clé accentuée, majuscule ou
 * espacée casserait l'appariement texte/`Asset` au moment de la fabrication, et qu'un
 * renommage ultérieur laisserait un appel de figure sans image dans le livre imprimé.
 */
export const figKeySchema = z
  .string()
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Clé de visuel invalide : minuscules, chiffres et tirets simples uniquement.",
  );

/**
 * Tolérance du budget de mots des briefs A4 : la somme des mots cibles doit tomber à 10 %
 * près de `targetWords` (docs/06 §3, où le Juge Structure bloque au-delà de ±15 % sur le
 * texte RÉEL). La marge du plan est donc plus serrée que celle du résultat — un plan qui
 * part déjà à la limite ne laisse aucune place à la dérive de rédaction.
 *
 * La constante vit ici parce que le contrôle a besoin de `targetWords`, qui n'est PAS dans
 * la charge utile du prompt : le schéma ne peut vérifier que la cohérence interne (somme
 * annoncée = somme réelle), la comparaison à la cible appartient au pipeline.
 */
export const CHAPTER_WORD_BUDGET_TOLERANCE = 0.1;

// ============================== A1 — architecte ==============================

/** Un chapitre proposé par `A1-architecte` : le contenu du sommaire candidat. */
export const proposedChapterSchema = z
  .object({
    position: chapterPositionSchema,
    /** Titre de TRAVAIL — E7 réécrira les titres pour donner envie (annexe 99 C.4). */
    workingTitle: z.string().min(1),
    promise: z.string().min(1),
    keyIdea: z.string().min(1),
    targetWords: z.number().int().finite().positive(),
    openingHook: z.string().min(1),
    /**
     * Positions dont ce chapitre dépend. Un renvoi vers une position ULTÉRIEURE est refusé :
     * il décrirait un livre qu'on ne peut pas lire dans l'ordre, ce qui est exactement le
     * défaut que le critère « progression » de A2 cherche à éliminer.
     */
    dependsOn: z.array(chapterPositionSchema).default([]),
  })
  .strict()
  .superRefine((chapter, ctx) => {
    for (const dependency of chapter.dependsOn) {
      if (dependency >= chapter.position) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["dependsOn"],
          message: `Le chapitre ${chapter.position} dépend du chapitre ${dependency}, qui vient après lui.`,
        });
      }
    }
  });

/**
 * `A1-architecte` — UNE architecture candidate. Le gabarit est unique et exécuté TROIS fois
 * avec des `{{philosophie}}` différentes (docs/06 §2) : le compte des 57 n'est pas affecté,
 * et ce schéma valide chacune des trois sorties indépendamment.
 */
export const architectureCandidateSchema = z
  .object({
    /** La philosophie appliquée, rappelée par le modèle : c'est ce qui trace laquelle des trois. */
    philosophy: z.string().min(1),
    workingTitle: z.string().min(1),
    rationale: z.string().min(1),
    /**
     * Nombre de chapitres CALCULÉ, jamais fixe (docs/06 §3). Non borné par le schéma : la
     * borne réelle vient de `targetWords` et de la fourchette du moule, que ce schéma ne
     * voit pas. Inventer ici un maximum arbitraire mentirait sur son autorité.
     */
    chapterCount: z.number().int().finite().positive(),
    /** Le calcul, en clair. Sans lui, un nombre de chapitres est indiscutable donc invérifiable. */
    chapterCountRationale: z.string().min(1),
    readerJourney: z.string().min(1),
    chapters: z.array(proposedChapterSchema).min(1),
    totalTargetWords: wordCountSchema,
    /** Y compris l'écart assumé à la fourchette du moule quand l'utilisateur a forcé un nombre. */
    risks: z.array(z.string().min(1)).default([]),
  })
  .strict()
  .superRefine((candidate, ctx) => {
    // Le nombre annoncé et le sommaire fourni doivent coïncider : sinon A2 juge une
    // architecture qui n'est pas celle qu'on lui a annoncée.
    if (candidate.chapters.length !== candidate.chapterCount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["chapterCount"],
        message: `chapterCount vaut ${candidate.chapterCount} mais ${candidate.chapters.length} chapitres sont décrits.`,
      });
    }
    assertConsecutivePositions(
      candidate.chapters.map((chapter) => chapter.position),
      ctx,
      "chapters",
    );
    assertAnnouncedTotal(
      candidate.totalTargetWords,
      candidate.chapters.map((chapter) => chapter.targetWords),
      ctx,
      "totalTargetWords",
    );
  });

export type ArchitectureCandidate = z.output<typeof architectureCandidateSchema>;

// =========================== A2 — juge des architectures ===========================

/**
 * Les DIX critères de comparaison (annexe 99 C.3 : « compare les 3 sur 10 critères »).
 *
 * La liste est FERMÉE et le schéma exige les dix : un juge libre de choisir ses critères
 * note trois candidates sur trois grilles différentes, et son classement ne veut alors plus
 * rien dire. C'est la même exigence d'anti-complaisance que docs/08 §2 impose au Tribunal.
 */
export const ARCHITECTURE_CRITERIA = [
  "promesse-tenue",
  "progression",
  "equilibre",
  "couverture",
  "non-redondance",
  "accroche",
  "matiere-disponible",
  "niveau-du-lecteur",
  "differenciation",
  "actionnabilite",
] as const;
export const architectureCriterionSchema = z.enum(ARCHITECTURE_CRITERIA);

/** Index d'une candidate : elles sont exactement trois (docs/06 §2). */
export const candidateIndexSchema = z.number().int().finite().min(1).max(3);

/** Une note sur un critère. La justification est REQUISE : une note nue n'est pas un jugement. */
export const criterionScoreSchema = z
  .object({
    criterion: architectureCriterionSchema,
    /** Note sur 10 au dixième — même échelle que les juges du Tribunal (docs/08 §1). */
    score: scoreSchema,
    /** Doit citer un élément précis de la candidate (docs/08 §2 : reproches matériels). */
    justification: z.string().min(1),
  })
  .strict();

/** L'évaluation complète d'UNE candidate. */
export const candidateEvaluationSchema = z
  .object({
    candidateIndex: candidateIndexSchema,
    philosophy: z.string().min(1),
    criteria: z.array(criterionScoreSchema).length(ARCHITECTURE_CRITERIA.length),
    /** Total annoncé — recoupé ci-dessous, un total faux fausserait le choix. */
    total: z.number().finite().nonnegative(),
    strengths: z.array(z.string().min(1)).default([]),
    weaknesses: z.array(z.string().min(1)).default([]),
  })
  .strict()
  .superRefine((evaluation, ctx) => {
    const seen = new Set<string>();
    for (const entry of evaluation.criteria) {
      if (seen.has(entry.criterion)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["criteria"],
          message: `Critère « ${entry.criterion} » noté deux fois : les dix critères doivent être distincts.`,
        });
      }
      seen.add(entry.criterion);
    }
    const sum = evaluation.criteria.reduce((acc, entry) => acc + entry.score, 0);
    // Comparaison à 0,05 près : les notes sont au dixième, l'addition en virgule flottante
    // ne l'est pas. Une égalité stricte rejetterait des totaux justes.
    if (Math.abs(sum - evaluation.total) > 0.05) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["total"],
        message: `Total annoncé ${evaluation.total}, somme réelle des critères ${sum}.`,
      });
    }
  });

/** Une entrée du sommaire arrêté par A2 — c'est ce sommaire que A4 briefera. */
export const outlineEntrySchema = z
  .object({
    position: chapterPositionSchema,
    workingTitle: z.string().min(1),
    promise: z.string().min(1),
    targetWords: z.number().int().finite().positive(),
  })
  .strict();

/**
 * `A2-juge-architectures` — le verdict : les trois évaluations, le CHOIX et sa RAISON, les
 * emprunts faits aux candidates écartées (annexe 99 C.3 : « sélectionne et fusionne le
 * meilleur des trois »), et le sommaire arrêté.
 */
export const architectureVerdictSchema = z
  .object({
    evaluations: z.array(candidateEvaluationSchema).length(3),
    chosenCandidateIndex: candidateIndexSchema,
    /** La raison du choix. Le contrat de A2 porte le choix ET sa motivation, jamais l'un sans l'autre. */
    choiceReason: z.string().min(1),
    /** Ce qui est repris aux candidates écartées, avec sa provenance : sans quoi la fusion n'est pas traçable. */
    borrowings: z
      .array(
        z
          .object({
            fromCandidateIndex: candidateIndexSchema,
            what: z.string().min(1),
            why: z.string().min(1),
          })
          .strict(),
      )
      .default([]),
    /** Recalculé après emprunts (docs/06 §3) — et égal au nombre imposé si l'utilisateur en a imposé un. */
    finalChapterCount: z.number().int().finite().positive(),
    chapterCountReason: z.string().min(1),
    finalOutline: z.array(outlineEntrySchema).min(1),
    totalTargetWords: wordCountSchema,
    /** Points de vigilance transmis aux briefs. Un juge sans réserve n'a pas jugé (docs/08 §2). */
    reservations: z.array(z.string().min(1)).default([]),
  })
  .strict()
  .superRefine((verdict, ctx) => {
    const indexes = verdict.evaluations.map((evaluation) => evaluation.candidateIndex);
    if (new Set(indexes).size !== indexes.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["evaluations"],
        message: "Deux évaluations portent le même index de candidate.",
      });
    }
    // Choisir une candidate non évaluée rendrait le verdict impossible à relire : on ne
    // saurait ni sur quoi le choix s'appuie, ni ce qui a été comparé.
    if (!indexes.includes(verdict.chosenCandidateIndex)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["chosenCandidateIndex"],
        message: `La candidate ${verdict.chosenCandidateIndex} est choisie sans avoir été évaluée.`,
      });
    }
    // Emprunter à la candidate retenue n'est pas un emprunt : c'est un doublon qui masque
    // la vraie fusion.
    for (const [index, borrowing] of verdict.borrowings.entries()) {
      if (borrowing.fromCandidateIndex === verdict.chosenCandidateIndex) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["borrowings", index, "fromCandidateIndex"],
          message: "Un emprunt vient forcément d'une candidate ÉCARTÉE.",
        });
      }
    }
    if (verdict.finalOutline.length !== verdict.finalChapterCount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["finalChapterCount"],
        message: `finalChapterCount vaut ${verdict.finalChapterCount} mais le sommaire compte ${verdict.finalOutline.length} entrées.`,
      });
    }
    assertConsecutivePositions(
      verdict.finalOutline.map((entry) => entry.position),
      ctx,
      "finalOutline",
    );
    assertAnnouncedTotal(
      verdict.totalTargetWords,
      verdict.finalOutline.map((entry) => entry.targetWords),
      ctx,
      "totalTargetWords",
    );
  });

export type ArchitectureVerdict = z.output<typeof architectureVerdictSchema>;

// ============================== A3 — bible du livre ==============================

/**
 * Terme du glossaire imposé, enrichi des chapitres où il sert. `chapterPositions` est un
 * champ de CONTRÔLE, absent de `Book.bible` : il rend vérifiable la règle « un terme n'entre
 * au glossaire que s'il sert dans au moins deux chapitres » (annexe 99 C.3 : « chaque
 * concept = UN seul mot, utilisé partout »). Le pipeline le vérifie puis le laisse tomber
 * en écrivant `Book.bible`, dont le schéma reste `bookBibleSchema`.
 */
export const plannedBibleTermSchema = bibleTermSchema
  .extend({ chapterPositions: z.array(chapterPositionSchema).min(2) })
  .strict()
  .superRefine((term, ctx) => {
    // Un synonyme « interdit » qui est lui-même un terme du glossaire ordonnerait deux
    // choses contraires au rédacteur : employer ce mot, et ne jamais l'employer.
    const normalized = term.term.trim().toLowerCase();
    for (const synonym of term.forbiddenSynonyms) {
      if (synonym.trim().toLowerCase() === normalized) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["forbiddenSynonyms"],
          message: `Le terme « ${term.term} » s'interdit lui-même.`,
        });
      }
    }
  });

/** Exemple fil rouge, avec les chapitres où il revient — même logique de contrôle. */
export const plannedRecurringExampleSchema = recurringExampleSchema
  .extend({ chapterPositions: z.array(chapterPositionSchema).min(2) })
  .strict();

/**
 * `A3-bible-du-livre` — le brouillon de bible. Ses clés sont celles de `bookBibleSchema`
 * (docs/04 `Book.bible`) aux champs de contrôle près : `mantra` et `signatureConcept` y
 * sont REQUIS alors qu'ils sont optionnels en base, parce qu'un livre sans phrase à répéter
 * ni concept nommé n'a rien que le lecteur puisse citer (annexe 99 E.0, S6).
 *
 * `characters` et `world` (bible narrative du moule fiction, annexe 99 M.1) restent
 * optionnels : le moule fiction remplace cette branche (docs/06 §2).
 */
export const bookBibleDraftSchema = z
  .object({
    glossary: z.array(plannedBibleTermSchema).default([]),
    recurringExamples: z.array(plannedRecurringExampleSchema).default([]),
    arcs: z.array(z.string().min(1)).min(1),
    styleRules: z.array(z.string().min(1)).min(1),
    mantra: z.string().min(1),
    signatureConcept: z.string().min(1),
  })
  .strict()
  .superRefine((bible, ctx) => {
    // Deux entrées pour un même concept ramènent exactement le mal que la bible existe pour
    // éliminer : plusieurs noms pour une seule chose.
    const seen = new Set<string>();
    for (const [index, entry] of bible.glossary.entries()) {
      const key = entry.term.trim().toLowerCase();
      if (seen.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["glossary", index, "term"],
          message: `Le terme « ${entry.term} » figure deux fois au glossaire.`,
        });
      }
      seen.add(key);
    }
    // Un mot interdit ailleurs et imposé ici : la contradiction doit être vue au parsing,
    // pas découverte par un rédacteur au chapitre 7.
    for (const [index, entry] of bible.glossary.entries()) {
      for (const synonym of entry.forbiddenSynonyms) {
        if (seen.has(synonym.trim().toLowerCase())) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["glossary", index, "forbiddenSynonyms"],
            message: `« ${synonym} » est interdit ici et imposé comme terme ailleurs.`,
          });
        }
      }
    }
  });

export type BookBibleDraft = z.output<typeof bookBibleDraftSchema>;

// ============================ A4 — briefs de chapitres ============================

/**
 * `A4-briefs-chapitres` — un brief par chapitre. Chaque `brief` est exactement le
 * `Chapter.brief` de docs/04 (`chapterBriefSchema`) : position et titre vivent dans les
 * colonnes de `Chapter`, les dupliquer dans le JSON stocké créerait deux vérités.
 */
export const chapterBriefsSchema = z
  .object({
    briefs: z
      .array(
        z
          .object({
            position: chapterPositionSchema,
            workingTitle: z.string().min(1),
            brief: chapterBriefSchema,
          })
          .strict(),
      )
      .min(1),
    /** Somme des mots cibles — comparée à `targetWords` par le pipeline (±10 %, docs/06 §3). */
    totalTargetWords: wordCountSchema,
    wordBudgetNote: z.string().min(1),
    /** « clarte-1 » : personnages, mots maison et fils suivis tout au long du livre. */
    registre: z
      .object({
        personnages: z.array(z.string().min(1)),
        motsMaison: z.array(z.string().min(1)),
        filsSuivis: z.array(z.string().min(1)),
      })
      .strict()
      .optional(),
    /** « clarte-1 » : éléments annoncés par le titre (ex. les « 7 » règles), comptés. */
    elementsTitre: z.array(z.string().min(1)).optional(),
  })
  .strict()
  .superRefine((plan, ctx) => {
    assertConsecutivePositions(
      plan.briefs.map((entry) => entry.position),
      ctx,
      "briefs",
    );
    // Le total ANNONCÉ doit être la somme RÉELLE. Sans ce contrôle, un modèle annonce un
    // budget conforme au-dessus de briefs qui ne le sont pas, et l'écart n'apparaît qu'au
    // comptage du manuscrit — trente mille mots plus tard.
    assertAnnouncedTotal(
      plan.totalTargetWords,
      plan.briefs.map((entry) => entry.brief.targetWords),
      ctx,
      "totalTargetWords",
    );
    // Une clé de visuel réutilisée dans deux chapitres ferait pointer deux appels de figure
    // vers le même `Asset` : la seconde image manquerait au livre.
    const figKeys = new Set<string>();
    for (const [index, entry] of plan.briefs.entries()) {
      for (const visual of entry.brief.plannedVisuals) {
        if (figKeys.has(visual.figKey)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["briefs", index, "brief", "plannedVisuals"],
            message: `La clé de visuel « ${visual.figKey} » est utilisée deux fois.`,
          });
        }
        figKeys.add(visual.figKey);
      }
    }
    // « clarte-1 » : une histoire réservée n'appartient qu'à un chapitre, un mot n'est
    // expliqué qu'une fois (sinon le lecteur le relit deux fois ou l'histoire est racontée deux fois).
    const histoires = new Set<string>();
    const mots = new Set<string>();
    for (const [index, entry] of plan.briefs.entries()) {
      const fiche = entry.brief.clarte;
      if (!fiche) continue;
      for (const id of fiche.histoiresReservees) {
        if (histoires.has(id)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["briefs", index, "brief", "clarte", "histoiresReservees"],
            message: `L'histoire « ${id} » est réservée à plus d'un chapitre.`,
          });
        }
        histoires.add(id);
      }
      for (const { mot } of fiche.motsExpliques) {
        const cle = mot
          .normalize("NFD")
          .replace(/\p{Diacritic}/gu, "")
          .toLowerCase()
          .trim();
        if (mots.has(cle)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["briefs", index, "brief", "clarte", "motsExpliques"],
            message: `Le mot « ${mot} » est expliqué plus d'une fois.`,
          });
        }
        mots.add(cle);
      }
    }
  });

export type ChapterBriefsPlan = z.output<typeof chapterBriefsSchema>;

/**
 * Le contrôle que le schéma ne PEUT pas faire : la somme des mots cibles tombe-t-elle à
 * ±10 % de `targetWords` ? `targetWords` est une donnée du livre, pas de la sortie du
 * prompt ; l'exposer ici évite que chaque appelant réinvente la tolérance et se trompe de
 * sens de comparaison.
 */
export function isChapterWordBudgetOnTarget(
  totalTargetWords: number,
  targetWords: number,
  tolerance: number = CHAPTER_WORD_BUDGET_TOLERANCE,
): boolean {
  if (!Number.isFinite(totalTargetWords) || !Number.isFinite(targetWords) || targetWords <= 0) {
    return false;
  }
  return Math.abs(totalTargetWords - targetWords) <= targetWords * tolerance;
}

// ============================= A5 — plan des visuels =============================

/** Les trois types de visuels de la chaîne images (docs/11 §1 et §2, `chapterBriefSchema`). */
export const VISUAL_TYPES = ["schema", "chart", "illustration"] as const;
export const visualTypeSchema = z.enum(VISUAL_TYPES);

/** Un visuel planifié : sa clé stable, son chapitre, son message UNIQUE et sa justification. */
export const plannedVisualSchema = z
  .object({
    figKey: figKeySchema,
    chapterPosition: chapterPositionSchema,
    type: visualTypeSchema,
    title: z.string().min(1),
    /** UN message : « décide où un schéma vaut mieux que 500 mots » (annexe 99 C.3). */
    singleMessage: z.string().min(1),
    /**
     * Identifiants des `Fact` fournissant les chiffres. Exigés pour un `chart` (contrôle
     * ci-dessous) : docs/11 §1.3 — « les données viennent EXCLUSIVEMENT de `Fact` ».
     */
    factIds: z.array(z.string().min(1)).default([]),
    placement: z.string().min(1),
    justification: z.string().min(1),
  })
  .strict()
  .superRefine((visual, ctx) => {
    if (visual.type === "chart" && visual.factIds.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["factIds"],
        message: `Le graphique « ${visual.figKey} » ne cite aucun fait : ses chiffres seraient inventés.`,
      });
    }
  });

/**
 * `A5-plan-des-visuels` — le plan complet. Le ratio (~1 visuel / 1 200 mots) et le plafond
 * viennent du moule (`MoldConfig.visualsPerWords`, `maxVisuals`) : le schéma ne les connaît
 * pas et ne prétend donc pas les vérifier, il garantit ce qu'il peut voir — unicité des
 * clés, total annoncé exact, graphiques sourcés.
 */
export const visualPlanSchema = z
  .object({
    visuals: z.array(plannedVisualSchema).default([]),
    totalVisuals: z.number().int().finite().nonnegative(),
    /** Le calcul du nombre de visuels, en clair : un plafond respecté sans calcul est un hasard. */
    ratioNote: z.string().min(1),
    /** Ce qui a été REFUSÉ et pourquoi — évite qu'on repropose trois fois la même figure inutile. */
    droppedIdeas: z
      .array(z.object({ idea: z.string().min(1), reason: z.string().min(1) }).strict())
      .default([]),
  })
  .strict()
  .superRefine((plan, ctx) => {
    if (plan.totalVisuals !== plan.visuals.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["totalVisuals"],
        message: `totalVisuals vaut ${plan.totalVisuals} mais ${plan.visuals.length} visuels sont décrits.`,
      });
    }
    // Deux visuels de même clé : le second appel `{{fig:…}}` du manuscrit afficherait
    // l'image du premier, sans que rien ne le signale.
    const seen = new Set<string>();
    for (const [index, visual] of plan.visuals.entries()) {
      if (seen.has(visual.figKey)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["visuals", index, "figKey"],
          message: `La clé de visuel « ${visual.figKey} » apparaît deux fois.`,
        });
      }
      seen.add(visual.figKey);
    }
  });

export type VisualPlan = z.output<typeof visualPlanSchema>;
export type PlannedVisual = z.output<typeof plannedVisualSchema>;

// ================================== contrôles communs ==================================

/**
 * Positions consécutives à partir de 1. Un trou dans la numérotation produirait un sommaire
 * généré (docs/09 §1) qui saute un chapitre, et une position dupliquée en écraserait un.
 */
function assertConsecutivePositions(
  positions: readonly number[],
  ctx: z.RefinementCtx,
  path: string,
): void {
  const expected = positions.map((_, index) => index + 1);
  const actual = [...positions].sort((a, b) => a - b);
  if (actual.some((position, index) => position !== expected[index])) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [path],
      message: `Positions attendues 1..${positions.length}, reçues : ${actual.join(", ")}.`,
    });
  }
}

/** Le total annoncé doit être la somme réelle : un budget faux est pire qu'un budget absent. */
function assertAnnouncedTotal(
  announced: number,
  parts: readonly number[],
  ctx: z.RefinementCtx,
  path: string,
): void {
  const sum = parts.reduce((accumulator, value) => accumulator + value, 0);
  if (sum !== announced) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [path],
      message: `Total annoncé ${announced}, somme réelle ${sum}.`,
    });
  }
}
