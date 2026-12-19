/**
 * Les 46 `JudgeDefinition` : (17 juges + 5 fiction + J18-maquette, D-090) × 2 langues
 * (docs/03 §3, docs/08 §1, annexe 99 D.1).
 *
 * docs/08 §2 impose des **grilles ancrées** : « chaque note est définie par des exemples
 * concrets ("6/10 = un lecteur motivé finit le chapitre mais ne le recommande pas"), pas
 * par des adjectifs ». Chaque critère porte donc au moins trois ancres chiffrées.
 *
 * La version anglaise n'est PAS une copie : docs/08 §1 précise que J1-EN est calibré sur
 * les listes de fréquence de l'anglais et que J9 devient « Juge Langue anglaise » avec
 * ses propres règles typographiques.
 */

import type { JudgeRubric, Locale } from "@bookforge/shared";
import { DEFAULT_JUDGE_THRESHOLD, judgeRubricSchema } from "@bookforge/shared";

export interface JudgeSeed {
  key: string;
  language: Locale;
  name: string;
  rubric: JudgeRubric;
  blocking: boolean;
  version: number;
}

/** Cibles usuelles : un juge de chapitre relit aussi le manuscrit complet (docs/08 §3). */
const CHAPTER_AND_BOOK = ["chapter_version", "book"] as const;

interface JudgeSpec {
  key: string;
  blocking: boolean;
  /** Seuil surchargeant {@link DEFAULT_JUDGE_THRESHOLD} (docs/08 §1). */
  threshold?: number;
  minCharges?: number;
  targets?: readonly ("chapter_version" | "book" | "asset" | "audio_segment" | "artifact")[];
  comparative?: boolean;
  multimodal?: boolean;
  fr: { name: string; mission: string; criteria: CriterionSpec[] };
  en: { name: string; mission: string; criteria: CriterionSpec[] };
}

interface CriterionSpec {
  key: string;
  label: string;
  weight?: number;
  /** Ancres : [note, signification concrète]. Au moins trois par critère. */
  anchors: [number, string][];
}

function buildRubric(spec: JudgeSpec, locale: Locale): JudgeRubric {
  const side = locale === "fr" ? spec.fr : spec.en;
  return judgeRubricSchema.parse({
    mission: side.mission,
    criteria: side.criteria.map((criterion) => ({
      key: criterion.key,
      label: criterion.label,
      weight: criterion.weight ?? 1,
      anchors: criterion.anchors.map(([score, meaning]) => ({ score, meaning })),
    })),
    threshold: spec.threshold ?? DEFAULT_JUDGE_THRESHOLD,
    minCharges: spec.minCharges ?? 3,
    targets: spec.targets ?? CHAPTER_AND_BOOK,
    comparative: spec.comparative ?? false,
    multimodal: spec.multimodal ?? false,
  });
}

/* ------------------------------------------------------------------ les 17 juges */

