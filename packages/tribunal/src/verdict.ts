/**
 * Le juge — construction du prompt depuis la grille, appel, validation, et surtout
 * l'anti-complaisance CÂBLÉE de docs/08 §2 : « chaque reproche du verdict doit contenir
 * une citation exacte présente dans le texte cible (vérif par recherche de sous-chaîne
 * normalisée). Citation introuvable → verdict rejeté, juge relancé (1 fois), sinon
 * `schema_error`. »
 *
 * Deux partis pris structurent le fichier :
 *
 * - **La note finale est CALCULÉE, jamais lue.** Le modèle rend une note par critère ;
 *   la moyenne pondérée est faite ici, au dixième. Un modèle qui rend « 8,6 » de moyenne
 *   pour des critères qui donnent 7,9 est exactement le juge complaisant que docs/08
 *   traque — lui demander de faire l'arithmétique, c'est lui demander de se surveiller.
 * - **Les juges sont indépendants** (docs/08 §1) : ils ne voient jamais les prompts
 *   d'écriture ni les verdicts des autres juges. Le prompt est construit UNIQUEMENT depuis
 *   la grille, le texte cible anonyme, le contrat de lecture et — pour les juges
 *   comparatifs — les extraits d'étalonnage autorisés (N.7).
 */

import { z } from "zod";
import { chargeSchema, scoreSchema, type Charge, type JudgeRubric } from "@bookforge/shared";
import type { LlmGateway } from "@bookforge/llm";

/* ================================================================ la charge utile */

/**
 * Ce que le modèle rend. La note globale n'y figure PAS — voir l'en-tête. `strengths`
 * existe pour canaliser la complaisance : un juge qui veut féliciter le fait ici, pas en
 * gonflant les notes.
 */
export const verdictPayloadSchema = z
  .object({
    criterionScores: z
      .array(
        z
          .object({
            criterion: z.string().min(1),
            score: scoreSchema,
            /** Une phrase qui JUSTIFIE la note — pas un adjectif (docs/08 §2). */
            reason: z.string().min(1),
          })
          .strict(),
      )
      .min(1),
    charges: z.array(chargeSchema),
    strengths: z.array(z.string().min(1)).default([]),
    summary: z.string().min(1),
  })
  .strict();
export type VerdictPayload = z.output<typeof verdictPayloadSchema>;

/** Définition minimale d'un juge — la ligne `JudgeDefinition` de la base. */
export interface JudgeInfo {
  key: string;
  language: string;
  name: string;
  rubric: JudgeRubric;
  blocking: boolean;
}

/** Ce qu'un juge reçoit — et RIEN d'autre (indépendance, docs/08 §1). */
export interface JudgeTarget {
  /** Type de cible (docs/08 §3) — repris tel quel dans `Verdict.targetType`. */
  targetType: "chapter_version" | "book" | "asset" | "audio_segment" | "artifact";
  targetId: string;
  /** Le texte jugé, comme MANUSCRIT ANONYME. */
  text: string;
  /** Contrat de lecture (S5) — la promesse contre laquelle on juge. */
  readingContract?: string;
  /** Extraits d'étalonnage autorisés, pour les juges comparatifs seulement (N.7). */
  calibrationExcerpts?: readonly string[];
  /** Contexte additionnel spécifique au juge (coutures pour J17, FactBase pour J3…). */
  extraContext?: string;
}

/* ================================================================== le prompt */

/**
 * Construit le prompt d'un juge depuis sa grille. Aucun gabarit des 57 n'est mobilisé :
 * les juges ne sont pas des prompts d'écriture, et les mêler au catalogue aurait faussé le
 * référentiel (docs/07 §1).
 */
