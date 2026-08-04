/**
 * Schémas de sortie des prompts de la phase RECHERCHE (docs/07 §2 : « les schémas de sortie
 * vivent dans `packages/shared/schemas/prompts/` — un par prompt, testés »).
 *
 * Deux règles s'appliquent partout ici, comme dans `ecriture.ts`, et ne se discutent pas :
 * `.strict()` (une clé inconnue signale un contrat qui a dérivé ; la supprimer en silence
 * masquerait la dérive) et `.finite()` sur tout nombre (`JSON.stringify(Infinity)` vaut
 * `null` : une valeur infinie disparaîtrait au lieu d'échouer).
 *
 * Une troisième règle est propre à cette phase. R1 à R5 s'exécutent AVEC recherche web, et
 * la passerelle (docs/05 §2, `packages/llm/src/gateway.ts`) exige alors une liste `sources`
 * NON VIDE — mais seulement si le schéma du prompt en déclare une. Un schéma de recherche
 * sans `sources` ne serait donc pas « plus permissif » : il rendrait la recherche
 * invérifiable, et priverait le Juge Exactitude (N.1) de ce qu'il doit recouper. D'où
 * `sources: z.array(researchSourceSchema).min(1)` dans les cinq schémas concernés. R6 en est
 * exempt, et c'est délibéré : son unique source est le corpus maison fourni en entrée, pas le
 * web.
 */

import { z } from "zod";
import { localeSchema, sourceRefSchema } from "../common";

/* ------------------------------------------------------------------ briques communes */

/**
 * Source citée par un prompt de recherche. On REPREND `sourceRefSchema` (docs/04 § sources,
 * N.1) au lieu d'en redéfinir une variante : c'est ce que la FactBase stocke, et deux formes
 * concurrentes de « source » finiraient par diverger sur le point qui compte — l'URL
 * obligatoire, restreinte à http(s), et la fiabilité 1-5.
 *
 * Le seul ajout est `.strict()` : une source qui arrive avec une clé inattendue vient d'un
 * modèle qui a improvisé le format, et c'est exactement le moment où une URL inventée se
 * glisse dans la bibliographie.
 */
export const researchSourceSchema = sourceRefSchema.strict();
export type ResearchSource = z.output<typeof researchSourceSchema>;

/**
 * Fiabilité d'un fait, 1-5 (annexe 99 C.2, R2). Même échelle que `sourceRefSchema.reliability`
 * pour que les deux notes soient comparables d'un coup d'œil. `.int()` écarte déjà l'infini,
 * `.finite()` le dit explicitement plutôt que de reposer sur cet effet de bord.
 */
export const reliabilitySchema = z.number().int().finite().min(1).max(5);

/**
 * Ce qu'on a cherché sans le trouver. Ce champ existe pour rendre l'aveu POSSIBLE : sans lui,
 * un modèle sommé de produire des faits n'a que deux issues, se taire ou inventer. R2 et R3
 * ont l'interdiction absolue d'inventer une source, une URL ou un chiffre — encore faut-il
 * leur laisser un endroit où déclarer l'échec.
 */
export const unfoundClaimSchema = z
  .object({
    /** La question posée, ou l'affirmation qu'on voulait sourcer. */
    question: z.string().min(1),
    /** Pourquoi elle reste sans réponse : rien trouvé, source payante, données absentes… */
    reason: z.string().min(1),
  })
  .strict();
export type UnfoundClaim = z.output<typeof unfoundClaimSchema>;

/**
 * Hôte d'une URL, ou `undefined` si la chaîne n'en est pas une.
 *
 * Le `try` n'est pas décoratif, pour la même raison qu'en tête de `common.ts` : dans zod, une
 * URL invalide marque le parcours « sale » mais N'INTERROMPT PAS les raffinements suivants.
 * Un `new URL()` nu ici lèverait donc une `TypeError` non capturée au moment précis où le
 * modèle a rendu « voir le rapport annuel » en guise de lien — `safeParse` cesserait d'être
 * sûr.
 */
function hostOf(url: string): string | undefined {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return undefined;
  }
}