const JUDGE_SPECS: readonly JudgeSpec[] = [
  {
    key: "J1-enfant",
    blocking: true,
    // « ✔ (9/10 si le titre promet la simplicité) » — surcharge par moule/options.
    comparative: true,
    fr: {
      name: "Juge Enfant de 10 ans (« Léo »)",
      mission:
        "Simuler un lecteur de 10 ans : citer chaque phrase incomprise, et mesurer longueur des phrases, mots rares, densité de concepts. Tout le livre doit être compréhensible sans bagage technique.",
      criteria: [
        {
          key: "comprehension",
          label: "Compréhension immédiate",
          weight: 0.5,
          anchors: [
            [
              3,
              "Plus de cinq phrases par page sont incompréhensibles sans relire, ou le sujet n'est dit que par métaphore.",
            ],
            [6, "Une ou deux phrases par page demandent une relecture."],
            [
              9,
              "Tout se comprend à la première lecture, y compris les passages techniques ; dès les 80 premiers mots, on peut dire de quoi parle le livre.",
            ],
          ],
        },
        {
          key: "phrases",
          label: "Longueur et simplicité des phrases",
          weight: 0.25,
          anchors: [
            [3, "Phrases de plus de 30 mots fréquentes, plusieurs idées par phrase."],
            [6, "Moyenne autour de 18 mots, quelques phrases dépassent 25 mots."],
            [9, "Moyenne de 12 mots, jamais plus de 25 (annexe 99 D.3)."],
          ],
        },
        {
          key: "concepts",
          label: "Densité de concepts nouveaux",
          weight: 0.25,
          anchors: [
            [3, "Plusieurs concepts neufs par page, sans analogie."],
            [6, "Un concept neuf par page, l'analogie arrive après le mot exact."],
            [9, "Un concept neuf par page, précédé de son analogie du quotidien."],
          ],
        },
      ],
    },
    en: {
      name: "Ten-Year-Old Reader Judge (“Leo”)",
      mission:
        "Read as a ten-year-old would: quote every sentence you could not follow, and measure sentence length, rare words (English frequency lists) and density of new concepts. The whole book must be understandable with no technical background.",
      criteria: [
        {
          key: "comprehension",
          label: "Immediate comprehension",
          weight: 0.5,
          anchors: [
            [
              3,
              "More than five sentences per page cannot be followed without rereading, or the subject is only given through a metaphor.",
            ],
            [6, "One or two sentences per page require a second pass."],
            [
              9,
              "Everything lands on first reading, technical passages included; within the first 80 words, one can say what the book is about.",
            ],
          ],
        },
        {
          key: "sentences",
          label: "Sentence length and simplicity",
          weight: 0.25,
          anchors: [
            [3, "Sentences over 30 words are common; several ideas per sentence."],
            [6, "Average near 18 words; some sentences exceed 25."],
            [9, "Average of 12 words, never above 25."],
          ],
        },
        {
          key: "concepts",
          label: "Density of new concepts",
          weight: 0.25,
          anchors: [
            [3, "Several new concepts per page, no analogy offered."],
            [6, "One new concept per page; the analogy comes after the term."],
            [9, "One new concept per page, introduced by an everyday analogy first."],
          ],
        },
      ],
    },
  },
  {
    key: "J2-anti-jargon",
    blocking: true,
    fr: {
      name: "Juge Anti-jargon",
      mission:
        "Zéro terme technique non expliqué par une analogie dans la même page. Appliquer la liste noire compilée pour ce livre.",
      criteria: [
        {
          key: "termes-non-expliques",
          label: "Termes techniques non expliqués",
          anchors: [
            [3, "Plus de trois termes de la liste noire utilisés tels quels."],
            [6, "Un terme technique expliqué une page plus loin, pas sur place."],
            [9, "Chaque terme technique est reformulé ou imagé dans la même page."],
          ],
        },
        {
          key: "analogies",
          label: "Qualité des reformulations",
          anchors: [
            [3, "Les reformulations utilisent d'autres termes techniques."],
            [6, "Reformulations correctes mais abstraites."],
            [9, "Chaque reformulation s'appuie sur une situation du quotidien."],
          ],
        },
        {
          key: "constance",
          label: "Constance terminologique",
          anchors: [
            [3, "Le même concept est désigné par trois mots différents."],
            [6, "Une dérive terminologique ponctuelle."],
            [
              9,
              "Un concept = un mot, celui de la bible, partout. Réexpliquer ce mot avec le mot courant n'est pas une dérive.",
            ],
          ],
        },
      ],
    },
    en: {
      name: "Anti-Jargon Judge",
      mission:
        "No technical term may appear without a same-page plain-language explanation. Enforce this book's compiled blocklist.",
      criteria: [
        {
          key: "unexplained-terms",
          label: "Unexplained technical terms",
          anchors: [
            [3, "More than three blocklisted terms used as-is."],
            [6, "One technical term explained a page later, not on the spot."],
            [9, "Every technical term is reframed or illustrated on the same page."],
          ],
        },
        {
          key: "analogies",
          label: "Quality of plain-language rewording",
          anchors: [
            [3, "Rewordings rely on further technical terms."],
            [6, "Rewordings are correct but abstract."],
            [9, "Every rewording rests on an everyday situation."],
          ],
        },
        {
          key: "consistency",
          label: "Terminological consistency",
          anchors: [
            [3, "The same concept is named three different ways."],
            [6, "One isolated terminology drift."],
            [9, "One concept, one word — the bible's word — everywhere."],
          ],
        },
      ],
    },
  },
  {
    key: "J3-exactitude",
    blocking: true,
    fr: {
      name: "Juge Exactitude",
      mission:
        "Croiser chaque affirmation avec la FactBase. Toute statistique, date ou nom sans source est une faute majeure.",
      criteria: [
        {
          key: "sources",
          label: "Affirmations sourcées",
          weight: 0.6,
          anchors: [
            [3, "Plusieurs chiffres ou dates sans aucune source."],
            [6, "Une affirmation chiffrée non sourcée subsiste."],
            [9, "Chaque affirmation vérifiable renvoie à un fait de la FactBase."],
          ],
        },
        {
          key: "fidelite",
          label: "Fidélité à la source",
          weight: 0.4,
          anchors: [
            [3, "Un chiffre est déformé ou sorti de son contexte."],
            [6, "Une nuance de la source est perdue dans la reformulation."],
            [9, "Chaque reprise respecte le sens et la portée de la source."],
          ],
        },
      ],
    },
    en: {
      name: "Accuracy Judge",
      mission:
        "Cross-check every claim against the FactBase. Any statistic, date or name without a source is a major fault.",
      criteria: [
        {
          key: "sources",
          label: "Sourced claims",
          weight: 0.6,
          anchors: [
            [3, "Several figures or dates carry no source at all."],
            [6, "One unsourced quantified claim remains."],
            [9, "Every checkable claim maps to a FactBase entry."],
          ],
        },
        {
          key: "faithfulness",
          label: "Faithfulness to the source",
          weight: 0.4,
          anchors: [
            [3, "A figure is distorted or taken out of context."],
            [6, "A nuance of the source is lost in the rewording."],
            [9, "Every restatement preserves the meaning and scope of its source."],
          ],
        },
      ],
    },
  },
  {
    key: "J4-coherence",
    blocking: true,
    fr: {
      name: "Juge Cohérence",
      mission:
        "Traquer les contradictions entre chapitres, les promesses du contrat de lecture non tenues, et la terminologie qui dérive.",
      criteria: [
        {
          key: "contradictions",
          label: "Contradictions internes",
          anchors: [
            [3, "Deux passages affirment le contraire l'un de l'autre."],
            [6, "Une tension non résolue entre deux chapitres."],
            [9, "Aucune contradiction ; les nuances sont explicitées."],
          ],
        },
        {
          key: "promesses",
          label: "Promesses tenues (contrat de lecture S5)",
          anchors: [
            [3, "Deux promesses du contrat ne sont jamais honorées."],
            [6, "Une promesse est honorée partiellement."],
            [9, "Chaque promesse du contrat est tenue et identifiable."],
          ],
        },
        {
          key: "terminologie",
          label: "Stabilité de la terminologie",
          anchors: [
            [3, "La terminologie dérive dans la moitié du livre."],
            [6, "Une dérive isolée."],
            [9, "Terminologie strictement conforme à la bible."],
          ],
        },
      ],
    },
    en: {
      name: "Consistency Judge",
      mission:
        "Hunt contradictions across chapters, unmet reading-contract promises, and drifting terminology.",
      criteria: [
        {
          key: "contradictions",
          label: "Internal contradictions",
          anchors: [
            [3, "Two passages state the opposite of each other."],
            [6, "One unresolved tension between two chapters."],
            [9, "No contradiction; nuances are made explicit."],
          ],
        },
        {
          key: "promises",
          label: "Promises kept (reading contract S5)",
          anchors: [
            [3, "Two contract promises are never honoured."],
            [6, "One promise is only partly honoured."],
            [9, "Every promise is kept and identifiable."],
          ],
        },
        {
          key: "terminology",
          label: "Terminology stability",
          anchors: [
            [3, "Terminology drifts through half the book."],
            [6, "One isolated drift."],
            [9, "Terminology strictly matches the bible."],
          ],
        },
      ],
    },
  },
  {
    key: "J5-anti-redondance",
    blocking: true,
    fr: {
      name: "Juge Anti-redondance",
      mission:
        "Détecter idées, exemples et formules répétés à l'intérieur d'un chapitre et entre tous les couples de chapitres. La phrase clé du livre revient environ trois fois, au début, au milieu et à la fin, chaque fois dans une situation neuve. Un rappel d'une phrase est permis dans tout chapitre ; une histoire ou une explication entière répétée est une redite à corriger. Un rappel d'ouverture de deux phrases au plus n'est pas une redondance. De même, la phrase clé voulue n'est pas une redite, et la courte réexplication d'un mot maison n'est pas une redite.",
      criteria: [
        {
          key: "idees",
          label: "Idées recyclées",
          anchors: [
            [
              3,
              "Trois idées sont resservies sans apport nouveau (la phrase clé voulue et la courte réexplication d'un mot maison ne comptent pas).",
            ],
            [6, "Une idée réapparaît sans progression."],
            [9, "Chaque reprise sert une progression explicite."],
          ],
        },
        {
          key: "formules",
          label: "Formules répétées",
          anchors: [
            [
              3,
              "Une même formulation ordinaire (hors phrase clé voulue et réexplication d'un mot maison) revient mot pour mot plus de deux fois.",
            ],
            [
              6,
              "Une formulation ordinaire, qui n'est ni la phrase clé voulue ni la courte réexplication d'un mot maison, revient à l'identique une fois.",
            ],
            [
              9,
              "La phrase clé revient environ trois fois, chaque fois dans une situation neuve ; un rappel d'une phrase est permis.",
            ],
          ],
        },
        {
          key: "exemples",
          label: "Exemples recyclés",
          anchors: [
            [3, "Le même exemple illustre trois points différents."],
            [6, "Un exemple est réutilisé une fois sans être requalifié."],
            [9, "Chaque exemple sert un point unique, ou est explicitement rappelé."],
          ],
        },
      ],
    },
    en: {
      name: "Anti-Redundancy Judge",
      mission:
        "Detect ideas, examples and phrasings repeated inside a chapter and across every pair of chapters. The key sentence of the book returns about three times, at the start, in the middle and at the end, each time in a new situation. A one-sentence reminder is allowed in any chapter; a whole story or explanation repeated is a redundancy to fix. An opening reminder of two sentences or fewer is not redundancy. Likewise, the intended key sentence is not redundancy, and a short re-explanation of a house word is not redundancy.",
      criteria: [
        {
          key: "ideas",
          label: "Recycled ideas",
          anchors: [
            [
              3,
              "Three ideas are served again with nothing new (the intended key sentence and a short re-explanation of a house word do not count).",
            ],
            [6, "One idea reappears without progression."],
            [9, "Every restatement serves an explicit progression."],
          ],
        },
        {
          key: "phrasings",
          label: "Repeated phrasings",
          anchors: [
            [
              3,
              "The same ordinary wording (apart from the intended key sentence and a house-word re-explanation) recurs verbatim more than twice.",
            ],
            [
              6,
              "An ordinary wording, neither the intended key sentence nor a short re-explanation of a house word, recurs verbatim once.",
            ],
            [
              9,
              "The key sentence returns about three times, each in a new situation; a one-sentence reminder is allowed.",
            ],
          ],
        },
        {
          key: "examples",
          label: "Recycled examples",
          anchors: [
            [3, "The same example illustrates three different points."],
            [6, "One example is reused once without requalification."],
            [9, "Each example serves a single point, or is explicitly called back."],
          ],
        },
      ],
    },
  },
  {
    key: "J6-ennui",
    blocking: true,
    comparative: true,
    fr: {
      name: "Juge Ennui",
      mission:
        "Noter chaque page sur « ai-je envie de tourner la page ? ». Signaler tout passage qui dépasse le seuil de mots sans histoire, exemple ni surprise reçu de S6 avec la grille ; ne jamais en inventer un autre. Sans seuil reçu, juger l'envie de lire, sans compter les mots.",
      criteria: [
        {
          key: "envie",
          label: "Envie de continuer",
          weight: 0.6,
          anchors: [
            [3, "J'ai décroché deux fois dans le chapitre."],
            [6, "Un lecteur motivé finit le chapitre mais ne le recommande pas."],
            [9, "Je tourne la page sans y penser, jusqu'au bout."],
          ],
        },
        {
          key: "plages-arides",
          label: "Plages sans concret",
          weight: 0.4,
          anchors: [
            [
              3,
              "Le seuil reçu de S6 est dépassé de plus de moitié, d'affilée, sans histoire ni exemple.",
            ],
            [6, "Une plage dépasse un peu le seuil reçu de S6 sans concret."],
            [9, "Jamais au-delà du seuil reçu de S6 sans histoire, exemple ou surprise."],
          ],
        },
      ],
    },
    en: {
      name: "Boredom Judge",
      mission:
        "Score every page on “do I want to turn it?”. Flag any stretch that goes past the word threshold with no story, example or surprise received from S6 with the rubric; never invent another one. If no threshold is received, judge the desire to read on, without counting words.",
      criteria: [
        {
          key: "pull",
          label: "Desire to keep reading",
          weight: 0.6,
          anchors: [
            [3, "I disengaged twice within the chapter."],
            [6, "A motivated reader finishes the chapter but would not recommend it."],
            [9, "I turn pages without noticing, all the way through."],
          ],
        },
        {
          key: "dry-stretches",
          label: "Stretches without concreteness",
          weight: 0.4,
          anchors: [
            [
              3,
              "A consecutive stretch exceeds the threshold received from S6 by more than half, with no story or example.",
            ],
            [
              6,
              "One stretch slightly exceeds the threshold received from S6 with nothing concrete.",
            ],
            [9, "Never beyond the threshold received from S6 without story, example or surprise."],
          ],
        },
      ],
    },
  },
  {
    key: "J7-originalite",
    blocking: true,
    comparative: true,
    fr: {
      name: "Juge Originalité",
      mission:
        "Chasser les généralités que contiennent tous les livres du marché sur ce sujet, et exiger l'angle contre-intuitif promis par le positionnement.",
      criteria: [
        {
          key: "generalites",
          label: "Généralités interchangeables",
          anchors: [
            [3, "La moitié du chapitre pourrait figurer dans n'importe quel livre du domaine."],
            [6, "Un développement entier reste générique."],
            [9, "Chaque section porte un angle qu'on ne lit pas ailleurs."],
          ],
        },
        {
          key: "angle",
          label: "Angle contre-intuitif tenu",
          anchors: [
            [3, "L'angle promis est absent du chapitre."],
            [6, "L'angle est mentionné mais pas démontré."],
            [9, "L'angle structure le raisonnement et surprend au moins une fois."],
          ],
        },
      ],
    },
    en: {
      name: "Originality Judge",
      mission:
        "Hunt the generalities every book in this niche already contains, and demand the counter-intuitive angle the positioning promised.",
      criteria: [
        {
          key: "generalities",
          label: "Interchangeable generalities",
          anchors: [
            [3, "Half the chapter could sit in any book on the topic."],
            [6, "One whole section stays generic."],
            [9, "Every section carries an angle you do not read elsewhere."],
          ],
        },
        {
          key: "angle",
          label: "Counter-intuitive angle held",
          anchors: [
            [3, "The promised angle is absent from the chapter."],
            [6, "The angle is mentioned but never demonstrated."],
            [9, "The angle structures the argument and surprises at least once."],
          ],
        },
      ],
    },
  },
  {
    key: "J8-voix-auteur",
    blocking: true,
    fr: {
      name: "Juge Voix d'auteur",
      mission:
        "Comparer au style guide du persona : le livre doit sonner comme UN auteur humain, pas comme un modèle.",
      criteria: [
        {
          key: "fidelite-style",
          label: "Fidélité au style guide",
          anchors: [
            [3, "Le ton contredit le style guide sur plusieurs pages."],
            [6, "Le ton est conforme mais impersonnel."],
            [9, "On reconnaît la voix du persona dans chaque page."],
          ],
        },
        {
          key: "tics-ia",
          label: "Absence de tics de modèle",
          anchors: [
            [3, "Symétries mécaniques, listes réflexes, « il est important de noter »."],
            [6, "Un ou deux tics résiduels."],
            [9, "Aucun tic de modèle ; le rythme est humain et varié."],
          ],
        },
      ],
    },
    en: {
      name: "Author Voice Judge",
      mission:
        "Compare against the persona's style guide: the book must sound like ONE human author, not like a model.",
      criteria: [
        {
          key: "style-fidelity",
          label: "Fidelity to the style guide",
          anchors: [
            [3, "The tone contradicts the style guide over several pages."],
            [6, "The tone complies but stays impersonal."],
            [9, "The persona's voice is recognisable on every page."],
          ],
        },
        {
          key: "model-tics",
          label: "Absence of model tics",
          anchors: [
            [3, "Mechanical symmetry, reflex lists, “it's important to note”."],
            [6, "One or two residual tics."],
            [9, "No model tics; rhythm is human and varied."],
          ],
        },
      ],
    },
  },
  {
    key: "J9-langue",
    blocking: true,
    fr: {
      name: "Juge Langue française",
      mission:
        "Grammaire, typographie française (espaces insécables, guillemets « », tirets cadratins), niveau de langue, tics résiduels.",
      criteria: [
        {
          key: "grammaire",
          label: "Grammaire et orthographe",
          anchors: [
            [3, "Plus de trois fautes par page."],
            [6, "Une faute par page."],
            [9, "Aucune faute ; accords et concordances impeccables."],
          ],
        },
        {
          key: "typographie",
          label: "Typographie française",
          anchors: [
            [3, "Guillemets droits, espaces manquantes avant « : » et « ? »."],
            [6, "Typographie correcte sauf sur les nombres et les tirets."],
            [9, "Espaces insécables, guillemets français, tirets cadratins : tout est juste."],
          ],
        },
      ],
    },
    en: {
      name: "English Language Judge",
      mission:
        "Grammar, English typographic conventions (curly quotes, em dashes without spaces, serial comma policy), register, residual tics.",
      criteria: [
        {
          key: "grammar",
          label: "Grammar and spelling",
          anchors: [
            [3, "More than three errors per page."],
            [6, "One error per page."],
            [9, "No errors; agreement and tense sequences are flawless."],
          ],
        },
        {
          key: "typography",
          label: "English typography",
          anchors: [
            [3, "Straight quotes, French spacing before punctuation left over from the source."],
            [6, "Typography correct except for dashes and numerals."],
            [9, "Curly quotes, em dashes, numerals and units all follow English usage."],
          ],
        },
      ],
    },
  },
  {
    key: "J10-structure",
    blocking: true,
    fr: {
      name: "Juge Structure",
      mission:
        "Équilibre des chapitres (±20 %), progression, qualité des ouvertures, transitions et titres. Bloquer si l'écart au contrat de longueur dépasse ±15 % du total.",
      criteria: [
        {
          key: "equilibre",
          label: "Équilibre des chapitres",
          anchors: [
            [3, "Un chapitre fait le double d'un autre."],
            [6, "Écart de 30 % entre le plus court et le plus long."],
            [9, "Tous les chapitres tiennent dans ±20 % de la cible."],
          ],
        },
        {
          key: "progression",
          label: "Progression",
          anchors: [
            [3, "L'ordre des chapitres pourrait être permuté sans perte."],
            [6, "La progression existe mais n'est pas sensible à la lecture."],
            [
              9,
              "Chaque chapitre se comprend seul, et rappelle en une phrase ce qu'il reprend du précédent.",
            ],
          ],
        },
        {
          key: "ouvertures",
          label: "Ouvertures et titres",
          anchors: [
            [3, "Ouverture en « Dans ce chapitre nous allons »."],
            [6, "Ouverture correcte mais sans accroche."],
            [9, "Chaque ouverture accroche par une histoire ou une question."],
          ],
        },
      ],
    },
    en: {
      name: "Structure Judge",
      mission:
        "Chapter balance (±20%), progression, quality of openings, transitions and titles. Block if the total length deviates more than ±15% from contract.",
      criteria: [
        {
          key: "balance",
          label: "Chapter balance",
          anchors: [
            [3, "One chapter is twice the length of another."],
            [6, "30% gap between shortest and longest."],
            [9, "Every chapter sits within ±20% of target."],
          ],
        },
        {
          key: "progression",
          label: "Progression",
          anchors: [
            [3, "Chapters could be reordered with no loss."],
            [6, "Progression exists but is not felt while reading."],
            [
              9,
              "Each chapter stands on its own, and recalls in one sentence what it takes from the previous one.",
            ],
          ],
        },
        {
          key: "openings",
          label: "Openings and titles",
          anchors: [
            [3, "Opens with “In this chapter we will”."],
            [6, "Correct opening with no hook."],
            [9, "Every opening hooks with a story or a question."],
          ],
        },
      ],
    },
  },
  {
    key: "J11-visuel",
    blocking: true,
    multimodal: true,
    targets: ["asset"],
    minCharges: 1,
    fr: {
      name: "Juge Visuel",
      mission:
        "Regarder chaque image produite : lisibilité, cohérence avec la charte, absence de texte déformé, message compris en 3 secondes, lisibilité en niveaux de gris (e-ink et print N&B).",
      criteria: [
        {
          key: "lisibilite",
          label: "Lisibilité",
          anchors: [
            [3, "Texte illisible ou éléments qui se chevauchent."],
            [6, "Lisible en couleur, confus en niveaux de gris."],
            [9, "Lisible en couleur ET en niveaux de gris, à taille réduite."],
          ],
        },
        {
          key: "message",
          label: "Message compris en 3 secondes",
          anchors: [
            [3, "Le message ne se dégage pas, plus de 7 éléments."],
            [6, "Le message demande une lecture attentive."],
            [9, "Un seul message, saisi immédiatement."],
          ],
        },
        {
          key: "charte",
          label: "Conformité à la charte",
          anchors: [
            [3, "Palette et typographie sans rapport avec la charte."],
            [6, "Charte respectée à l'exception de la typographie."],
            [9, "Palette, typographie et style strictement conformes."],
          ],
        },
      ],
    },
    en: {
      name: "Visual Judge",
      mission:
        "Look at every produced image: legibility, chart conformity, no distorted text, message grasped in 3 seconds, greyscale legibility (e-ink and B&W print).",
      criteria: [
        {
          key: "legibility",
          label: "Legibility",
          anchors: [
            [3, "Unreadable text or overlapping elements."],
            [6, "Readable in colour, confusing in greyscale."],
            [9, "Readable in colour AND greyscale, at reduced size."],
          ],
        },
        {
          key: "message",
          label: "Message grasped in 3 seconds",
          anchors: [
            [3, "No message emerges; more than 7 elements."],
            [6, "The message requires careful reading."],
            [9, "One single message, grasped instantly."],
          ],
        },
        {
          key: "chart",
          label: "Art-direction conformity",
          anchors: [
            [3, "Palette and type unrelated to the chart."],
            [6, "Chart respected except for typography."],
            [9, "Palette, type and style strictly conformant."],
          ],
        },
      ],
    },
  },
  {
    key: "J12-ecoute",
    blocking: true,
    targets: ["audio_segment"],
    fr: {
      name: "Juge Écoute",
      mission:
        "Analyser la transcription re-générée depuis l'audio : mots écorchés, nombres mal lus, sigles mal prononcés, naturel et rythme. (Pipeline audio — V1.1.)",
      criteria: [
        {
          key: "prononciation",
          label: "Prononciation",
          anchors: [
            [3, "Plusieurs noms propres ou sigles écorchés."],
            [6, "Un sigle mal prononcé."],
            [9, "Tout est correctement prononcé, lexique de prononciation appliqué."],
          ],
        },
        {
          key: "rythme",
          label: "Naturel et rythme",
          anchors: [
            [3, "Débit monotone, pauses au mauvais endroit."],
            [6, "Rythme correct mais sans respiration."],
            [9, "On croit entendre un narrateur humain."],
          ],
        },
      ],
    },
    en: {
      name: "Listening Judge",
      mission:
        "Analyse the transcript regenerated from the audio: mangled words, misread numbers, mispronounced acronyms, naturalness and pacing. (Audio pipeline — V1.1.)",
      criteria: [
        {
          key: "pronunciation",
          label: "Pronunciation",
          anchors: [
            [3, "Several proper nouns or acronyms mangled."],
            [6, "One acronym mispronounced."],
            [9, "Everything pronounced correctly; pronunciation lexicon applied."],
          ],
        },
        {
          key: "pacing",
          label: "Naturalness and pacing",
          anchors: [
            [3, "Monotone delivery, pauses in the wrong places."],
            [6, "Correct pacing but no breathing."],
            [9, "It sounds like a human narrator."],
          ],
        },
      ],
    },
  },
  {
    key: "J13-buzz",
    blocking: true,
    targets: ["book"],
    fr: {
      name: "Juge Buzz",
      mission:
        "Verdict final de marketabilité : ce livre a-t-il réuni les ingrédients du bouche-à-oreille ? Inclut la « surlignabilité » — les phrases-choc marquent-elles réellement ?",
      criteria: [
        {
          key: "surlignabilite",
          label: "Surlignabilité",
          anchors: [
            [3, "Aucune phrase qu'on aurait envie de surligner."],
            [6, "Deux ou trois phrases marquantes dans tout le livre."],
            [9, "Deux à trois phrases marquantes par chapitre, intégrées naturellement."],
          ],
        },
        {
          key: "promesse",
          label: "Promesse et ennemi commun",
          anchors: [
            [3, "Ni promesse claire ni angle qui divise."],
            [6, "Promesse claire mais consensuelle."],
            [9, "Promesse nette, ennemi commun identifié, idée contre-intuitive assumée."],
          ],
        },
        {
          key: "partage",
          label: "Envie d'en parler",
          anchors: [
            [3, "Rien à raconter à un ami après lecture."],
            [6, "Une idée à raconter."],
            [9, "Trois idées qu'on a envie de raconter le soir même."],
          ],
        },
      ],
    },
    en: {
      name: "Buzz Judge",
      mission:
        "Final marketability verdict: does this book have the ingredients of word of mouth? Includes “highlightability” — do the signature lines actually land?",
      criteria: [
        {
          key: "highlightability",
          label: "Highlightability",
          anchors: [
            [3, "Not one sentence worth highlighting."],
            [6, "Two or three memorable lines in the whole book."],
            [9, "Two to three memorable lines per chapter, naturally embedded."],
          ],
        },
        {
          key: "promise",
          label: "Promise and common enemy",
          anchors: [
            [3, "Neither a clear promise nor a dividing angle."],
            [6, "Clear but consensual promise."],
            [9, "Sharp promise, identified common enemy, owned counter-intuitive idea."],
          ],
        },
        {
          key: "shareability",
          label: "Urge to talk about it",
          anchors: [
            [3, "Nothing to tell a friend afterwards."],
            [6, "One idea worth retelling."],
            [9, "Three ideas you want to retell the same evening."],
          ],
        },
      ],
    },
  },
  {
    key: "J14-transformation",
    blocking: true,
    fr: {
      name: "Juge Transformation",
      mission:
        "Écrire noir sur blanc ce que le lecteur SAIT ou SAIT FAIRE à la fin du chapitre qu'il ne savait pas avant. Un chapitre sans transformation nette est refusé.",
      criteria: [
        {
          key: "acquis",
          label: "Acquis explicite",
          weight: 0.6,
          anchors: [
            [3, "Impossible de nommer un acquis à la fin du chapitre."],
            [6, "Un acquis, mais flou ou déjà connu du public visé."],
            [9, "Un acquis nommable en une phrase, nouveau pour le public visé."],
          ],
        },
        {
          key: "capacite",
          label: "Capacité d'agir",
          weight: 0.4,
          anchors: [
            [3, "Aucun pas concret proposé."],
            [6, "Un pas concret, mais sans mode d'emploi."],
            [9, "Un pas concret que le lecteur peut faire le jour même."],
          ],
        },
      ],
    },
    en: {
      name: "Transformation Judge",
      mission:
        "State in plain words what the reader KNOWS or CAN DO at the end of the chapter that they could not before. A chapter without clear transformation is rejected.",
      criteria: [
        {
          key: "gain",
          label: "Explicit gain",
          weight: 0.6,
          anchors: [
            [3, "No gain can be named at the end of the chapter."],
            [6, "One gain, but vague or already known to the target reader."],
            [9, "One gain nameable in a sentence, new to the target reader."],
          ],
        },
        {
          key: "capability",
          label: "Ability to act",
          weight: 0.4,
          anchors: [
            [3, "No concrete step offered."],
            [6, "One concrete step, with no instructions."],
            [9, "One concrete step the reader can take the same day."],
          ],
        },
      ],
    },
  },
  {
    key: "J15-tension",
    blocking: true,
    fr: {
      name: "Juge Tension",
      mission:
        "Noter le « tenir en haleine » page par page. Simuler un lecteur du soir : « à quelle page aurais-je posé le livre ? » — la réponse doit être « jamais ».",
      criteria: [
        {
          key: "boucles",
          label: "Boucles ouvertes",
          anchors: [
            [3, "Aucune question en suspens : rien ne tire vers l'avant."],
            [6, "Une boucle ouverte, refermée trop vite."],
            [9, "Toujours au moins une question ouverte qui tire le lecteur."],
          ],
        },
        {
          key: "fins-de-chapitre",
          label: "Fins de chapitre en tremplin",
          anchors: [
            [
              3,
              "Le chapitre se termine par un résumé plat. L'encadré à retenir est exigé et ne compte pas comme résumé plat.",
            ],
            [6, "La fin annonce la suite sans donner envie."],
            [9, "La fin donne envie de commencer le suivant immédiatement."],
          ],
        },
      ],
    },
    en: {
      name: "Tension Judge",
      mission:
        "Score page-turning pull page by page. Simulate a bedtime reader: “at which page would I have put the book down?” — the answer must be “never”.",
      criteria: [
        {
          key: "open-loops",
          label: "Open loops",
          anchors: [
            [3, "No question left hanging: nothing pulls forward."],
            [6, "One open loop, closed too quickly."],
            [9, "Always at least one open question pulling the reader on."],
          ],
        },
        {
          key: "chapter-endings",
          label: "Chapter endings as springboards",
          anchors: [
            [
              3,
              "The chapter ends on a flat summary. The take-away box is required and does not count as a flat summary.",
            ],
            [6, "The ending announces what follows without creating desire."],
            [9, "The ending makes you start the next chapter immediately."],
          ],
        },
      ],
    },
  },
  {
    key: "J16-banc-essai",
    blocking: true,
    targets: ["artifact"],
    minCharges: 1,
    fr: {
      name: "Juge Banc d'Essai",
      mission:
        "Aucun prompt, skill ou automatisation ne figure dans le livre sans avoir été réellement exécuté et validé sur les modèles cibles. Juger les SORTIES obtenues, pas le texte du prompt.",
      criteria: [
        {
          key: "execution",
          label: "Exécution réelle",
          anchors: [
            [3, "Aucun test réel : les sorties montrées sont inventées."],
            [6, "Un seul cas d'entrée testé."],
            [9, "Deux à trois cas d'entrée testés, sorties réelles reproduites dans le livre."],
          ],
        },
        {
          key: "tenue-de-promesse",
          label: "La sortie fait ce que le livre promet",
          anchors: [
            [3, "La sortie ne correspond pas à la promesse de la fiche."],
            [6, "La sortie correspond partiellement."],
            [9, "La sortie fait exactement ce que la fiche annonce, de façon constante."],
          ],
        },
        {
          key: "completude-fiche",
          label: "Complétude de la fiche",
          anchors: [
            [3, "Ni variables, ni exemple, ni erreurs classiques."],
            [6, "Fiche complète sauf les variantes."],
            [
              9,
              "Objectif, prompt copiable, variables, exemple réel, variantes, erreurs classiques.",
            ],
          ],
        },
      ],
    },
    en: {
      name: "Test Bench Judge",
      mission:
        "No prompt, skill or automation appears in the book without having been actually executed and validated on the target models. Judge the OUTPUTS obtained, not the prompt text.",
      criteria: [
        {
          key: "execution",
          label: "Real execution",
          anchors: [
            [3, "No real test: the shown outputs are invented."],
            [6, "Only one input case tested."],
            [9, "Two to three input cases tested; real outputs reproduced in the book."],
          ],
        },
        {
          key: "promise-kept",
          label: "The output does what the book promises",
          anchors: [
            [3, "The output does not match the card's promise."],
            [6, "The output partly matches."],
            [9, "The output does exactly what the card claims, consistently."],
          ],
        },
        {
          key: "card-completeness",
          label: "Card completeness",
          anchors: [
            [3, "No variables, no example, no common mistakes."],
            [6, "Complete card except variants."],
            [9, "Goal, copyable prompt, variables, real example, variants, common mistakes."],
          ],
        },
      ],
    },
  },
  {
    key: "J17-fluidite",
    blocking: true,
    targets: ["book"],
    fr: {
      name: "Juge Fluidité inter-chapitres",
      mission:
        "Ne pas juger les chapitres un par un mais la LECTURE CONTINUE : pour chaque couture (fin du chapitre N + début du N+1), la transition est-elle naturelle, la promesse du tremplin tenue, les rappels dosés, l'énergie de lecture en hausse ? Citer les DEUX passages de chaque couture défaillante.",
      criteria: [
        {
          key: "transition",
          label: "Naturel de la transition",
          anchors: [
            [3, "Rupture de ton ou de sujet entre les deux chapitres."],
            [6, "Transition correcte mais mécanique (« nous venons de voir… »)."],
            [9, "On passe d'un chapitre à l'autre sans sentir la couture."],
          ],
        },
        {
          key: "promesse-tremplin",
          label: "Promesse du tremplin tenue",
          anchors: [
            [3, "Le chapitre suivant ne traite pas ce que la fin du précédent annonçait."],
            [6, "La promesse est tenue tardivement dans le chapitre."],
            [9, "Le chapitre suivant ouvre exactement sur la promesse faite."],
          ],
        },
        {
          key: "rappels",
          label: "Dosage des rappels",
          anchors: [
            [3, "Redite complète du chapitre précédent, ou amnésie totale."],
            [6, "Rappel un peu long ou un peu court."],
            [9, "Le rappel tient en une phrase et suffit."],
          ],
        },
        {
          key: "energie",
          label: "Énergie de lecture",
          anchors: [
            [3, "L'énergie retombe nettement à la couture."],
            [6, "L'énergie se maintient sans monter."],
            [9, "L'énergie monte d'un chapitre à l'autre."],
          ],
        },
      ],
    },
    en: {
      name: "Cross-Chapter Flow Judge",
      mission:
        "Do not judge chapters one by one but CONTINUOUS READING: for each seam (end of chapter N + start of N+1), is the transition natural, the springboard promise kept, the recaps well dosed, the reading energy rising? Quote BOTH passages of every failing seam.",
      criteria: [
        {
          key: "transition",
          label: "Naturalness of the transition",
          anchors: [
            [3, "Break in tone or subject between the two chapters."],
            [6, "Correct but mechanical transition (“as we have just seen…”)."],
            [9, "You move from one chapter to the next without feeling the seam."],
          ],
        },
        {
          key: "springboard",
          label: "Springboard promise kept",
          anchors: [
            [3, "The next chapter does not address what the previous ending announced."],
            [6, "The promise is kept late in the chapter."],
            [9, "The next chapter opens exactly on the promise made."],
          ],
        },
        {
          key: "recaps",
          label: "Recap dosage",
          anchors: [
            [3, "Full repetition of the previous chapter, or total amnesia."],
            [6, "Recap slightly too long or too short."],
            [9, "The recap fits in one sentence and is enough."],
          ],
        },
        {
          key: "energy",
          label: "Reading energy",
          anchors: [
            [3, "Energy clearly drops at the seam."],
            [6, "Energy holds without rising."],
            [9, "Energy rises from one chapter to the next."],
          ],
        },
      ],
    },
  },
];