export function buildJudgePrompt(judge: JudgeInfo, target: JudgeTarget): string {
  const rubric = judge.rubric;
  const en = judge.language === "en";

  const criteres = rubric.criteria
    .map((criterion) => {
      const ancres = criterion.anchors
        .map((anchor) => `  - ${anchor.score}/10 = ${anchor.meaning}`)
        .join("\n");
      return `- **${criterion.label}** (clé : ${criterion.key}, poids ${criterion.weight})\n${ancres}`;
    })
    .join("\n");

  /**
   * LA LISTE FERMÉE DES CLÉS, ET LE COMPTE EXACT (D-128).
   *
   * Le format de sortie disait « CHAQUE clé de critère de la grille DOIT apparaître » — vrai,
   * et insuffisant : il ne disait pas COMBIEN DE FOIS, et ne montrait la liste nulle part
   * ailleurs qu'au fil de la grille, noyée dans les ancres de notation. Le 2026-08-15,
   * `J5-anti-redondance` a noté « exemples » DEUX fois sur le chapitre 3, deux tentatives de
   * suite malgré la relance, et le run est mort : `computeScore` refuse à juste titre un
   * critère compté deux fois, qui fausserait la moyenne pondérée.
   *
   * Même famille que D-121 (deux familles de balises listées comme une seule) et D-123 (une
   * liste fermée jamais montrée à celui qui doit la respecter) : la règle était exacte, elle
   * n'était pas suffisante.
   */
  const cles = rubric.criteria.map((criterion) => criterion.key);
  const contrainteCles = en
    ? `The criterion keys are EXACTLY these ${cles.length}: ${cles.join(", ")}. Each appears ONCE and only once in criterionScores — ${cles.length} entries, no more, no less. A criterion scored twice gets the whole verdict rejected.`
    : `Les clés de critère sont EXACTEMENT celles-ci, au nombre de ${cles.length} : ${cles.join(", ")}. Chacune apparaît UNE FOIS et une seule dans criterionScores — ${cles.length} entrées, ni plus ni moins. Un critère noté deux fois fait rejeter le verdict entier.`;

  const blocs: string[] = [
    `# ${judge.name}`,
    `## MISSION\n${rubric.mission}`,
    `## GRILLE — note chaque critère de 0 à 10, au dixième, en t'ancrant sur les exemples\n${criteres}\n\n${contrainteCles}`,
    en
      ? `## OBLIGATION DE CHARGE\nYou MUST produce at least ${rubric.minCharges} precise reproaches. Each reproach MUST include an EXACT quote copied verbatim from the target text — it will be checked mechanically by substring search, and a verdict with an unfindable quote is rejected. Locate each quote (chapter, paragraph).`
      : `## OBLIGATION DE CHARGE\nTu DOIS produire au moins ${rubric.minCharges} reproches précis. Chaque reproche DOIT contenir une citation EXACTE copiée verbatim du texte cible — elle sera vérifiée mécaniquement par recherche de sous-chaîne, et un verdict dont une citation est introuvable est rejeté. Localise chaque citation (chapitre, paragraphe).`,
  ];

  if (target.readingContract !== undefined && target.readingContract.length > 0) {
    blocs.push(`## CONTRAT DE LECTURE (la promesse faite au lecteur)\n${target.readingContract}`);
  }
  if (rubric.comparative && (target.calibrationExcerpts?.length ?? 0) > 0) {
    // Jugement comparatif (docs/08 §2, annexe D.2) : « meilleur ou moins bon que ceci, et
    // pourquoi ». Seuls les extraits AUTORISÉS circulent (N.7).
    blocs.push(
      `## EXTRAITS DE RÉFÉRENCE — note le texte CONTRE ceux-ci : meilleur ou moins bon, et pourquoi\n${(
        target.calibrationExcerpts ?? []
      )
        .map((excerpt, index) => `### Référence ${index + 1}\n${excerpt}`)
        .join("\n\n")}`,
    );
  }
  if (target.extraContext !== undefined && target.extraContext.length > 0) {
    blocs.push(`## CONTEXTE SPÉCIFIQUE\n${target.extraContext}`);
  }

  blocs.push(`## TEXTE CIBLE (manuscrit anonyme)\n${target.text}`);
  blocs.push(
    en
      ? `## OUTPUT FORMAT\nReturn ONLY a JSON object: { "criterionScores": [{ "criterion": "<key>", "score": <0-10, one decimal>, "reason": "…" }], "charges": [{ "criterion": "<key>", "severity": "mineur"|"important"|"majeur", "quote": "<EXACT quote>", "location": "…", "explanation": "…", "suggestion": "…" }], "strengths": ["…"], "summary": "…" }. Every rubric criterion key MUST appear in criterionScores, exactly once. Do NOT compute an overall score — it is computed mechanically.`
      : `## FORMAT DE SORTIE\nRends UNIQUEMENT un objet JSON : { "criterionScores": [{ "criterion": "<clé>", "score": <0-10, un dixième>, "reason": "…" }], "charges": [{ "criterion": "<clé>", "severity": "mineur"|"important"|"majeur", "quote": "<citation EXACTE>", "location": "…", "explanation": "…", "suggestion": "…" }], "strengths": ["…"], "summary": "…" }. CHAQUE clé de critère de la grille DOIT apparaître dans criterionScores, exactement une fois. Ne calcule PAS de note globale — elle est calculée mécaniquement.`,
  );

  return blocs.join("\n\n");
}

/* ========================================================== citations vérifiées */

/**
 * Normalisation pour la recherche de sous-chaîne (docs/08 §2). Volontairement prudente :
 * casse, espaces, apostrophes typographiques, guillemets, tirets et points de suspension —
 * les variations qu'un modèle introduit en RECOPIANT, pas celles qu'il introduit en
 * PARAPHRASANT. Normaliser plus fort (accents, ponctuation entière) laisserait passer des
 * « citations » qui n'en sont pas, et l'anti-complaisance deviendrait décorative.
 */