/* ------------------------------------------------------ R1 — plan-de-recherche */

/**
 * Les cinq angles imposés par l'annexe 99 C.2 : « état de l'art, chiffres, histoires vraies,
 * controverses, futur ». Ce sont des valeurs fermées et non du texte libre, parce qu'un
 * raffinement plus bas vérifie que les CINQ sont couverts : sur une chaîne libre, « chiffres »
 * et « données chiffrées » compteraient pour deux angles différents et le contrôle ne
 * contrôlerait plus rien.
 */
export const RESEARCH_ANGLES = [
  "etat-de-lart",
  "chiffres",
  "histoires",
  "controverses",
  "futur",
] as const;
export const researchAngleSchema = z.enum(RESEARCH_ANGLES);
export type ResearchAngle = (typeof RESEARCH_ANGLES)[number];

/** Une requête du plan : le texte exact à lancer, et ce qu'on espère en tirer. */
export const researchQuerySchema = z
  .object({
    /**
     * La requête TELLE QU'ELLE SERA LANCÉE. Trois caractères minimum : une requête d'un mot
     * de deux lettres ne cherche rien, elle remplit une case.
     */
    query: z.string().min(3),
    angle: researchAngleSchema,
    /** Ce que cette requête doit rapporter — sinon on ne saura pas si elle a échoué. */
    intent: z.string().min(1),
    /** Langue d'interrogation : les chiffres français ne sortent pas d'une requête anglaise. */
    locale: localeSchema,
    /** 1 = indispensable, 3 = confort. Sert à couper si le budget de recherche est court. */
    priority: z.number().int().finite().min(1).max(3),
  })
  .strict();
export type ResearchQuery = z.output<typeof researchQuerySchema>;

/**
 * `R1-plan-de-recherche` — de 20 à 40 requêtes couvrant le sujet sous tous les angles.
 *
 * Les bornes 20-40 viennent de l'annexe 99 C.2 et sont portées par le SCHÉMA, pas seulement
 * par le texte du prompt : une consigne de longueur écrite en prose est la première que les
 * modèles arrondissent.
 */
export const researchPlanSchema = z
  .object({
    queries: z.array(researchQuerySchema).min(20).max(40),
    /** Angles du sujet qu'aucune requête ne couvre — dits, plutôt que passés sous silence. */
    gaps: z.array(z.string().min(1)).default([]),
    /** Pages réellement consultées pendant la passe exploratoire (passerelle, docs/05 §2). */
    sources: z.array(researchSourceSchema).min(1),
  })
  .strict()
  .superRefine((plan, ctx) => {
    // Les cinq angles doivent TOUS être servis. Sans ce contrôle, un plan de 40 requêtes
    // toutes tournées vers les chiffres passerait, et le livre n'aurait aucune histoire à
    // raconter — c'est précisément le défaut que R4 doit ensuite rattraper à la main.
    const couverts = new Set(plan.queries.map((query) => query.angle));
    for (const angle of RESEARCH_ANGLES) {
      if (!couverts.has(angle)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["queries"],
          message: `Aucune requête pour l'angle « ${angle} » : le plan laisse une face du sujet dans l'ombre.`,
        });
      }
    }

    // Quarante requêtes dont douze sont la même ne couvrent pas quarante angles : elles
    // coûtent quarante recherches pour en rapporter vingt-huit.
    const vues = new Set<string>();
    plan.queries.forEach((query, index) => {
      const normalisee = query.query.trim().toLowerCase().replace(/\s+/g, " ");
      if (vues.has(normalisee)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["queries", index, "query"],
          message: `Requête en double : « ${query.query} ». Une recherche payée deux fois ne rapporte rien de plus.`,
        });
      }
      vues.add(normalisee);
    });
  });
export type ResearchPlan = z.output<typeof researchPlanSchema>;

/* ---------------------------------------------------- R2 — extracteur-de-faits */

/**
 * Un fait ATOMIQUE : `{affirmation, source, date, fiabilité 1-5}` (annexe 99 C.2). Les champs
 * reprennent les colonnes de `Fact` (docs/04) pour que l'écriture en base soit une copie et
 * non une traduction.
 */
