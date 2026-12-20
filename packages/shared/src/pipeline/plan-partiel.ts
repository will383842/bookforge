/**
 * LES PLANS DE RUNS PARTIELS (docs/15 §1).
 *
 * « Toute mise à jour est un run partiel du même pipeline — même machine à états, même
 * Tribunal, même fabrication. » Ces plans ne sont donc PAS d'autres plans : ce sont des
 * sous-ensembles du plan complet. Écrire un second constructeur à côté du vrai produirait
 * une topologie que rien ne vérifie, alors que c'est le plan de production qu'on exécute.
 *
 * **Le sens de la fermeture, et c'est tout le sujet.** L'intuition dit « prendre l'étape à
 * refaire et ses dépendances » — c'est le mauvais sens. Les dépendances d'un chapitre à
 * réécrire (la stratégie, la recherche, la bible) ont DÉJÀ produit leurs artefacts : les
 * remettre au plan, c'est repayer tout le livre pour un chapitre. Ce qui doit être refait,
 * ce sont les DESCENDANTS : ce qui a été construit à partir de ce qui change. Un chapitre
 * réécrit invalide son jugement, l'assemblage, la fabrication ; il n'invalide pas la
 * recherche qui l'a nourri.
 *
 * C'est ce qui rend vraie la promesse chiffrée de docs/15 §2 : « une mise à jour d'un
 * chapitre sur douze ne coûte qu'un douzième du quota ».
 *
 * **Les trois CIBLAGES, et ce qu'ils ont coûté tant qu'ils n'existaient pas.** Le tableau de
 * docs/15 §1 promet trois périmètres que ce fichier ignorait, mesurés sur le moule « essai »
 * (8 chapitres, 21 visuels, FR+EN). Les pourcentages ci-dessous datent de leur correction et
 * rapportent au plan complet DE L'ÉPOQUE (263,8 points de quota LLM) ; le plan complet vaut
 * **325,8 points** depuis DT-20 (re-mesuré le 2026-08-09), donc les mêmes dépenses pèsent
 * aujourd'hui moins lourd en proportion. Les points absolus, eux, n'ont pas bougé :
 *
 * - « régénération de visuels CHOISIS » : `scope.figKeys` n'était pas lu, les vingt et un
 *   visuels étaient reconçus — 19,8 points (7,5 %) pour une image, contre 3,8 (1,2 %) depuis.
 *   Les deux nombres ont été re-mesurés le 2026-08-09, après DT-20 : le plan complet vaut
 *   désormais 325,8 points de quota (contre 285,8), parce qu'il réserve un créneau de
 *   graphique et un d'illustration PAR VISUEL et non plus un seul de chaque ;
 * - « retraduction des SEULS chapitres FR modifiés » (docs/12 §2) : `scope.chapterPositions`
 *   n'était pas lu pour ce `kind`, le livre anglais entier repassait — 27,5 points (10,4 %),
 *   contre 6,5 (2,5 %) pour un chapitre depuis ;
 * - « re-vérification des faits → réécritures CIBLÉES » : les racines étaient R2 et R3, les
 *   gabarits de la recherche INITIALE, qui refaisaient la recherche puis, par descendance,
 *   l'architecture, la voix, le premier chapitre et les vingt et un visuels — 57,8 points
 *   (21,9 %), contre 8,0 (3,0 %) pour la vérification et 25,0 (9,5 %) avec un chapitre
 *   réécrit. Voir le commentaire de `refresh-facts` pour ce que le pipeline ne sait TOUJOURS
 *   pas faire, et qu'aucune ligne d'ici ne peut inventer.
 */

import { BookForgeError } from "../errors";
import type { MoldConfig } from "../schemas/mold";
import type { LaunchOptions } from "../schemas/launch";
import type { PlannedVisual } from "../schemas/prompts/architecture";
import type { RunKind, RunPlan, RunPlanStep, RunScope } from "../schemas/pipeline";
import { runPlanSchema } from "../schemas/pipeline";
import { buildRunPlan } from "./plan";
import { validatePlan } from "./dag";