export function normalizeForQuoteSearch(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[«»“”]/g, '"')
    .replace(/[—–]/g, "-")
    .replace(/…/g, "...")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Longueur minimale d'une citation, en caractères SIGNIFIANTS après normalisation
 * (lettres et chiffres, ponctuation exclue).
 *
 * Sans ce plancher, l'anti-complaisance était contournable par le bas : `chargeSchema`
 * accepte `quote: " "` (un caractère), la normalisation la rend VIDE, et
 * `texte.includes("")` est vrai partout. Un juge complaisant rendait ses trois reproches
 * obligatoires avec des espaces ou des tirets seuls, et le contrôle les VÉRIFIAIT — une
 * obligation de charge décorative, très exactement ce que docs/08 §2 interdit.
 */
export const MIN_QUOTE_SIGNIFICANT_CHARS = 3;

/** Les citations introuvables d'un verdict — vide si tout est vérifié. */
export function findUnverifiableQuotes(charges: readonly Charge[], targetText: string): string[] {
  const cible = normalizeForQuoteSearch(targetText);
  return charges
    .map((charge) => charge.quote)
    .filter((quote) => {
      const normalisee = normalizeForQuoteSearch(quote);
      const signifiants = normalisee.replace(/[^\p{L}\p{N}]/gu, "");
      // Une citation trop courte pour ancrer quoi que ce soit est INTROUVABLE par
      // convention : mécaniquement présente partout, elle ne prouve rien.
      if (signifiants.length < MIN_QUOTE_SIGNIFICANT_CHARS) return true;
      return !cible.includes(normalisee);
    });
}

/* ================================================================ note finale */

/**
 * Moyenne pondérée des critères, arrondie au dixième — le pas de `scoreSchema`.
 *
 * LÈVE si un critère de la grille manque ou si un critère inconnu apparaît : une note
 * calculée sur une grille incomplète serait une note d'une AUTRE grille, présentée sous le
 * même nom.
 */
export function computeScore(rubric: JudgeRubric, payload: VerdictPayload): number {
  const attendus = new Map(rubric.criteria.map((criterion) => [criterion.key, criterion.weight]));
  const vus = new Set<string>();
  let total = 0;
  let poids = 0;

  /**
   * UNE RÉPÉTITION N'EST PAS UN DÉSACCORD (D-136).
   *
   * D-128 a donné à la grille la liste fermée des clés et le compte exact. Le taux de doublons
   * a chuté, il n'est pas tombé à zéro — et le refus coûte un run entier à chaque fois. Le
   * verdict qui a tué le chapitre 8 dit pourquoi l'instruction ne peut pas suffire :
   *
   * ```
   * formules = 4.2  « Plusieurs formulations reviennent mot pour mot… »
   * formules = 4.2  « Doublon de saisie neutralisé : voir l'entrée unique ci-dessus. »
   * ```
   *
   * Le modèle a COMPRIS la relance. Ne pouvant pas retirer ce qu'il avait déjà écrit — une
   * sortie s'ajoute, elle ne se corrige pas —, il a annoté son doublon. Lui redire une
   * troisième fois de ne pas se répéter ne changera rien à cette contrainte-là.
   *
   * On distingue donc les deux cas, et la raison de D-128 tient toujours pour le second :
   *
   * - **scores IDENTIQUES** ⇒ répétition pure. La moyenne pondérée est exactement la même
   *   qu'avec une entrée unique ; l'ignorer ne perd rien et ne masque rien.
   * - **scores DIFFÉRENTS** ⇒ le juge se contredit, et personne ne peut choisir à sa place.
   *   Le verdict est refusé, avec les deux notes dans le message pour que la relance porte.
   */
  const notes = new Map<string, number>();
  for (const entree of payload.criterionScores) {
    const weight = attendus.get(entree.criterion);
    if (weight === undefined) {
      throw new Error(`Critère hors grille : « ${entree.criterion} ».`);
    }
    const deja = notes.get(entree.criterion);
    if (deja !== undefined) {
      if (deja !== entree.score) {
        throw new Error(
          `Critère noté deux fois avec des notes DIFFÉRENTES : « ${entree.criterion} » ` +
            `(${deja} puis ${entree.score}). Ne le noter qu'une fois, sur la note retenue.`,
        );
      }
      continue;
    }
    notes.set(entree.criterion, entree.score);
    vus.add(entree.criterion);
    total += entree.score * weight;
    poids += weight;
  }

  const manquants = [...attendus.keys()].filter((key) => !vus.has(key));
  if (manquants.length > 0) {
    throw new Error(`Critères non notés : ${manquants.join(", ")}.`);
  }
  /* c8 ignore next — `poids` ne peut être nul : la grille exige ≥ 1 critère et weight ≥ 0
     avec au moins un poids positif garanti par le défaut 1 de `rubricCriterionSchema`. */
  if (poids === 0) return 0;
  return Math.round((total / poids) * 10) / 10;
}