export const atomicFactSchema = z
  .object({
    /** Identifiant local du fait : c'est lui que R3 recroise et que `factsUsed` (E3) cite. */
    id: z.string().min(1),
    /**
     * L'affirmation elle-même. `max(240)` n'est pas une coquetterie de mise en page : c'est
     * la seule façon MÉCANIQUE d'imposer l'atomicité exigée par l'annexe 99 C.2. Un
     * paragraphe de six lignes contient cinq affirmations dont trois sont vraies — il est
     * invérifiable par construction, donc inutilisable par R3 comme par le Juge Exactitude.
     */
    claim: z.string().min(1).max(240),
    source: researchSourceSchema,
    /**
     * Date DU FAIT (l'année du chiffre), distincte de `source.date` (date de la page). Un
     * chiffre de 2019 republié en 2025 reste un chiffre de 2019, et un livre qui le donne
     * pour actuel ment sans le savoir.
     */
    date: z.string().min(1).optional(),
    /**
     * Fiabilité du FAIT, qui n'est pas celle de la source. Une source solide qui rapporte
     * une estimation prudente donne un fait à 3, pas à 5 : confondre les deux notes revient
     * à créditer une approximation de l'autorité de son éditeur.
     */
    reliability: reliabilitySchema,
    /** Fait décisif → validation humaine (docs/04 `Fact.critical`, N.1). */
    critical: z.boolean().default(false),
  })
  .strict();
export type AtomicFact = z.output<typeof atomicFactSchema>;

/** `R2-extracteur-de-faits` — une page web transformée en faits atomiques sourcés. */
export const extractedFactsSchema = z
  .object({
    /**
     * Peut être VIDE, et c'est voulu : une page qui ne contient aucun fait exploitable est un
     * résultat honnête. Exiger `.min(1)` ici, c'est commander une invention.
     */
    facts: z.array(atomicFactSchema).default([]),
    notFound: z.array(unfoundClaimSchema).default([]),
    sources: z.array(researchSourceSchema).min(1),
  })
  .strict()
  .superRefine((extraction, ctx) => {
    // Deux faits de même identifiant : R3 en recroiserait un et l'autre serait perdu, ou pire,
    // un chapitre citerait `factsUsed: ["f3"]` sans qu'on sache lequel des deux.
    const vus = new Set<string>();
    extraction.facts.forEach((fact, index) => {
      if (vus.has(fact.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["facts", index, "id"],
          message: `Identifiant de fait en double : « ${fact.id} ». Les renvois de R3 et de E3 deviendraient ambigus.`,
        });
      }
      vus.add(fact.id);
    });
  });
export type ExtractedFacts = z.output<typeof extractedFactsSchema>;

/* --------------------------------------------------- R3 — verificateur-croise */

/**
 * Les trois issues possibles d'un recoupement (annexe 99 C.2). `precaution` porte
 * littéralement le « à n'utiliser qu'avec précaution » de l'annexe : ce statut DOIT exister
 * dans le schéma, sinon un fait mal étayé n'aurait d'autre case où aller que « confirmé ».
 */
export const CROSS_CHECK_STATUSES = ["confirme", "precaution", "refute"] as const;
export const crossCheckStatusSchema = z.enum(CROSS_CHECK_STATUSES);
export type CrossCheckStatus = (typeof CROSS_CHECK_STATUSES)[number];