/* -------------------------------------------------------- les 5 juges fiction */

const FICTION_JUDGE_SPECS: readonly JudgeSpec[] = [
  {
    key: "J-F1-intrigue",
    blocking: true,
    fr: {
      name: "Juge Intrigue",
      mission:
        "Juger la mécanique narrative : enjeu clair, obstacles croissants, retournements préparés, promesse de genre tenue.",
      criteria: [
        {
          key: "enjeu",
          label: "Clarté de l'enjeu",
          anchors: [
            [3, "On ne sait pas ce qui est en jeu dans la scène."],
            [6, "L'enjeu existe mais reste abstrait."],
            [9, "L'enjeu est concret et coûteux pour le personnage."],
          ],
        },
        {
          key: "escalade",
          label: "Escalade des obstacles",
          anchors: [
            [3, "Les obstacles se répètent au même niveau."],
            [6, "Une escalade, puis un plateau."],
            [9, "Chaque obstacle dépasse le précédent."],
          ],
        },
        {
          key: "retournements",
          label: "Retournements préparés",
          anchors: [
            [3, "Le retournement sort de nulle part."],
            [6, "Le retournement est préparé mais prévisible."],
            [9, "Surprenant à la lecture, évident à la relecture."],
          ],
        },
      ],
    },
    en: {
      name: "Plot Judge",
      mission:
        "Judge narrative mechanics: clear stakes, escalating obstacles, set-up reversals, genre promise kept.",
      criteria: [
        {
          key: "stakes",
          label: "Clarity of stakes",
          anchors: [
            [3, "You cannot tell what is at stake in the scene."],
            [6, "Stakes exist but stay abstract."],
            [9, "Stakes are concrete and costly for the character."],
          ],
        },
        {
          key: "escalation",
          label: "Obstacle escalation",
          anchors: [
            [3, "Obstacles repeat at the same level."],
            [6, "One escalation, then a plateau."],
            [9, "Every obstacle exceeds the previous one."],
          ],
        },
        {
          key: "reversals",
          label: "Set-up reversals",
          anchors: [
            [3, "The reversal comes out of nowhere."],
            [6, "The reversal is set up but predictable."],
            [9, "Surprising on first read, obvious on reread."],
          ],
        },
      ],
    },
  },
  {
    key: "J-F2-personnages",
    blocking: true,
    fr: {
      name: "Juge Personnages",
      mission:
        "Juger désir, faille, voix propre et évolution : un personnage doit vouloir quelque chose et changer.",
      criteria: [
        {
          key: "desir",
          label: "Désir et faille",
          anchors: [
            [3, "Le personnage subit sans rien vouloir."],
            [6, "Un désir énoncé mais jamais agi."],
            [9, "Un désir agi, contredit par une faille intime."],
          ],
        },
        {
          key: "voix",
          label: "Voix propre",
          anchors: [
            [3, "Tous les personnages parlent pareil."],
            [6, "Deux voix distinctes, les autres interchangeables."],
            [9, "On reconnaît chaque personnage à sa réplique, sans incise."],
          ],
        },
      ],
    },
    en: {
      name: "Character Judge",
      mission:
        "Judge desire, flaw, distinct voice and change: a character must want something and be altered.",
      criteria: [
        {
          key: "desire",
          label: "Desire and flaw",
          anchors: [
            [3, "The character endures without wanting anything."],
            [6, "A desire is stated but never acted on."],
            [9, "A desire acted on, contradicted by an inner flaw."],
          ],
        },
        {
          key: "voice",
          label: "Distinct voice",
          anchors: [
            [3, "Every character speaks the same way."],
            [6, "Two distinct voices, the rest interchangeable."],
            [9, "You know who speaks from the line alone, without a tag."],
          ],
        },
      ],
    },
  },
  {
    key: "J-F3-continuite",
    blocking: true,
    fr: {
      name: "Juge Continuité",
      mission:
        "Vérifier la bible narrative : chronologie, géographie, détails physiques, règles de l'univers, objets et blessures.",
      criteria: [
        {
          key: "chronologie",
          label: "Chronologie",
          anchors: [
            [3, "Deux événements incompatibles dans le temps."],
            [6, "Une imprécision de durée."],
            [9, "Chronologie vérifiable de bout en bout."],
          ],
        },
        {
          key: "details",
          label: "Détails et règles de l'univers",
          anchors: [
            [3, "Un personnage change d'apparence ou de nom."],
            [6, "Un détail secondaire incohérent."],
            [9, "Tous les détails concordent avec la bible."],
          ],
        },
      ],
    },
    en: {
      name: "Continuity Judge",
      mission:
        "Check the story bible: chronology, geography, physical details, world rules, objects and injuries.",
      criteria: [
        {
          key: "chronology",
          label: "Chronology",
          anchors: [
            [3, "Two events cannot both be true in time."],
            [6, "One imprecision about duration."],
            [9, "Chronology verifiable end to end."],
          ],
        },
        {
          key: "details",
          label: "Details and world rules",
          anchors: [
            [3, "A character changes appearance or name."],
            [6, "One inconsistent secondary detail."],
            [9, "Every detail matches the bible."],
          ],
        },
      ],
    },
  },
  {
    key: "J-F4-emotion",
    blocking: true,
    fr: {
      name: "Juge Émotion",
      mission:
        "Mesurer l'effet réel sur le lecteur : la scène produit-elle l'émotion visée, sans la nommer à la place du lecteur ?",
      criteria: [
        {
          key: "effet",
          label: "Émotion produite",
          anchors: [
            [3, "Aucune émotion ; la scène informe."],
            [6, "L'émotion est comprise mais pas ressentie."],
            [9, "L'émotion est ressentie physiquement à la lecture."],
          ],
        },
        {
          key: "montre-ne-dis-pas",
          label: "Montrer plutôt que nommer",
          anchors: [
            [3, "L'émotion est nommée à la place du lecteur (« il était triste »)."],
            [6, "Alternance de scènes montrées et d'émotions nommées."],
            [9, "L'émotion naît des gestes et des détails, jamais de l'étiquette."],
          ],
        },
      ],
    },
    en: {
      name: "Emotion Judge",
      mission:
        "Measure the real effect on the reader: does the scene produce the intended emotion without naming it on the reader's behalf?",
      criteria: [
        {
          key: "effect",
          label: "Emotion produced",
          anchors: [
            [3, "No emotion; the scene informs."],
            [6, "The emotion is understood but not felt."],
            [9, "The emotion is physically felt while reading."],
          ],
        },
        {
          key: "show-dont-tell",
          label: "Show rather than name",
          anchors: [
            [3, "The emotion is named for the reader (“he was sad”)."],
            [6, "Alternates shown scenes and named emotions."],
            [9, "Emotion arises from gesture and detail, never from a label."],
          ],
        },
      ],
    },
  },
  {
    key: "J-F5-prose",
    blocking: true,
    fr: {
      name: "Juge Prose",
      mission:
        "Juger la phrase elle-même : musicalité, variété des rythmes, justesse des images, absence de remplissage.",
      criteria: [
        {
          key: "rythme",
          label: "Variété du rythme",
          anchors: [
            [3, "Toutes les phrases ont la même longueur et la même structure."],
            [6, "Le rythme varie par endroits."],
            [9, "Le rythme épouse l'action : phrases courtes dans l'urgence, amples ailleurs."],
          ],
        },
        {
          key: "images",
          label: "Justesse des images",
          anchors: [
            [3, "Métaphores usées ou incohérentes entre elles."],
            [6, "Images correctes mais attendues."],
            [9, "Chaque image est neuve et sert la scène."],
          ],
        },
      ],
    },
    en: {
      name: "Prose Judge",
      mission:
        "Judge the sentence itself: musicality, rhythmic variety, precision of imagery, absence of filler.",
      criteria: [
        {
          key: "rhythm",
          label: "Rhythmic variety",
          anchors: [
            [3, "Every sentence has the same length and shape."],
            [6, "Rhythm varies in places."],
            [9, "Rhythm follows the action: short under pressure, ample elsewhere."],
          ],
        },
        {
          key: "imagery",
          label: "Precision of imagery",
          anchors: [
            [3, "Worn or mutually inconsistent metaphors."],
            [6, "Correct but expected images."],
            [9, "Every image is fresh and serves the scene."],
          ],
        },
      ],
    },
  },
  {
    /**
     * J18 — LE JUGE DE MAQUETTE (D-090, demandé par Will après D-087 : « il ne faudrait
     * pas un juge sur la mise en page ? »). Multimodal : il REGARDE des pages intérieures
     * du PDF paginé — ouverture de chapitre, sommaire, page courante, page à figure.
     *
     * NON BLOQUANT à sa naissance : docs/08 §2.3 réserve les seuils à l'humain, et un juge
     * jamais étalonné ne gèle pas un livre. Les contrôles mécaniques de D-087 restent la
     * défense bloquante — le juge voit le LAID, les mesures voient le CASSÉ. Will le
     * promeut (`blocking: true`) après étalonnage.
     */
    key: "J18-maquette",
    blocking: false,
    multimodal: true,
    targets: ["book"],
    minCharges: 1,
    fr: {
      name: "Juge de Maquette",
      mission:
        "Regarder les pages intérieures composées du broché : gris typographique, hiérarchie des niveaux, ouvertures de chapitre, sommaire, assise des figures.",
      criteria: [
        {
          key: "gris",
          label: "Gris typographique",
          anchors: [
            [3, "Lézardes, rivières ou justification qui bâille."],
            [6, "Page régulière mais césures ou espacements perfectibles."],
            [9, "Gris régulier, justification propre, césures discrètes."],
          ],
        },
        {
          key: "hierarchie",
          label: "Hiérarchie des niveaux",
          anchors: [
            [3, "Titres, texte et légendes se confondent."],
            [6, "Niveaux distincts mais rapports de force maladroits."],
            [9, "Chaque niveau se lit au premier regard, sans crier."],
          ],
        },
        {
          key: "ouvertures",
          label: "Ouvertures de chapitre",
          anchors: [
            [3, "Ouverture nue ou déséquilibrée, blancs subis."],
            [6, "Ouverture composée mais blancs mal répartis."],
            [9, "Numéro, titre, lettrine : équilibre de maquette."],
          ],
        },
      ],
    },
    en: {
      name: "Layout Judge",
      mission:
        "Look at the composed interior pages of the paperback: typographic colour, level hierarchy, chapter openings, table of contents, figure placement.",
      criteria: [
        {
          key: "gris",
          label: "Typographic colour",
          anchors: [
            [3, "Rivers, gaps or loose justification."],
            [6, "Even page but hyphenation or spacing could improve."],
            [9, "Even colour, clean justification, discreet hyphenation."],
          ],
        },
        {
          key: "hierarchie",
          label: "Level hierarchy",
          anchors: [
            [3, "Titles, text and captions blur together."],
            [6, "Distinct levels but awkward proportions."],
            [9, "Every level reads at first glance, without shouting."],
          ],
        },
        {
          key: "ouvertures",
          label: "Chapter openings",
          anchors: [
            [3, "Bare or unbalanced opening, accidental whitespace."],
            [6, "Composed opening but whitespace poorly distributed."],
            [9, "Numeral, title, drop cap: a designed balance."],
          ],
        },
      ],
    },
  },
];