/**
 * La CORRESPONDANCE entre une figure et son étape — ce qu'il faut fournir pour cibler.
 *
 * Le plan NUMÉROTE les visuels (`I2:visuel:1..N`) parce qu'il est construit au lancement,
 * avant qu'A5 n'existe ; le périmètre, lui, NOMME des `figKey`. Le lien entre les deux est
 * le plan des visuels A5 (`visualPlanSchema`), qui vit en base (sortie d'étape, puis table
 * `Asset`) et non dans le DAG.
 *
 * **L'arbitrage.** `buildUpdateRunPlan` est PURE : elle ne lit ni base, ni disque, ni
 * horloge, et c'est ce qui la rend vérifiable étape par étape. Deux issues se présentaient :
 * lui donner un accès base (elle cesse d'être pure, et le plan devient intestable sans
 * PostgreSQL), ou lui passer la correspondance en ENTRÉE. La seconde est retenue : la
 * lecture reste chez l'appelant, qui a déjà la connexion ouverte, et la CONVENTION de
 * numérotation — la seule chose qu'on puisse se tromper en la recopiant — reste ici, en une
 * fonction pure (`etapeDuVisuel`) que le worker peut appeler telle quelle.
 */
export type CorrespondanceVisuel = Pick<PlannedVisual, "figKey" | "type">;

export interface BuildUpdateRunPlanInput {
  options: LaunchOptions;
  mold: MoldConfig;
  kind: RunKind;
  scope?: Partial<RunScope>;
  /**
   * Le plan des visuels A5 du livre, dans SON ordre — sans lui, `scope.figKeys` ne peut pas
   * être résolu et la mise à jour de visuels est REFUSÉE plutôt que d'être élargie en
   * silence à tout le livre (c'est exactement ce que faisait le code d'avant).
   */
  visualPlan?: readonly CorrespondanceVisuel[];
}

/**
 * L'étape du plan qui produit cette figure — ou `undefined` si le plan n'en porte aucune.
 *
 * Cette fonction recopie la convention de `visuelPlanifie` (apps/worker/src/context.ts) :
 * « `I2:visuel:n` désigne le n-ième SCHÉMA du plan A5, `I3:graphique:n` le n-ième GRAPHIQUE,
 * `I4:illustration:n` la n-ième ILLUSTRATION ». Elle est ici, dans le paquet partagé, pour
 * que le worker puisse un jour s'y brancher au lieu d'en tenir une seconde copie — deux
 * conventions pour une même donnée, et l'une des deux finit par régénérer la figure du
 * voisin.
 *
 * `undefined` garde un sens précis, mais il en a CHANGÉ (DT-20). Il ne veut plus dire « le
 * plan ne réserve qu'une étape pour ce type » — il en réserve désormais autant que le livre
 * compte de visuels — mais seulement « cette figure n'est pas au plan A5 de ce livre ».
 */
export function etapeDuVisuel(
  visualPlan: readonly CorrespondanceVisuel[],
  figKey: string,
): string | undefined {
  let schemas = 0;
  let graphiques = 0;
  let illustrations = 0;
  for (const visuel of visualPlan) {
    const cible = visuel.figKey === figKey;
    switch (visuel.type) {
      case "schema":
        schemas += 1;
        if (cible) return `I2:visuel:${schemas}`;
        break;
      case "chart":
        graphiques += 1;
        if (cible) return `I3:graphique:${graphiques}`;
        break;
      case "illustration":
        illustrations += 1;
        if (cible) return `I4:illustration:${illustrations}`;
        break;
    }
  }
  return undefined;
}