/** Un fait passé au crible des sources indépendantes. */
export const crossCheckedFactSchema = z
  .object({
    /** Renvoie à `atomicFactSchema.id` — le lien entre R2 et R3. */
    factId: z.string().min(1),
    /** L'affirmation recopiée telle quelle, pour que le rapport se lise seul. */
    claim: z.string().min(1).max(240),
    status: crossCheckStatusSchema,
    /** Les sources qui confirment. Vide est légitime : c'est alors `precaution`. */
    corroborations: z.array(researchSourceSchema).default([]),
    /** Ce qu'une source dit de contraire — obligatoire quand le statut est `refute`. */
    contradiction: z.string().min(1).optional(),
    /** Pourquoi ce statut. Un verdict sans motif ne se relit pas. */
    note: z.string().min(1),
  })
  .strict()
  .superRefine((fact, ctx) => {
    if (fact.status === "confirme") {
      // « Chaque fait important doit être confirmé par 2 sources INDÉPENDANTES » (annexe 99
      // C.2). Deux pages du même site ne sont pas deux sources : ce sont deux exemplaires
      // d'une même affirmation, et les recopier double la confiance sans rien vérifier. On
      // compare donc les hôtes, pas les URL. Les liens illisibles sont écartés du compte
      // plutôt que traités comme des hôtes distincts — sans quoi deux URL inventées, donc
      // toutes deux invalides, suffiraient à décrocher le statut « confirmé ».
      const hotes = new Set(
        fact.corroborations
          .map((source) => hostOf(source.url))
          .filter((host): host is string => host !== undefined),
      );
      if (hotes.size < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["corroborations"],
          message:
            "Un fait « confirmé » exige deux sources INDÉPENDANTES (deux domaines distincts). Sans elles, le statut est « precaution ».",
        });
      }
    }

    if (fact.status === "refute" && fact.contradiction === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["contradiction"],
        message: "Un fait réfuté doit dire CE QUI le réfute, sinon la réfutation est une opinion.",
      });
    }
  });
export type CrossCheckedFact = z.output<typeof crossCheckedFactSchema>;

/** `R3-verificateur-croise` — le rapport de recoupement de la base de faits. */
export const crossCheckReportSchema = z
  .object({
    /**
     * `.min(1)` ici, contrairement à R2 : on n'appelle R3 que sur une base de faits déjà
     * remplie. Un rapport de recoupement vide signifierait que l'étape a tourné à vide, ce
     * qui doit échouer bruyamment plutôt que passer pour un feu vert.
     */
    facts: z.array(crossCheckedFactSchema).min(1),
    /** Faits qu'aucune seconde source ne vient étayer — l'aveu, pas l'invention. */
    notFound: z.array(unfoundClaimSchema).default([]),
    sources: z.array(researchSourceSchema).min(1),
  })
  .strict();
export type CrossCheckReport = z.output<typeof crossCheckReportSchema>;

/* ---------------------------------------------------- R4 — chasseur-histoires */

/**
 * L'effet visé par une histoire. Fermé, parce que E2 (ouverture de pièce) choisit ses
 * histoires par effet recherché : sur du texte libre, « étonnement », « surprise » et
 * « stupeur » seraient trois catégories pour une seule.
 */
export const STORY_EMOTIONS = [
  "surprise",
  "empathie",
  "indignation",
  "admiration",
  "peur",
  "humour",
] as const;
export const storyEmotionSchema = z.enum(STORY_EMOTIONS);
export type StoryEmotion = (typeof STORY_EMOTIONS)[number];

/** Une histoire VRAIE, avec la source qui permet de le vérifier. */
export const trueStorySchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    /**
     * Le récit. `min(80)` : une histoire tient en un paragraphe. Sous ce seuil, ce n'est plus
     * une histoire mais une allusion — et une allusion ne se raconte pas en ouverture de
     * pièce, elle s'y résume en une ligne qui ne fait rien sentir.
     */
    summary: z.string().min(80),
    /** Qui vit la scène. « Une entreprise » n'est pas un protagoniste, c'est un décor. */
    protagonist: z.string().min(1),
    /** Quand — approximatif accepté, absent accepté, inventé jamais. */
    when: z.string().min(1).optional(),
    /** Le concept que l'histoire rend concret : sans lui, c'est une anecdote décorative. */
    illustrates: z.string().min(1),
    /** La première phrase, celle qui accroche. */
    hook: z.string().min(1),
    emotion: storyEmotionSchema,
    /** Une histoire sans source est une histoire inventée : la source est REQUISE. */
    source: researchSourceSchema,
  })
  .strict();
export type TrueStory = z.output<typeof trueStorySchema>;

/**
 * `R4-chasseur-histoires` — la réserve d'histoires vraies du livre.
 *
 * `.min(10)` : l'annexe 99 (« L'histoire porteuse ») veut une histoire par chapitre, et J6
 * refuse tout passage de plus de 600 mots sans histoire. Une réserve plus courte que le
 * sommaire condamne l'écriture à réutiliser deux fois la même.
 */