/* ------------------------------------------------- les 5 juges de clarté (tâche 5.2) */

/**
 * Cinq juges de la chaîne « clarte-1 » (CONSIGNES-VAGUE-6, 5.2). Ils s'ajoutent aux 23 anciens,
 * sans les toucher. Ce que chacun REÇOIT est décidé par le code qui les appelle, pas ici :
 * `L12-clarte` et `L-lecteur` ne lisent que le texte ; la grille ne cite donc jamais la fiche.
 * Aucun nom d'auteur ou de livre d'inspiration dans une grille.
 *
 * `L-lecteur` conseille sans bloquer tant que l'étalonnage réel n'est pas fait ; les quatre
 * autres bloquent.
 */
const CLARTE_JUDGE_SPECS: readonly JudgeSpec[] = [
  {
    key: "L12-clarte",
    blocking: true,
    minCharges: 2,
    fr: {
      name: "Juge de Clarté dès 12 ans",
      mission:
        "Lire le texte SEUL, comme un lecteur de 12 ans : le sujet est-il nommé tôt, chaque mot technique est-il expliqué à sa première apparition, chaque phrase se comprend-elle du premier coup ? Citer chaque passage qui bloque.",
      criteria: [
        {
          key: "sujet-nomme",
          label: "Sujet nommé tôt",
          anchors: [
            [3, "Après une page, on ignore encore de quoi le chapitre parle."],
            [6, "Le sujet apparaît, mais noyé dans une longue entrée en matière."],
            [9, "Le sujet est nommé dans les premières lignes et reste visible."],
          ],
        },
        {
          key: "mots-expliques",
          label: "Mots expliqués à leur première apparition",
          anchors: [
            [3, "Plusieurs termes techniques jamais définis ou définis bien après."],
            [6, "La plupart sont expliqués, un ou deux restent obscurs."],
            [9, "Chaque mot nouveau est expliqué en une phrase simple, là où il paraît."],
          ],
        },
        {
          key: "phrases",
          label: "Phrases comprises du premier coup",
          anchors: [
            [3, "Phrases longues ou empilées : un collégien relit trois fois."],
            [6, "Phrases claires dans l'ensemble, quelques-unes à relire."],
            [9, "Chaque phrase se comprend à la première lecture."],
          ],
        },
      ],
    },
    en: {
      name: "Plain-Reading Judge (age 12)",
      mission:
        "Read the text ALONE, as a 12-year-old would: is the subject named early, is every technical word explained where it first appears, does each sentence make sense on the first read? Quote every passage that blocks.",
      criteria: [
        {
          key: "sujet-nomme",
          label: "Subject named early",
          anchors: [
            [3, "After a page, you still do not know what the chapter is about."],
            [6, "The subject appears, buried under a long preamble."],
            [9, "The subject is named in the first lines and stays in view."],
          ],
        },
        {
          key: "mots-expliques",
          label: "Words explained at first appearance",
          anchors: [
            [3, "Several technical terms never defined, or defined much later."],
            [6, "Most are explained; one or two stay obscure."],
            [9, "Every new word is explained in one simple sentence, where it appears."],
          ],
        },
        {
          key: "phrases",
          label: "Sentences understood on the first read",
          anchors: [
            [3, "Long or stacked sentences: a schoolchild rereads three times."],
            [6, "Mostly clear, a few sentences need a reread."],
            [9, "Every sentence is understood on the first read."],
          ],
        },
      ],
    },
  },
  {
    key: "H-harmonie",
    blocking: true,
    minCharges: 2,
    fr: {
      name: "Juge d'Harmonie",
      mission:
        "Vérifier que ce chapitre s'accorde avec le reste du livre, d'après la bible, les résumés et la fiche fournis : il reprend ce qui précède, prépare ce qui suit, ne répète pas un autre chapitre et ne contredit rien. Citer les phrases fautives. Règle d'abstention : si la bible, les résumés, la fiche, les faits ou la recette fournis sont vides ou absents, tu n'as rien pour juger. N'attribue alors AUCUNE note favorable : mets 0 à chaque critère avec la raison « NON JUGÉ : contexte absent », ouvre le résumé par « NON JUGÉ » et ne cite que ce qui se vérifie dans le texte.",
      criteria: [
        {
          key: "suite",
          label: "Suite avec les chapitres voisins",
          anchors: [
            [3, "Le chapitre ignore ce qui précède ou annonce ce que le suivant ne fait pas."],
            [6, "L'enchaînement existe mais reste vague."],
            [9, "Reprise nette de la fin précédente, préparation nette de la suite."],
          ],
        },
        {
          key: "repetitions",
          label: "Répétitions entre chapitres",
          anchors: [
            [3, "Une histoire, un exemple ou une explication déjà donnés ailleurs sont refaits."],
            [6, "Quelques redites légères d'un chapitre à l'autre."],
            [9, "Chaque idée, chaque histoire n'apparaît qu'à sa place."],
          ],
        },
        {
          key: "contradictions",
          label: "Contradictions",
          anchors: [
            [3, "Un fait, un nom ou une consigne contredit directement la bible ou un résumé."],
            [6, "Une tension de ton ou de détail, sans contradiction franche."],
            [9, "Aucune contradiction avec la bible, les résumés ou la fiche."],
          ],
        },
      ],
    },
    en: {
      name: "Harmony Judge",
      mission:
        'Check that this chapter fits the rest of the book, using the bible, summaries and chapter sheet provided: it picks up what came before, sets up what follows, does not repeat another chapter and contradicts nothing. Quote the faulty sentences. Abstention rule: if the bible, summaries, chapter sheet, facts or recipe provided are empty or missing, you have nothing to judge against. Then give NO favourable score: put 0 on every criterion with the reason "NOT JUDGED: context missing", open the summary with "NOT JUDGED" and quote only what can be checked in the text.',
      criteria: [
        {
          key: "suite",
          label: "Continuity with neighbouring chapters",
          anchors: [
            [3, "The chapter ignores what precedes or announces what the next does not deliver."],
            [6, "A link exists but stays vague."],
            [9, "Clear pick-up from the previous ending, clear set-up for the next."],
          ],
        },
        {
          key: "repetitions",
          label: "Repetition across chapters",
          anchors: [
            [3, "A story, example or explanation already given elsewhere is redone."],
            [6, "A few light repeats from one chapter to another."],
            [9, "Each idea and story appears only in its place."],
          ],
        },
        {
          key: "contradictions",
          label: "Contradictions",
          anchors: [
            [3, "A fact, name or instruction directly contradicts the bible or a summary."],
            [6, "A tension of tone or detail, no outright contradiction."],
            [9, "No contradiction with the bible, summaries or chapter sheet."],
          ],
        },
      ],
    },
  },
  {
    key: "X-exactitude",
    blocking: true,
    minCharges: 2,
    fr: {
      name: "Juge d'Exactitude des faits",
      mission:
        "Comparer le texte aux faits utilisables et aux statuts d'histoires fournis : aucun fait faux ou réfuté, aucune histoire inventée présentée comme vraie, aucune promesse que le livre ne tient pas. Citer chaque phrase en cause. Règle d'abstention : si la bible, les résumés, la fiche, les faits ou la recette fournis sont vides ou absents, tu n'as rien pour juger. N'attribue alors AUCUNE note favorable : mets 0 à chaque critère avec la raison « NON JUGÉ : contexte absent », ouvre le résumé par « NON JUGÉ » et ne cite que ce qui se vérifie dans le texte.",
      criteria: [
        {
          key: "faits",
          label: "Faits conformes aux faits utilisables",
          anchors: [
            [3, "Un chiffre, une date ou une affirmation est faux ou réfuté."],
            [6, "Faits justes mais une réserve demandée n'est pas respectée."],
            [9, "Chaque fait suit les faits utilisables, avec leurs réserves."],
          ],
        },
        {
          key: "histoires",
          label: "Histoires honnêtes selon leur statut",
          anchors: [
            [3, "Une histoire inventée ou racontée est présentée comme un fait établi."],
            [6, "Statut respecté sauf une annonce trop discrète."],
            [
              9,
              "Histoire inventée annoncée, histoire racontée sans ajout, histoire sourcée fidèle.",
            ],
          ],
        },
        {
          key: "promesses",
          label: "Promesses tenues",
          anchors: [
            [3, "Le texte promet un résultat ou une certitude qu'il ne peut pas donner."],
            [6, "Promesse un peu forte, mais nuancée plus loin."],
            [9, "Aucune promesse que le contenu ne tient pas."],
          ],
        },
      ],
    },
    en: {
      name: "Fact Accuracy Judge",
      mission:
        'Compare the text to the usable facts and story statuses provided: no false or refuted fact, no invented story presented as true, no promise the book does not keep. Quote every sentence at fault. Abstention rule: if the bible, summaries, chapter sheet, facts or recipe provided are empty or missing, you have nothing to judge against. Then give NO favourable score: put 0 on every criterion with the reason "NOT JUDGED: context missing", open the summary with "NOT JUDGED" and quote only what can be checked in the text.',
      criteria: [
        {
          key: "faits",
          label: "Facts match the usable facts",
          anchors: [
            [3, "A figure, date or claim is false or refuted."],
            [6, "Facts are right but a requested caveat is ignored."],
            [9, "Every fact follows the usable facts, caveats included."],
          ],
        },
        {
          key: "histoires",
          label: "Honest stories according to status",
          anchors: [
            [3, "An invented or retold story is presented as established fact."],
            [6, "Status respected except one announcement too discreet."],
            [9, "Invented story announced, retold story untouched, sourced story faithful."],
          ],
        },
        {
          key: "promesses",
          label: "Promises kept",
          anchors: [
            [3, "The text promises a result or certainty it cannot give."],
            [6, "A promise a little strong, qualified later."],
            [9, "No promise the content does not keep."],
          ],
        },
      ],
    },
  },
  {
    key: "V-voix",
    blocking: true,
    minCharges: 2,
    fr: {
      name: "Juge de Voix et de recette",
      mission:
        "Comparer le ton du texte à la voix de l'auteur et à la recette de style fournies (sans nom d'inspiration) : le texte sonne-t-il comme cet auteur, suit-il la recette (ouverture, moteur, place du principe, fin), évite-t-il les tics de machine ? Citer les passages qui dérapent. Règle d'abstention : si la bible, les résumés, la fiche, les faits ou la recette fournis sont vides ou absents, tu n'as rien pour juger. N'attribue alors AUCUNE note favorable : mets 0 à chaque critère avec la raison « NON JUGÉ : contexte absent », ouvre le résumé par « NON JUGÉ » et ne cite que ce qui se vérifie dans le texte.",
      criteria: [
        {
          key: "voix",
          label: "Fidélité à la voix de l'auteur",
          anchors: [
            [3, "Le ton est celui d'une brochure : registre et tournures étrangers à l'auteur."],
            [6, "Voix reconnaissable par endroits, banale ailleurs."],
            [9, "Le texte sonne comme l'auteur de bout en bout."],
          ],
        },
        {
          key: "recette",
          label: "Respect de la recette",
          anchors: [
            [3, "L'ouverture, le moteur ou la fin s'écartent de la recette sans raison."],
            [6, "Recette suivie dans l'ensemble, un temps fort manquant."],
            [9, "Ouverture, moteur, place du principe et fin suivent la recette."],
          ],
        },
        {
          key: "tics",
          label: "Absence de tics de machine",
          anchors: [
            [3, "Formules toutes faites, listes de trois, enthousiasme creux en rafale."],
            [6, "Quelques tics isolés."],
            [9, "Aucun tic repérable."],
          ],
        },
      ],
    },
    en: {
      name: "Voice and Recipe Judge",
      mission:
        'Compare the tone of the text to the author\'s voice and the style recipe provided (no inspiration names): does it sound like this author, follow the recipe (opening, engine, where the principle sits, ending), avoid machine tics? Quote the passages that slip. Abstention rule: if the bible, summaries, chapter sheet, facts or recipe provided are empty or missing, you have nothing to judge against. Then give NO favourable score: put 0 on every criterion with the reason "NOT JUDGED: context missing", open the summary with "NOT JUDGED" and quote only what can be checked in the text.',
      criteria: [
        {
          key: "voix",
          label: "Fidelity to the author's voice",
          anchors: [
            [3, "Brochure tone: register and phrasing foreign to the author."],
            [6, "Recognisable voice in places, bland elsewhere."],
            [9, "The text sounds like the author throughout."],
          ],
        },
        {
          key: "recette",
          label: "Recipe followed",
          anchors: [
            [3, "Opening, engine or ending depart from the recipe for no reason."],
            [6, "Recipe followed overall, one beat missing."],
            [9, "Opening, engine, principle placement and ending follow the recipe."],
          ],
        },
        {
          key: "tics",
          label: "No machine tics",
          anchors: [
            [3, "Stock phrases, lists of three, hollow enthusiasm in bursts."],
            [6, "A few isolated tics."],
            [9, "No visible tic."],
          ],
        },
      ],
    },
  },
  {
    key: "L-lecteur",
    blocking: false,
    minCharges: 1,
    fr: {
      name: "Juge Lecteur",
      mission:
        "Lire le texte SEUL, en simple lecteur : a-t-on envie de continuer, où s'ennuie-t-on ? Citer mot pour mot le passage le plus ennuyeux. Ce juge conseille : il ne bloque pas avant l'étalonnage réel.",
      criteria: [
        {
          key: "envie",
          label: "Envie de continuer",
          anchors: [
            [3, "On décroche avant la fin de la première page."],
            [6, "On lit jusqu'au bout sans impatience ni élan."],
            [9, "On veut lire la suite, une question reste ouverte."],
          ],
        },
        {
          key: "passage-ennuyeux",
          label: "Passage ennuyeux",
          anchors: [
            [3, "Un long passage sans exemple ni image ni enjeu."],
            [6, "Un passage un peu long mais utile."],
            [9, "Aucun passage où l'attention retombe."],
          ],
        },
        {
          key: "rythme",
          label: "Rythme",
          anchors: [
            [3, "Même cadence d'un bout à l'autre, lassante."],
            [6, "Rythme correct, quelques longueurs."],
            [9, "Alternance vive entre idée, exemple et respiration."],
          ],
        },
      ],
    },
    en: {
      name: "Reader Judge",
      mission:
        "Read the text ALONE, as a plain reader: do you want to continue, where do you get bored? Quote word for word the most boring passage. This judge advises: it does not block before real calibration.",
      criteria: [
        {
          key: "envie",
          label: "Wanting to continue",
          anchors: [
            [3, "You drop off before the end of the first page."],
            [6, "You read to the end with neither impatience nor drive."],
            [9, "You want the next part, a question stays open."],
          ],
        },
        {
          key: "passage-ennuyeux",
          label: "Boring passage",
          anchors: [
            [3, "A long stretch with no example, image or stake."],
            [6, "A somewhat long but useful passage."],
            [9, "No passage where attention sags."],
          ],
        },
        {
          key: "rythme",
          label: "Pace",
          anchors: [
            [3, "Same cadence throughout, wearying."],
            [6, "Decent pace, a few drags."],
            [9, "Lively alternation of idea, example and breathing room."],
          ],
        },
      ],
    },
  },
];