/**
 * La chaîne de LIVRAISON : ce qu'il faut refaire pour qu'un fichier sorte, quelle que soit
 * la mise à jour. Elle est ajoutée aux RACINES et non laissée aux descendants : depuis que
 * les arêtes d'ordonnancement ne propagent plus, la fabrication n'est plus atteignable
 * depuis un chapitre — elle dépend des visuels rendus, que la mise à jour ne refait pas.
 */
function livraison(plan: RunPlan): string[] {
  return plan.steps
    .filter(
      (etape) =>
        etape.key.startsWith("FABRICATION:") ||
        etape.key.startsWith("KIT-KDP:") ||
        etape.key.startsWith("PAQUET-WEB:") ||
        etape.key === "CHECKPOINT-FINAL",
    )
    .map((etape) => etape.key);
}

/** Les étapes-PORTES : elles ordonnancent le plan, elles ne produisent rien qu'on consomme. */
const PORTES = new Set(["DOUBLE-JURY", "CONTROLE-MARQUE", "TRIBUNAL:pieces", "REJUGEMENT-DIFF"]);

/**
 * Cette arête porte-t-elle une DONNÉE, ou seulement un ORDRE ?
 *
 * C'est la question qui décide du coût d'une mise à jour, et je m'étais trompé dessus. Le
 * DAG mêle deux natures d'arêtes que rien ne distinguait :
 *
 * - **les arêtes de donnée** : `E3:chapitre:3 → E4:chapitre:3` — le résumé se calcule SUR
 *   le texte. Réécrire le texte oblige à refaire le résumé.
 * - **les arêtes d'ORDRE** : `TRIBUNAL:chapitre:3 → E2:chapitre:4` n'existe que pour que
 *   les chapitres s'écrivent dans l'ordre (« le chapitre suivant part du chapitre JUGÉ »),
 *   et `DOUBLE-JURY → I2:visuel:N` pour que les visuels attendent la validation du texte.
 *   Aucune donnée ne les traverse.
 *
 * Propager les descendants à travers les arêtes d'ordre faisait réécrire TOUS LES CHAPITRES
 * SUIVANTS et régénérer LES VINGT ET UN VISUELS pour une correction sur un chapitre :
 * 65 % du quota d'un livre entier, mesuré, là où docs/15 §2 promet « un douzième ». La
 * promesse était fausse, et mon test ne le voyait pas parce qu'il vérifiait l'absence du
 * chapitre 2 — un ASCENDANT, absent par construction — au lieu du chapitre 4.
 *
 * docs/15 §1 décrit d'ailleurs le bon comportement mot pour mot : « réécriture ciblée →
 * juges sur diff → **passes globales allégées** → re-fabrication ». Les chapitres voisins
 * ne sont pas réécrits ; c'est l'harmonisation globale qui rattrape la continuité.
 */