export const storyHuntSchema = z
  .object({
    stories: z.array(trueStorySchema).min(10),
    notFound: z.array(unfoundClaimSchema).default([]),
    sources: z.array(researchSourceSchema).min(1),
  })
  .strict()
  .superRefine((chasse, ctx) => {
    const vus = new Set<string>();
    chasse.stories.forEach((story, index) => {
      if (vus.has(story.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["stories", index, "id"],
          message: `Identifiant d'histoire en double : « ${story.id} ».`,
        });
      }
      vus.add(story.id);
    });
  });
export type StoryHunt = z.output<typeof storyHuntSchema>;

/* ----------------------------------------------------- R5 — banque-analogies */

/** Une analogie retenue, c'est-à-dire une analogie qui a PASSÉ le test de l'enfant de 10 ans. */
export const analogySchema = z
  .object({
    /** Le concept à faire comprendre. */
    concept: z.string().min(1),
    /** L'image du quotidien. */
    analogy: z.string().min(10),
    /** Ce qui correspond à quoi : sans la correspondance, l'image est jolie et muette. */
    mapping: z.string().min(1),
    /**
     * Où l'analogie cesse d'être juste. Champ OBLIGATOIRE, et c'est le plus important de
     * tous : une analogie qu'on croit exacte partout devient une croyance fausse chez le
     * lecteur, et le livre a alors enseigné une erreur en croyant expliquer.
     */
    limit: z.string().min(1),
    /** Domaine du quotidien mobilisé : cuisine, voiture, jardin, école, sport… */
    domain: z.string().min(1),
    /**
     * Le critère de l'annexe 99 C.2 : « un enfant de 10 ans visualise immédiatement ».
     * `z.literal(true)` et non `z.boolean()` : la banque ne contient QUE des analogies
     * retenues. Une analogie qui échoue au test n'a pas à y figurer avec un drapeau à
     * `false` — elle va dans `rejected`, avec sa raison. Un tableau où l'on doit filtrer les
     * bonnes entrées finit toujours par être lu sans filtre.
     */
    childTest: z.literal(true),
  })
  .strict();
export type Analogy = z.output<typeof analogySchema>;

/** Une analogie écartée. On la garde pour ne pas la reproposer au prochain livre. */
export const rejectedAnalogySchema = z
  .object({
    concept: z.string().min(1),
    analogy: z.string().min(1),
    /** Pourquoi elle échoue : trop abstraite, culturellement située, fausse au fond… */
    reason: z.string().min(1),
  })
  .strict();
export type RejectedAnalogy = z.output<typeof rejectedAnalogySchema>;

/**
 * `R5-banque-analogies` — « 30+ analogies du quotidien » (annexe 99 C.2). Le seuil vit dans
 * le schéma : c'est le genre de nombre qu'un modèle ramène spontanément à douze.
 */
export const analogyBankSchema = z
  .object({
    analogies: z.array(analogySchema).min(30),
    rejected: z.array(rejectedAnalogySchema).default([]),
    /**
     * R5 vérifie sur le web que l'objet du quotidien invoqué fonctionne bien comme décrit —
     * une analogie fausse sur le monde réel est un faux fait déguisé en pédagogie — et que
     * l'image n'est pas la métaphore signature d'un auteur connu.
     */
    sources: z.array(researchSourceSchema).min(1),
  })
  .strict()
  .superRefine((banque, ctx) => {
    // La même image servie pour deux concepts différents ne les distingue plus : le lecteur
    // range les deux idées au même endroit. Trente analogies dont dix sont « c'est comme une
    // recette de cuisine » n'en font que vingt et une.
    const vues = new Set<string>();
    banque.analogies.forEach((entree, index) => {
      const normalisee = entree.analogy.trim().toLowerCase().replace(/\s+/g, " ");
      if (vues.has(normalisee)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["analogies", index, "analogy"],
          message: `Analogie répétée : « ${entree.analogy} ». Deux concepts rangés sous la même image se confondent.`,
        });
      }
      vues.add(normalisee);
    });
  });