/** Les clés des cinq juges de clarté (5.2). */
export const JUGES_CLARTE_CLES = [
  "L12-clarte",
  "H-harmonie",
  "X-exactitude",
  "V-voix",
  "L-lecteur",
] as const;

/** Les 23 juges anciens (17 + 5 fiction + J18-maquette, D-090), toutes langues confondues. */
export const ALL_JUDGE_SPECS: readonly JudgeSpec[] = [...JUDGE_SPECS, ...FICTION_JUDGE_SPECS];

/** Les 28 juges : les 23 anciens, puis les 5 de clarté (5.2). */
export const ALL_JUDGE_SPECS_AVEC_CLARTE: readonly JudgeSpec[] = [
  ...ALL_JUDGE_SPECS,
  ...CLARTE_JUDGE_SPECS,
];

function graines(specs: readonly JudgeSpec[]): JudgeSeed[] {
  return specs.flatMap((spec) =>
    (["fr", "en"] as const).map((language) => ({
      key: spec.key,
      language,
      name: language === "fr" ? spec.fr.name : spec.en.name,
      rubric: buildRubric(spec, language),
      blocking: spec.blocking,
      version: 1,
    })),
  );
}

/** Les 10 définitions de clarté : 5 juges × 2 langues. */
export const JUDGE_SEEDS_CLARTE: readonly JudgeSeed[] = graines(CLARTE_JUDGE_SPECS);

/**
 * Les 56 définitions à seeder : 28 juges × 2 langues (docs/03 §3, docs/08 §1, D-090, 5.2).
 * Les 46 premières sont les anciennes, dans le même ordre qu'avant.
 */
export const JUDGE_SEEDS: readonly JudgeSeed[] = graines(ALL_JUDGE_SPECS_AVEC_CLARTE);