function porteUneDonnee(depuis: string, vers: string): boolean {
  // L'accord du début n'est qu'une porte : `TRIBUNAL:chapitre:1 → CHECKPOINT-DEBUT → E2:chapitre:2`
  // ne transporte aucune donnée. Les compter reprendrait le chapitre 1 seul en réécrivant — et
  // en faisant payer — le chapitre 2 (PR 47, second passage, point 2).
  if (depuis === "CHECKPOINT-DEBUT" || vers === "CHECKPOINT-DEBUT") return false;
  // « clarte-1 » (6.2-B2) : `I5 → ASSEMBLAGE` ne dit que « les schémas avant l'assemblage ».
  // Aucune donnée n'y passe : propager par là relançait W4, W5, W6, le jury et les corrections
  // globales du livre entier pour rafraîchir une figure (PR 61, point 6).
  if (depuis === "I5" && vers === "ASSEMBLAGE") return false;
  // La chaîne séquentielle des chapitres : le jugement du chapitre i n'est une entrée du
  // chapitre j que lorsqu'il s'agit du même chapitre.
  const jugementDe = /^TRIBUNAL:chapitre:(\d+)$/.exec(depuis);
  const ouvertureDe = /^E2:chapitre:(\d+)$/.exec(vers);
  if (jugementDe !== null && ouvertureDe !== null && jugementDe[1] !== ouvertureDe[1]) {
    return false;
  }
  /**
   * La chaîne des chapitres TRADUITS, exactement du même bois que la française.
   * `T2:en:chapitre:2 → T2:en:chapitre:3` n'existe que pour la continuité (docs/12 §1.2 :
   * « des résumés de continuité EN ») : le chapitre 3 anglais se traduit du chapitre 3
   * FRANÇAIS, pas du chapitre 2 anglais. Propager par cette arête retraduisait tout le
   * livre à partir du chapitre corrigé, là où docs/12 §2 promet « ne retraduire QUE » les
   * chapitres modifiés.
   */
  const traductionDe = /^T2:[a-z]{2}:chapitre:\d+$/.test(depuis);
  const traductionVers = /^T2:[a-z]{2}:chapitre:\d+$/.test(vers);
  if (traductionDe && traductionVers) return false;
  // Les visuels et la couverture sont conçus depuis la charte, la bible et le titre
  // (I1, A5, Z1), pas depuis le texte jugé : les portes ne font que retenir leur départ.
  if (
    PORTES.has(depuis) &&
    /^(I2:visuel:\d+|I3:graphique:\d+|I4:illustration:\d+|I6)$/.test(vers)
  ) {
    return false;
  }
  return true;
}

/** Une étape appartient-elle à la chaîne de traduction d'une langue autre que le français ? */
function estTraduction(key: string): boolean {
  return (
    /^T[1-4]:/.test(key) ||
    /^TRIBUNAL:(?!pieces)[a-z]{2}$/.test(key) ||
    /^(FABRICATION|KIT-KDP|PAQUET-WEB):(?!fr)[a-z]{2}/.test(key)
  );
}

/** Les étapes qui appellent le modèle — celles qui coûtent du quota. */
function estLlm(etape: RunPlanStep): boolean {
  return etape.queue === "llm";
}

/**
 * Les étapes qu'un `kind` demande de RELANCER (les RACINES du run partiel).
 *
 * Rendues séparément pour être testables et lisibles : c'est la seule table de
 * correspondance entre le menu « Mettre à jour » de docs/15 §1 et la topologie du DAG.
 */