export type AnalogyBank = z.output<typeof analogyBankSchema>;

/* ------------------------------------------------------- R6 — corpus-marque */

/** Une étape de la méthode AXION. */
export const brandMethodStepSchema = z
  .object({
    /** Rang de l'étape, à partir de 1 — une méthode dont l'ordre flotte n'est pas une méthode. */
    order: z.number().int().finite().min(1).max(20),
    name: z.string().min(1),
    /** Ce que l'étape sert à obtenir. */
    goal: z.string().min(1),
    /** Ce qu'elle produit de concret. Sans livrable, l'étape est un slogan. */
    deliverable: z.string().min(1),
  })
  .strict();
export type BrandMethodStep = z.output<typeof brandMethodStepSchema>;

/** Un cas client, tiré du corpus — jamais imaginé pour faire nombre. */
export const brandCaseSchema = z
  .object({
    title: z.string().min(1),
    /** Secteur, taille, point de départ. */
    context: z.string().min(1),
    problem: z.string().min(1),
    intervention: z.string().min(1),
    /** Le résultat tel que le corpus le formule, sans l'arrondir vers le haut. */
    result: z.string().min(1),
    /** Citation client, si et seulement si elle figure dans le corpus. */
    quote: z.string().min(1).optional(),
    /**
     * Vrai si le client est anonymisé. Le champ est REQUIS : publier le nom d'un client dans
     * un livre imprimé est irréversible, et l'oubli par défaut se ferait toujours du mauvais
     * côté.
     */
    anonymised: z.boolean(),
  })
  .strict();
export type BrandCase = z.output<typeof brandCaseSchema>;

/** `R6-corpus-marque` — le corpus Axion-IA structuré, prêt à être injecté dans l'écriture. */
export const brandCorpusSchema = z
  .object({
    method: z
      .object({
        name: z.string().min(1),
        /** Ce que la méthode promet, en une phrase tenable. */
        promise: z.string().min(1),
        steps: z.array(brandMethodStepSchema).min(1),
      })
      .strict(),
    cases: z.array(brandCaseSchema).default([]),
    positioning: z
      .object({
        audience: z.string().min(1),
        problem: z.string().min(1),
        offer: z.string().min(1),
        /** Preuves concrètes tirées du corpus : chiffres, références, réalisations. */
        proof: z.array(z.string().min(1)).default([]),
        /**
         * Ce qu'Axion-IA ne fait PAS. docs/09 §6 bis : « la page qui se proclame référence
         * prouve exactement l'inverse » — dire ses limites est ce qui rend le reste croyable.
         */
        outOfScope: z.array(z.string().min(1)).default([]),
      })
      .strict(),
    tone: z
      .object({
        /** Traits de voix de la marque, tels que le corpus les montre. */
        traits: z.array(z.string().min(1)).min(1),
        /** Mots et tournures bannis — « leader », « n°1 », « révolutionnaire » (docs/09 §6 bis). */
        banned: z.array(z.string().min(1)).default([]),
      })
      .strict(),
    /**
     * Ce que le corpus NE DIT PAS. C'est le pendant de `notFound` côté R1-R5 : sans cet
     * endroit où déclarer un manque, un prompt sommé de structurer un positionnement complet
     * comblerait les trous en inventant la marque de son commanditaire.
     */
    gaps: z.array(z.string().min(1)).default([]),
  })
  .strict()
  .superRefine((corpus, ctx) => {
    // Deux étapes de même rang : la méthode ne s'énonce plus dans un ordre, et le fil rouge du
    // livre de marque (annexe 99 L.2) part en morceaux d'un chapitre à l'autre.
    const rangs = new Set<number>();
    corpus.method.steps.forEach((step, index) => {
      if (rangs.has(step.order)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["method", "steps", index, "order"],
          message: `Deux étapes portent le rang ${step.order} : la méthode n'a plus d'ordre.`,
        });
      }
      rangs.add(step.order);
    });
  });
export type BrandCorpus = z.output<typeof brandCorpusSchema>;