/* ==================================================================== l'appel */

export interface JudgeOutcome {
  ok: boolean;
  /** Nature de l'échec de PASSERELLE, quand il y en a un — `quota_exhausted` doit mettre le
   *  run en pause, pas condamner l'étape (docs/06 §5). */
  failureKind?: string;
  /** Motif de la garde d'argent quand l'échec vient d'elle (arrêt d'argent, jamais réveillé seul). */
  motifGarde?: string;
  payload?: VerdictPayload;
  score?: number;
  passed?: boolean;
  /** Ce qui a empêché le verdict — actionnable, jamais un booléen nu. */
  failure?: string;
  /** Citations restées introuvables après la relance (docs/08 §2). */
  unverifiableQuotes?: string[];
}

export interface RunJudgeInput {
  judge: JudgeInfo;
  target: JudgeTarget;
  meta: { runId?: string; stepKey?: string };
  /** Seuil effectif — celui du moule s'il surcharge, sinon celui de la grille. */
  threshold?: number;
}

/**
 * Exécute UN juge : prompt depuis la grille, appel, validation zod par la passerelle,
 * citations vérifiées, relance unique sur citation introuvable.
 *
 * L'obligation de charge (docs/08 §2 : « un jugement sans citations est rejeté ») est
 * contrôlée ICI et non dans le schéma : `minCharges` vient de la grille, et un schéma
 * statique ne peut pas porter une borne par juge.
 */
export async function runJudge(gateway: LlmGateway, input: RunJudgeInput): Promise<JudgeOutcome> {
  const { judge, target } = input;
  const threshold = input.threshold ?? judge.rubric.threshold;
  const prompt = buildJudgePrompt(judge, target);

  let relance: string | undefined;
  for (let tentative = 1; tentative <= 2; tentative += 1) {
    const compiled =
      relance === undefined ? prompt : `${prompt}\n\n## CORRECTION EXIGÉE\n${relance}`;
    const result = await gateway.run<VerdictPayload>({
      promptKey: judge.key,
      compiled,
      // Les juges de fond sont un travail d'opus (docs/05 §3) ; la passerelle résout.
      model: "opus",
      outputSchema: verdictPayloadSchema,
      tools: undefined,
      meta: {
        ...input.meta,
        context: `Tribunal — ${judge.key} (${judge.language}) sur ${target.targetType} ${target.targetId}`,
      },
      priority: "background",
    });

    if (!result.ok) {
      return {
        ok: false,
        failureKind: result.failure.kind,
        ...(result.failure.motif === undefined ? {} : { motifGarde: result.failure.motif }),
        failure: `${result.failure.kind} — ${result.failure.message}`,
      };
    }

    const payload = result.data;

    if (payload.charges.length < judge.rubric.minCharges) {
      // Un juge qui ne trouve rien à redire est SUSPECT (docs/08 §2, « obligation de
      // charge ») : même un bon texte a des reproches mineurs. Relance unique.
      if (tentative === 1) {
        relance =
          `Ton verdict ne contient que ${payload.charges.length} reproche(s) : la grille en ` +
          `exige au moins ${judge.rubric.minCharges}, précis, cités et localisés. Même un texte ` +
          `réussi a des faiblesses mineures — nomme-les.`;
        continue;
      }
      return {
        ok: false,
        failure: `Obligation de charge non tenue après relance : ${payload.charges.length}/${judge.rubric.minCharges} reproches.`,
      };
    }

    const introuvables = findUnverifiableQuotes(payload.charges, target.text);
    if (introuvables.length > 0) {
      if (tentative === 1) {
        relance =
          `Ces citations sont INTROUVABLES dans le texte cible (recherche de sous-chaîne) : ` +
          introuvables.map((quote) => `« ${quote} »`).join(" ; ") +
          `. Recopie des citations EXACTES, verbatim, sans reformuler.`;
        continue;
      }
      return {
        ok: false,
        failure: `Citation(s) introuvable(s) après relance — verdict rejeté (docs/08 §2).`,
        unverifiableQuotes: introuvables,
      };
    }

    let score: number;
    try {
      score = computeScore(judge.rubric, payload);
    } catch (error) {
      if (tentative === 1) {
        relance = `${error instanceof Error ? error.message : String(error)} Note CHAQUE critère de la grille, une seule fois.`;
        continue;
      }
      return {
        ok: false,
        failure: `Grille non couverte après relance : ${error instanceof Error ? error.message : String(error)}`,
      };
    }

    return { ok: true, payload, score, passed: score >= threshold };
  }

  /* c8 ignore next 2 — la boucle rend toujours avant de sortir. */
  return { ok: false, failure: "État impossible : boucle de jugement épuisée sans verdict." };
}