export function etapesCibles(
  plan: RunPlan,
  kind: RunKind,
  scope: Partial<RunScope>,
  visualPlan?: readonly CorrespondanceVisuel[],
): string[] {
  const cles = new Set(plan.steps.map((etape) => etape.key));
  const exiger = (candidates: string[], quoi: string): string[] => {
    const manquantes = candidates.filter((cle) => !cles.has(cle));
    if (manquantes.length > 0) {
      throw new BookForgeError(
        "ILLEGAL_TRANSITION",
        `${quoi} : étape absente du plan de ce livre — ${manquantes.join(", ")}.`,
        { kind, manquantes },
      );
    }
    return candidates;
  };
  const parPrefixe = (...prefixes: string[]): string[] =>
    plan.steps
      .filter((etape) => prefixes.some((prefixe) => etape.key.startsWith(prefixe)))
      .map((etape) => etape.key);

  switch (kind) {
    case "full":
    case "new-edition-full":
      // « Re-run complet avec les gabarits de prompts actuels » : rien n'est retiré. Une
      // seconde édition amputée n'est pas une seconde édition.
      return plan.steps.map((etape) => etape.key);

    case "update-chapter": {
      const positions = scope.chapterPositions ?? [];
      if (positions.length === 0) {
        // Sans position, « mettre à jour un chapitre » relancerait le livre entier —
        // exactement le contraire de l'économie que docs/15 §2 promet.
        throw new BookForgeError(
          "ILLEGAL_TRANSITION",
          "Une mise à jour de chapitre doit nommer au moins un chapitre.",
          { kind },
        );
      }
      // Une remarque de l'auteur sur un chapitre (3.5-a) doit pouvoir changer l'OUVERTURE :
      // le plan part alors de E2 (qui précède E3), pas de E3. Sans remarque, plan inchangé.
      const avecRemarque = new Set(
        (scope.remarques ?? [])
          .filter((remarque) => remarque.cible === "chapitre")
          .map((remarque) => remarque.chapitre),
      );
      return [
        ...exiger(
          positions.flatMap((position) =>
            avecRemarque.has(position)
              ? [`E2:chapitre:${position}`, `E3:chapitre:${position}`]
              : [`E3:chapitre:${position}`],
          ),
          "Mise à jour de chapitre",
        ),
        ...livraison(plan),
      ];
    }

    case "update-visuals": {
      const figKeys = scope.figKeys ?? [];

      // Aucune figure désignée : « rafraîchir les visuels » du livre entier. C'est un usage
      // légitime (une charte qui change les repeint tous) et le seul cas où reconcevoir les
      // vingt et un rendus est ce qui a été demandé.
      if (figKeys.length === 0) {
        // Les TROIS familles de créneaux, depuis DT-20 : un « rafraîchir les visuels » qui
        // ne reprendrait que les schémas laisserait les graphiques et les illustrations du
        // livre à la charte d'avant — c'est-à-dire exactement le défaut qu'on vient de
        // fermer, un cran plus loin.
        const rendus = parPrefixe("I2:visuel:", "I3:graphique:", "I4:illustration:");
        if (rendus.length === 0) {
          throw new BookForgeError(
            "ILLEGAL_TRANSITION",
            "Ce livre ne planifie aucun visuel : il n'y a rien à régénérer.",
            { kind, figKeys },
          );
        }
        return [...rendus, ...livraison(plan)];
      }

      /**
       * Le ciblage promis par docs/15 §1 : « régénération de visuels CHOISIS ».
       *
       * Sans la correspondance, on ne PEUT pas savoir quelle étape porte `schema-321`. Le
       * code d'avant s'en tirait en relançant les vingt et un rendus et en invoquant
       * l'idempotence par `inputHash` — mais l'entrée d'un I2 contient la charte et le
       * brief, pas le motif de la mise à jour : l'idempotence ne rattrapait rien, et
       * désigner une figure coûtait le prix de toutes. On refuse donc, bruyamment, plutôt
       * que d'élargir la dépense en silence.
       */
      if (visualPlan === undefined) {
        throw new BookForgeError(
          "ILLEGAL_TRANSITION",
          "Rafraîchissement de visuels : le plan des visuels A5 du livre n'a pas été fourni, " +
            "la correspondance entre les figures désignées et les étapes du plan est donc " +
            "inconnue. Relancer TOUS les visuels coûterait le prix de toutes les figures pour " +
            "celles qui ont été cochées.",
          { kind, figKeys },
        );
      }

      const cibles: string[] = [];
      for (const figKey of figKeys) {
        const etape = etapeDuVisuel(visualPlan, figKey);
        if (etape === undefined) {
          // La figure n'appartient pas au plan A5 de ce livre : la clé vient d'une case
          // cochée dans une UI, pas d'une vérité. Régénérer « quelque chose » à sa place
          // serait pire que ne rien faire.
          throw new BookForgeError(
            "ILLEGAL_TRANSITION",
            `La figure « ${figKey} » n'appartient pas au plan des visuels A5 de ce livre : ` +
              "aucune étape ne la produit, et en régénérer une autre à sa place dépenserait " +
              "du quota sur une figure que personne n'a désignée.",
            { kind, figKey },
          );
        }
        if (!cibles.includes(etape)) cibles.push(etape);
      }
      return [...exiger(cibles, "Rafraîchissement de visuels"), ...livraison(plan)];
    }

    case "retest-artifacts": {
      // Le banc d'essai complet — le livre imprime son rapport de test (annexe 99 L.4).
      const banc = plan.steps.filter((etape) => etape.key === "BANC-ESSAI");
      if (banc.length === 0) {
        throw new BookForgeError(
          "ILLEGAL_TRANSITION",
          "Ce livre ne porte pas d'artefacts testables : le banc d'essai n'est pas à son plan.",
          { kind },
        );
      }
      return [...banc.map((etape) => etape.key), ...livraison(plan)];
    }

    case "refresh-facts": {
      /**
       * CE QUE LE PIPELINE SAIT FAIRE, ET CE QU'IL NE SAIT PAS.
       *
       * docs/15 §1 promet « re-vérification WEB des faits DATÉS → liste des faits périmés →
       * réécritures CIBLÉES ». Aucune étape du pipeline ne porte le premier tiers de cette
       * phrase : R2 dépouille UNE page web pour en extraire des faits neufs et R3 les
       * recoupe entre eux — ce sont les gabarits de la recherche INITIALE. Les rejouer ne
       * re-vérifie rien : cela refait la recherche, puis, par les descendants, l'architecture
       * (A1×3, A2, A3, A4, A5), la voix, le premier chapitre et les vingt et un visuels —
       * 22 % du quota d'un livre pour ne pas répondre à la question posée.
       *
       * Ce que le plan SAIT faire, c'est W5 (`W5-verificateur-final-faits`) : il repasse le
       * manuscrit COMPLET contre la base de `Fact` et rend le rapport que docs/15 §1 appelle
       * « liste des faits périmés » (affirmations orphelines, contredites, imprécises, avec
       * leur localisation). Les « réécritures ciblées » sont ensuite les chapitres nommés par
       * `scope.chapterPositions` — que l'appelant tire de `Fact.usedIn`, en base.
       *
       * CE QUI MANQUE, et qu'aucune ligne d'ici ne peut inventer : l'étape qui va RELIRE LE
       * WEB pour les faits datés. Sa forme minimale serait un gabarit de recherche de plus
       * (le pendant de R2, disons `R7-revalidateur-de-faits`) prenant en entrée les `Fact`
       * dont `sourceDate` a vieilli, re-visitant leur `sourceUrl`, et rendant pour chacun
       * « inchangé / remplacé par X / source morte » ; plus une colonne `Fact.lastCheckedAt`
       * pour ne pas repayer la vérification d'hier. Cela demande un gabarit (packages/prompts,
       * référentiel des 57) et une migration : hors du périmètre de cette escouade, et dit
       * plutôt que simulé.
       */
      const positions = scope.chapterPositions ?? [];
      return [
        ...exiger(["W5"], "Rafraîchissement des faits"),
        ...exiger(
          positions.map((position) => `E3:chapitre:${position}`),
          "Réécriture ciblée après vérification des faits",
        ),
        ...livraison(plan),
      ];
    }

    case "translate-sync": {
      const demandees = (scope.locales ?? []).filter((locale) => locale !== "fr");
      const locales = demandees.length > 0 ? demandees : languesTraduites(plan);
      if (locales.length === 0) {
        throw new BookForgeError(
          "ILLEGAL_TRANSITION",
          "Ce livre n'a aucune langue à resynchroniser : la traduction n'est pas à son plan.",
          { kind },
        );
      }
      // Exigé dans les DEUX cas, y compris ciblé où la bible n'est pas relancée : c'est le
      // contrôle qui dit « ce livre n'a pas d'édition allemande » avant de parler de
      // `T2:de:chapitre:2`, une clé dont personne ne peut deviner qu'elle veut dire ça.
      const bibles = exiger(
        locales.map((locale) => `T1:${locale}`),
        "Resynchronisation de la traduction",
      );

      const positions = scope.chapterPositions ?? [];
      if (positions.length === 0) {
        /**
         * Resynchronisation COMPLÈTE : personne n'a dit quels chapitres français ont bougé,
         * donc tout est retraduit. La bible T1 ne suffit plus comme unique racine depuis que
         * la chaîne `T2 → T2` est reconnue pour ce qu'elle est (une arête d'ORDRE) : elle ne
         * ramènerait que le premier chapitre. Les T2 sont donc TOUS racines — c'est ce que
         * « tout retraduire » veut dire, écrit là où on peut le lire.
         */
        return [...bibles, ...locales.flatMap((locale) => parPrefixe(`T2:${locale}:`))];
      }

      /**
       * Le ciblage de docs/12 §2, cité par docs/15 §1 : « l'outil calcule les chapitres FR
       * modifiés et ne retraduit QUE ceux-là (diff → T2 ciblés → T3 allégée → juges EN sur
       * diff) ». La bible T1 n'est PAS refaite : le glossaire figé et les transpositions
       * culturelles sont ce qui donne au livre EN son unité d'un bout à l'autre, et les
       * refaire pour un chapitre ferait diverger la terminologie des onze autres. T3
       * (harmonisation) et le Tribunal EN suivent par les descendants — c'est la « T3
       * allégée » et les « juges EN sur diff » du document.
       */
      return exiger(
        locales.flatMap((locale) =>
          positions.map((position) => `T2:${locale}:chapitre:${position}`),
        ),
        "Resynchronisation ciblée de la traduction",
      );
    }

    case "refabricate":
      /**
       * « Fabrication seule (COUVERTURE CHANGÉE, thème, correction typo manuelle) —
       * 2 minutes, zéro LLM » (docs/15 §1), et c'est la couverture qui manquait.
       *
       * `livraison` ne rend que la fabrication et ce qui la suit. Or la fabrication LIT la
       * couverture composée (`CoverDesign.layers`, ses exports) : elle ne la recompose pas.
       * Une re-fabrication après un changement de fond réécrivait donc l'EPUB avec l'ANCIENNE
       * couverture, en deux minutes, sans un mot — le premier des trois cas d'usage que le
       * document nomme était le seul que le plan ne servait pas.
       *
       * `COUVERTURE` est une étape de RENDU (file `render`, mécanique) : l'ajouter ne coûte
       * pas un appel au modèle et ne touche pas à la promesse chiffrée. Sa dépendance I6 est
       * hors du sous-plan — l'étape est retirée par la coupe `estLlm` et l'arête est élaguée
       * comme toutes les dépendances déjà satisfaites.
       *
       * CE QUE CELA NE FAIT PAS, et qui doit être dit : `J11-COUVERTURE` est sur la file
       * `llm`, donc exclu. La couverture recomposée passe les SEPT invariants mécaniques et
       * bloquants de docs/11 §4.4 (zone code-barres, marges, texte de dos, accroche, budget
       * de mots, contraste, non-duplication), mais aucun regard multimodal. Rejuger coûterait
       * un appel et contredirait « zéro LLM » ; le geste qui appelle ce plan le signale en
       * réserve plutôt que de le taire (apps/worker/src/commands.ts).
       */
      /*
       * TOUTES les couvertures, langues traduites comprises (D-100). Filtrer sur la seule
       * clé « COUVERTURE » ne recomposait que la source : une image importée sur l'édition
       * anglaise déclenchait bien une re-fabrication, mais l'étape qui l'aurait posée
       * n'était pas au plan — et l'anglais repartait sous la couverture française.
       */
      return [
        ...plan.steps
          .filter((e) => e.key === "COUVERTURE" || /^COUVERTURE:[a-z]{2}$/.test(e.key))
          .map((e) => e.key),
        ...livraison(plan),
      ];
  }
}

/** Les langues traduites que le plan porte réellement, déduites de ses étapes. */
function languesTraduites(plan: RunPlan): string[] {
  const locales = new Set<string>();
  for (const etape of plan.steps) {
    const trouve = /^T1:([a-z]{2})$/.exec(etape.key);
    if (trouve?.[1] !== undefined) locales.add(trouve[1]);
  }
  return [...locales];
}

/**
 * Construit le plan d'un run de mise à jour (docs/15 §1).
 *
 * Le plan complet est construit d'abord, puis restreint aux racines et à leurs DESCENDANTS.
 * Les dépendances qui sortent du sous-ensemble sont retirées : leurs artefacts existent
 * déjà en base, et les garder ferait attendre le run après des étapes qu'il n'exécute pas.
 */
export function buildUpdateRunPlan(input: BuildUpdateRunPlanInput): RunPlan {
  const complet = buildRunPlan({ options: input.options, mold: input.mold });
  if (input.kind === "full" || input.kind === "new-edition-full") return complet;

  const racines = etapesCibles(complet, input.kind, input.scope ?? {}, input.visualPlan);

  // Descendants : ce qui a été construit À PARTIR de ce qui change, et doit donc être refait.
  // Seules les arêtes de DONNÉE propagent (voir `porteUneDonnee`).
  const enfants = new Map<string, string[]>();
  for (const etape of complet.steps) {
    for (const dependance of etape.dependsOn) {
      if (!porteUneDonnee(dependance, etape.key)) continue;
      enfants.set(dependance, [...(enfants.get(dependance) ?? []), etape.key]);
    }
  }
  const retenues = new Set<string>();
  const monter = (key: string): void => {
    if (retenues.has(key)) return;
    retenues.add(key);
    for (const enfant of enfants.get(key) ?? []) monter(enfant);
  };
  for (const racine of racines) monter(racine);

  /**
   * Les exclusions par `kind`. Elles disent ce qu'une mise à jour NE fait pas :
   *
   * - une mise à jour FR ne retraduit pas — docs/15 §1 en fait un `kind` à part
   *   (`translate-sync`), déclenché « après toute mise à jour FR ». `refresh-facts` est de
   *   cette famille depuis qu'il part de W5 : sa fermeture atteint le contrôle de marque,
   *   donc `T1:en`, donc toute la chaîne anglaise. Sans cette coupe, corriger un chiffre
   *   français retraduirait le livre entier ; avec elle, la fabrication EN ne repart pas non
   *   plus — refabriquer un EPUB anglais dont pas un mot n'a changé produirait une édition
   *   identique à la précédente, et qui porterait toujours le chiffre périmé ;
   * - une re-fabrication n'appelle jamais le modèle : c'est la promesse chiffrée
   *   « 2 minutes, zéro LLM », et sans cette coupe, la chaîne des descendants ramènerait
   *   les juges et le kit KDP.
   */
  const exclue = (etape: RunPlanStep): boolean => {
    if (input.kind === "refabricate") return estLlm(etape);
    if (
      input.kind === "update-chapter" ||
      input.kind === "update-visuals" ||
      input.kind === "refresh-facts"
    ) {
      return estTraduction(etape.key);
    }
    return false;
  };

  const gardees = new Set(
    complet.steps.filter((etape) => retenues.has(etape.key) && !exclue(etape)).map((e) => e.key),
  );

  const steps = complet.steps
    .filter((etape) => gardees.has(etape.key))
    .map((etape) => ({
      ...etape,
      // Une dépendance hors du sous-plan a déjà produit son artefact : la garder ferait
      // attendre le run après une étape qu'il n'exécutera jamais.
      dependsOn: etape.dependsOn.filter((dependance) => gardees.has(dependance)),
    }));

  const plan = runPlanSchema.parse({ ...complet, steps });
  // Le même validateur que le plan complet : un sous-plan aux dépendances trouées ferait un
  // run qui n'avance pas, sans erreur nulle part.
  validatePlan(plan.steps);
  return plan;
}
