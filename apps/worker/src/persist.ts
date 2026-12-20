/**
 * Où atterrit la sortie d'une étape (docs/04, docs/06 §4).
 *
 * `StepState.output` garde TOUJOURS la réponse brute validée — c'est la traçabilité totale
 * d'ADR-7, et c'est ce que lit le contexte des étapes suivantes. Ce module s'occupe de
 * l'autre moitié : ranger dans les tables du domaine ce qui y a sa place, pour qu'un
 * chapitre soit un chapitre et un fait un fait, pas un objet JSON dans une colonne d'étape.
 *
 * Le registre est une TABLE, pas un `switch` : une ligne par gabarit qui produit quelque
 * chose de rangeable. Un gabarit absent de la table n'est PAS une erreur — beaucoup de
 * sorties (étude de marché, positionnement, analogies) n'ont légitimement pas de table.
 * Elles vivent dans `StepState.output`, ce qui suffit à les relire et à les réinjecter.
 *
 * Ce qui serait une erreur, en revanche, c'est de ranger à moitié : chaque persisteur écrit
 * tout ou lève. Un chapitre écrit sans sa version courante serait un chapitre invisible.
 */

import {
  BookForgeError,
  chapterKindSchema,
  normaliserTypographie,
  sourceRefSchema,
} from "@bookforge/shared";
import type { PromptTemplate } from "@bookforge/prompts";
import type { PrismaClient } from "@bookforge/db";
import type { RunPlanStep } from "@bookforge/shared";
import { upsertPiece } from "./execute";
import { appliquerEditions, exigerApplication, extraireEditions, type AnchoredEdit } from "./edits";
import { inventaireBalises } from "./context";
import type { PieceEcrite } from "./context";

export interface PersistInput {
  prisma: PrismaClient;
  runId: string;
  bookId: string;
  step: RunPlanStep;
  template: PromptTemplate;
  output: unknown;
  locale: string;
  /**
   * Pièces du manuscrit telles qu'elles étaient au début de l'étape. Les passes globales
   * (W4, W6) rendent des éditions ANCRÉES : sans le texte de départ, il n'y a rien à ancrer.
   */
  pieces: readonly PieceEcrite[];
  /** Nombre de chapitres que le PLAN a fixé (docs/06 §3) — il fait autorité sur A4. */
  chapterCount: number;
  /** Pièces SOURCES (fr) pour les étapes de traduction — vide pour une étape fr. */
  piecesSource?: readonly PieceEcrite[];
  /**
   * La première page telle qu'elle a été SERVIE à Z2, mot pour mot.
   *
   * Z2 rend une page réécrite dont le schéma dit qu'elle « c'est du contenu du livre ». Pour
   * la poser, il faut savoir ce qu'elle remplace — et le seul texte dont on soit sûr est
   * celui que Z2 a eu sous les yeux. Recalculer la découpe ici la ferait diverger de celle du
   * contexte au premier réglage.
   */
  openingAnchor?: string;
}

/** Référence de l'artefact produit — c'est elle qui va dans `StepState.artifactRef`. */
type ArtifactRef = {
  type: string;
  ids?: string[];
  paths?: string[];
  checksums?: Record<string, string>;
};

type Persister = (input: PersistInput) => Promise<ArtifactRef>;

/* ================================================== positions dans le manuscrit */

/**
 * Positions des pièces fixes (docs/04, commentaire de `Chapter.position` :
 * « 0=préambule, 1=introduction, 2..n=chapitres, n+1=conclusion, n+2=essentiel,
 * n+3=lexique »).
 *
 * Les chapitres commencent donc à 2, et un chapitre d'index `i` occupe la position `i + 1`.
 * Cette arithmétique est écrite UNE fois : disséminée, elle finirait par diverger entre le
 * rédacteur et l'assembleur, et le livre sortirait dans le désordre sans que rien n'échoue.
 */
export const POSITION_PREAMBULE = 0;
export const POSITION_INTRODUCTION = 1;
export const POSITION_PREMIER_CHAPITRE = 2;

export function positionDuChapitre(chapterIndex: number): number {
  return POSITION_PREMIER_CHAPITRE + chapterIndex - 1;
}

/* ==================================================================== helpers */

/** La pièce SOURCE (fr) qu'une étape T2 traduit — par index de chapitre ou par kind. */
function pieceSourceDeTraduction(
  step: RunPlanStep,
  piecesSource: readonly PieceEcrite[],
): PieceEcrite {
  const chapitre = /^T2:[a-z]+:chapitre:(\d+)$/.exec(step.key);
  if (chapitre !== null) {
    // `kind === "chapitre"` EN PLUS de la position : sans lui, `chapitre:0` servait
    // l'INTRODUCTION (position 1) et `chapitre:n+1` aurait servi la conclusion, alors
    // que le message d'erreur jure « rien à traduire » (casseur lot 7, B8).
    const piece = piecesSource.find(
      (candidate) =>
        candidate.kind === "chapitre" &&
        candidate.position === positionDuChapitre(Number(chapitre[1])),
    );
    if (piece !== undefined) return piece;
  }
  const parKind = /^T2:[a-z]+:piece:([a-z-]+)$/.exec(step.key);
  if (parKind !== null) {
    const piece = piecesSource.find((candidate) => candidate.kind === parKind[1]);
    if (piece !== undefined) return piece;
  }
  throw new BookForgeError(
    "ILLEGAL_TRANSITION",
    `L'étape ${step.key} traduit une pièce source introuvable en français.`,
    { step: step.key },
  );
}

/**
 * LES TITRES DES PIÈCES STRUCTURELLES SONT FIXES — dans toutes les langues.
 *
 * Côté français, ils le sont depuis toujours : `pieceFixe(…, "Préambule")`,
 * `"Introduction"`, `"Conclusion"`, `"L'essentiel du livre"`. La structure du livre est
 * imposée (docs/09 §1) et ces libellés en font partie : ce ne sont pas des titres d'auteur,
 * ce sont des repères de lecture.
 *
 * La traduction, elle, les laissait à l'invention du modèle — qui a nommé l'introduction ET
 * la conclusion « Material First » sur le run 7 (2026-08-12). Deux pièces au même titre, et
 * ce n'est pas qu'une laideur de sommaire : les corrections ancrées de T3 désignent leur
 * pièce PAR SON TITRE, et deux pièces homonymes rendent chaque correction ambiguë.
 *
 * Le titre rendu par le modèle reste exigé et reste utilisé POUR LES CHAPITRES, qui portent
 * de vrais titres d'auteur. Une locale absente de la table retombe sur le titre du modèle :
 * mieux vaut un libellé inventé qu'un libellé français dans un livre anglais.
 */
const TITRES_STRUCTURELS: Readonly<Record<string, Readonly<Record<string, string>>>> =
  Object.freeze({
    en: Object.freeze({
      preambule: "Preface",
      introduction: "Introduction",
      conclusion: "Conclusion",
      essentiel: "The Book in a Nutshell",
      lexique: "Glossary",
    }),
  });

function titreDeLaPiece(kind: string, locale: string, titreDuModele: string): string {
  if (kind === "chapitre") return titreDuModele;
  return TITRES_STRUCTURELS[locale]?.[kind] ?? titreDuModele;
}

function exigeChapitre(step: RunPlanStep): number {
  if (step.chapterIndex === undefined) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `L'étape ${step.key} produit un chapitre sans porter de numéro de chapitre.`,
      { step: step.key },
    );
  }
  return step.chapterIndex;
}

function champ<T>(output: unknown, nom: string, garde: (v: unknown) => v is T): T {
  const valeur = (output as Record<string, unknown> | null)?.[nom];
  if (!garde(valeur)) {
    // Le schéma zod a déjà validé la sortie : arriver ici signifie que le persisteur et le
    // schéma ne parlent pas du même contrat. C'est un défaut de code, à dire franchement.
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `Champ « ${nom} » absent ou du mauvais type dans une sortie pourtant validée : ` +
        `le persisteur et le schéma de sortie divergent.`,
      { champ: nom },
    );
  }
  return valeur;
}

const estTexte = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const estTableau = (v: unknown): v is unknown[] => Array.isArray(v);

/* ===================================================== persisteurs par gabarit */

/** Une pièce du livre écrite d'un bloc : `{content}` + une position fixe. */
function pieceFixe(kind: string, position: number, titre: string): Persister {
  return async ({ prisma, bookId, step, template, output, locale }) => {
    const { chapterId, versionId } = await upsertPiece(
      { prisma },
      {
        bookId,
        locale,
        position,
        kind: chapterKindSchema.parse(kind),
        title: titre,
        content: champ(output, "content", estTexte),
        producedBy: template.key,
      },
    );
    void step;
    return { type: "chapter_version", ids: [chapterId, versionId] };
  };
}

/**
 * Une passe globale : ses éditions ancrées sont appliquées au manuscrit, et chaque pièce
 * touchée gagne une NOUVELLE version.
 *
 * Une nouvelle version plutôt qu'une réécriture en place : docs/06 §5 et docs/07 §5 veulent
 * un historique diffable, et surtout, l'idempotence par `inputHash` doit pouvoir distinguer
 * « W4 a tourné » de « W4 n'a rien changé ».
 */
function appliquerPasseGlobale(passe: string): Persister {
  return async ({ prisma, bookId, template, output, locale, pieces }) => {
    const editions = extraireEditions(output);
    if (editions.length === 0) return { type: "none" };

    const resultat = appliquerEditions(pieces, editions, { langue: locale });
    // Une passe qui ne place AUCUNE de ses éditions a travaillé sur un manuscrit qu'elle a
    // reconstruit de mémoire : le taire donnerait un livre qu'on croit harmonisé.
    exigerApplication(passe, resultat);

    const ids: string[] = [];
    for (const modifiee of resultat.updated) {
      const piece = pieces.find((candidate) => candidate.position === modifiee.position);
      /* c8 ignore next — `updated` ne contient que des positions issues de `pieces`. */
      if (piece === undefined) continue;
      const { versionId } = await upsertPiece(
        { prisma },
        {
          bookId,
          locale,
          position: piece.position,
          kind: piece.kind,
          title: piece.title,
          content: modifiee.content,
          producedBy: template.key,
          summary: piece.summary,
        },
      );
      ids.push(versionId);
    }
    return { type: "chapter_version", ids };
  };
}

const PERSISTEURS: Readonly<Record<string, Persister>> = Object.freeze({
  /* -------------------------------------------------------------- citations */

  /**
   * Z5 ne RANGE rien : il se fait VÉRIFIER (D-145).
   *
   * Une « citation partageable » est une phrase attribuée au livre. Elle part dans le kit KDP
   * (`citations.md`) et dans le paquet web, sous le nom de l'auteur, sur des supports où
   * personne ne la recoupera. Rien ne vérifiait qu'elle existe.
   *
   * Mesuré sur « Le Second » : sur 20 candidates, **6 ne se retrouvaient pas dans le
   * manuscrit**. Trois par simple écart de typographie — le modèle retape `second : il` là où
   * le livre porte une insécable, c'est exactement D-131. Les trois autres étaient
   * RÉÉCRITES : « L'oral ne coûte pas cher. Il coûte à chaque fois. » quand le livre dit
   * « L'oral n'est pas plus… ». **Deux d'entre elles étaient `selected`**, donc parmi les dix
   * qui partent à la fabrication.
   *
   * L'auto-vérification du gabarit demandait déjà « aucun renvoi à un passage absent ». Elle
   * était vraie et invérifiable : une consigne qu'on peut suivre de travers n'est pas une
   * consigne, c'est un test (D-128). En voici le contrôle.
   *
   * On LÈVE plutôt qu'on ne filtre : le schéma exige 20 candidates et 10 retenues, un compte
   * contractuel côté fabrication comme côté juge buzz. En retirer trois casserait ce contrat
   * en silence. La reprise d'étape renvoie l'erreur au modèle (D-124) avec les citations
   * fautives — il en extrait de vraies au tour suivant.
   */
  "Z5-citations-partageables": async ({ output, pieces, locale }) => {
    const manuscrit = pieces.map((piece) => piece.content).join("\n\n");
    const candidates = (output as { quotes?: { quote?: unknown }[] } | null)?.quotes ?? [];
    const introuvables = candidates
      .map((candidate) => (typeof candidate?.quote === "string" ? candidate.quote : ""))
      .filter((texte) => texte.length > 0)
      // La typographie des deux côtés, comme pour les ancres (D-131) : le manuscrit est
      // normalisé par `upsertPiece`, la citation est retapée par le modèle. Comparer sans
      // cela rejetterait des citations parfaitement exactes.
      .filter(
        (texte) =>
          !manuscrit.includes(texte) && !manuscrit.includes(normaliserTypographie(texte, locale)),
      );

    if (introuvables.length > 0) {
      throw new BookForgeError(
        "LLM_OUTPUT_INVALID",
        `${introuvables.length} citation(s) ne se retrouvent pas dans le manuscrit. Une ` +
          `citation partageable se recopie MOT POUR MOT, elle ne se reformule pas — ` +
          `celles-ci partiraient sur la couverture et les réseaux, attribuées au livre : ` +
          introuvables.map((texte) => `« ${texte.slice(0, 120)} »`).join(" | "),
        { introuvables },
      );
    }
    return { type: "none" };
  },

  /* -------------------------------------------------------------- stratégie */

  // La Carte d'Identité vit sur le livre : elle est réinjectée dans 46 gabarits sur 57, et
  // la relire depuis une étape à chaque fois serait absurde.
  "S1-carte-identite-livre": async ({ prisma, bookId, output }) => {
    await prisma.book.update({ where: { id: bookId }, data: { identityCard: output as never } });
    return { type: "identity_card", ids: [bookId] };
  },

  // S2 ne produit PAS de prompts compilés : il rend des SPÉCIALISATIONS — directives
  // globales (registre, narration, interdits, terminologie imposée) et consignes par
  // gabarit — que le compilateur injecte à CHAQUE appel. Les lignes `CompiledPrompt` sont
  // écrites par l'étape PROMPT-SNAPSHOT, qui compile réellement.
  //
  // Un persisteur avait été écrit ici en supposant `{ prompts: [{templateKey, content}] }`,
  // un champ que `promptCompilationSchema` n'a jamais eu. Il a fait échouer le premier
  // lancement du Livre d'Or à la deuxième étape — ce qui est le comportement voulu : le
  // contrat était faux, et le pipeline l'a dit au lieu de ranger n'importe quoi.

  /* -------------------------------------------------------------- recherche */

  // Les faits sont la matière vérifiable du livre (N.1) : ils ont leur table, leur source
  // et leur fiabilité. Les laisser dans une sortie d'étape rendrait impossible le contrôle
  // « chaque affirmation chiffrée porte sa source » de W5.
  "R2-extracteur-de-faits": async ({ prisma, runId, bookId, output }) => {
    const facts = champ(output, "facts", estTableau);

    // TOUT est validé AVANT d'écrire quoi que ce soit. Le persisteur validait au fil de la
    // boucle : une source sans URL au huitième fait laissait les sept premiers en base ET
    // levait — ce qui contredit le « écrit tout ou lève » que ce fichier annonce.
    const lignes = facts
      .map(
        (brut) =>
          brut as { claim?: unknown; source?: unknown; reliability?: unknown; critical?: unknown },
      )
      .filter((fait) => typeof fait.claim === "string")
      .map((fait) => {
        // La source repasse par `sourceRefSchema` : c'est LA garantie de N.1 (« une source
        // sans URL n'est pas une source »), et elle doit tenir jusqu'à l'écriture en base.
        const source = sourceRefSchema.parse(fait.source);
        return {
          bookId,
          claim: fait.claim as string,
          sourceUrl: source.url,
          sourceTitle: source.title,
          sourceQuote: source.quote ?? null,
          sourceDate: source.date ?? null,
          reliability: typeof fait.reliability === "number" ? fait.reliability : source.reliability,
          critical: fait.critical === true,
        };
      });

    // Idempotence. `Fact` n'a pas de clé unique en base, et rejouer l'étape n'a rien
    // d'exotique — reprise après coupure, `refresh-facts` de docs/15, nouvelle tentative
    // après échec : le livre se retrouvait avec chaque fait EN DOUBLE, donc chaque
    // affirmation chiffrée citée deux fois au Juge Exactitude et un `factIds` ambigu.
    //
    // La clé naturelle est le couple (affirmation, URL de source) : deux faits qui disent la
    // même chose à partir de la même page SONT le même fait. Tout se joue dans UNE
    // transaction — le persisteur promet « écrit tout ou lève », et il écrivait la moitié.
    const ids = await prisma.$transaction(async (tx) => {
      const existants = await tx.fact.findMany({
        where: {
          bookId,
          OR: lignes.map((ligne) => ({ claim: ligne.claim, sourceUrl: ligne.sourceUrl })),
        },
        select: { id: true, claim: true, sourceUrl: true },
      });
      const connus = new Map(existants.map((f) => [`${f.claim}\u0000${f.sourceUrl}`, f.id]));

      const resultat: string[] = [];
      for (const ligne of lignes) {
        const cle = `${ligne.claim}\u0000${ligne.sourceUrl}`;
        const deja = connus.get(cle);
        if (deja !== undefined) {
          // Le fait existe : on met à jour ce qui a pu changer (fiabilité, criticité,
          // citation) sans le dupliquer, et sans toucher `humanApproved` — une validation
          // humaine déjà donnée ne se réinitialise pas (ADR-9).
          await tx.fact.update({
            where: { id: deja },
            data: {
              sourceTitle: ligne.sourceTitle,
              sourceQuote: ligne.sourceQuote,
              sourceDate: ligne.sourceDate,
              reliability: ligne.reliability,
              critical: ligne.critical,
            },
          });
          resultat.push(deja);
          continue;
        }
        const cree = await tx.fact.create({ data: ligne, select: { id: true } });
        connus.set(cle, cree.id);
        resultat.push(cree.id);
      }
      return resultat;
    });

    void runId;
    return { type: "fact_batch", ids };
  },

  /* ----------------------------------------------------------- architecture */

  // La bible du livre vit sur le livre, comme la Carte d'Identité — et son glossaire
  // alimente les `GlossaryEntry`, qui sont ce depuis quoi le lexique sera GÉNÉRÉ (docs/06 §2).
  "A3-bible-du-livre": async ({ prisma, bookId, output, locale }) => {
    await prisma.book.update({ where: { id: bookId }, data: { bible: output as never } });

    const glossaire = (output as { glossary?: unknown }).glossary;
    // PR 47, point 7 : ajouts ET retrait dans UNE transaction (une panne en route ne laisse ni
    // demi-lexique ni lexique vidé), et rien n'est retiré si le glossaire reçu est vide ou absent.
    const ids = await prisma.$transaction(async (tx) => {
      const ids: string[] = [];
      if (Array.isArray(glossaire)) {
        for (const brut of glossaire) {
          const terme = brut as {
            term?: unknown;
            definition?: unknown;
            chapterPositions?: unknown;
          };
          if (typeof terme.term !== "string" || typeof terme.definition !== "string") continue;
          const positions = Array.isArray(terme.chapterPositions)
            ? terme.chapterPositions.filter((p): p is number => typeof p === "number")
            : [];
          const ligne = await tx.glossaryEntry.upsert({
            where: { bookId_language_term: { bookId, language: locale, term: terme.term } },
            // La définition est mise à jour, mais PAS `approved` : l'approbation appartient au
            // Tribunal et à l'humain (ADR-9). La réinitialiser à chaque passe ferait perdre
            // une validation déjà donnée ; la forcer à `true` mettrait dans le livre un terme
            // que personne n'a relu.
            update: { definition: terme.definition },
            create: {
              bookId,
              language: locale,
              term: terme.term,
              definition: terme.definition,
              firstChapter: positions.length > 0 ? Math.min(...positions) : 1,
            },
            select: { id: true },
          });
          ids.push(ligne.id);
        }
      }
      // Une bible REFAITE (refus du sommaire, 3.5-b) remplace l'ancienne : un terme que la
      // nouvelle bible n'a plus ne reste pas dans le lexique. Un terme déjà APPROUVÉ par
      // l'humain (ADR-9) n'est jamais retiré en silence, et un glossaire vide ne retire rien.
      if (ids.length > 0) {
        await tx.glossaryEntry.deleteMany({
          where: { bookId, language: locale, approved: false, id: { notIn: ids } },
        });
      }
      return ids;
    });
    return { type: "bible", ids: [bookId, ...ids] };
  },

  // Les briefs se rangent SUR les chapitres : c'est `Chapter.brief` (docs/04), et c'est ce
  // qui fait que le rédacteur du chapitre 4 lit le brief du chapitre 4 et pas un tableau.
  "A4-briefs-chapitres": async ({ prisma, bookId, chapterCount, output, locale }) => {
    const briefs = champ(output, "briefs", estTableau);
    // Le plan fixe le nombre de chapitres (docs/06 §3) ; A4 peut en rendre davantage. Les
    // ranger tous créait des `Chapter` que le plan ne fera JAMAIS écrire : des chapitres
    // fantômes, sans version, qui gonflent le sommaire et le manuscrit assemblé sans qu'un
    // seul mot n'existe. Le nombre planifié fait autorité.
    const planifies = chapterCount;
    const ids: string[] = [];
    const surnumeraires: number[] = [];
    for (const brut of briefs) {
      const entree = brut as { position?: unknown; workingTitle?: unknown; brief?: unknown };
      if (typeof entree.position !== "number" || typeof entree.workingTitle !== "string") continue;
      if (entree.position > planifies) {
        surnumeraires.push(entree.position);
        continue;
      }
      const chapitre = await prisma.chapter.upsert({
        where: {
          bookId_language_position: {
            bookId,
            language: locale,
            position: positionDuChapitre(entree.position),
          },
        },
        update: { title: entree.workingTitle, brief: entree.brief as never },
        create: {
          bookId,
          language: locale,
          position: positionDuChapitre(entree.position),
          kind: "chapitre",
          title: entree.workingTitle,
          brief: entree.brief as never,
        },
        select: { id: true },
      });
      ids.push(chapitre.id);
    }
    if (surnumeraires.length > 0) {
      // Le plan et l'architecte ne décrivent pas le même livre. Ranger les briefs en trop
      // aurait créé des chapitres fantômes ; les ignorer en silence aurait laissé le sommaire
      // promettre des chapitres que rien n'écrira. On refuse, en nommant les positions.
      throw new BookForgeError(
        "LLM_OUTPUT_INVALID",
        `A4 rend des briefs pour les chapitres ${surnumeraires.join(", ")}, alors que le plan ` +
          `en fixe ${planifies} : le sommaire et le plan de run décrivent deux livres.`,
        { planifies, surnumeraires },
      );
    }
    return { type: "brief_batch", ids };
  },

  /* ---------------------------------------------------------------- écriture */

  // E2 écrit les 300 premiers mots séparément (annexe 99 C.4) ; E3 écrit le chapitre
  // ENTIER, ouverture comprise. Persister E2 comme une version de chapitre serait donc
  // écrire un chapitre de 300 mots que E3 remplacerait aussitôt — bruit dans l'historique
  // des versions, et un `MANUSCRIT-COMPLET` momentanément faux si le run s'arrêtait entre
  // les deux. L'ouverture reste dans `StepState.output`, d'où E3 la relit.
  "E3-redacteur-chapitre": async ({ prisma, bookId, step, template, output, locale }) => {
    const index = exigeChapitre(step);
    const { chapterId, versionId } = await upsertPiece(
      { prisma },
      {
        bookId,
        locale,
        position: positionDuChapitre(index),
        kind: "chapitre",
        // Le titre définitif vient de E7 ; à ce stade c'est celui du brief, déjà posé par A4.
        title: await titreExistant(prisma, bookId, locale, positionDuChapitre(index), index),
        content: champ(output, "content", estTexte),
        producedBy: template.key,
      },
    );
    return { type: "chapter_version", ids: [chapterId, versionId] };
  },

  // Le résumé de continuité s'attache à la VERSION courante du chapitre : c'est lui que le
  // chapitre suivant relit (`previousSummaries`). Le ranger ailleurs le désolidariserait du
  // texte qu'il résume, et une réécriture laisserait un résumé périmé en place.
  "E4-resumeur-continuite": async ({ prisma, bookId, step, output, locale }) => {
    const index = exigeChapitre(step);
    const chapitre = await prisma.chapter.findUnique({
      where: {
        bookId_language_position: { bookId, language: locale, position: positionDuChapitre(index) },
      },
      select: { currentVersionId: true },
    });
    if (chapitre?.currentVersionId == null) {
      throw new BookForgeError(
        "ILLEGAL_TRANSITION",
        `E4 résume le chapitre ${index}, qui n'a aucune version écrite.`,
        { chapterIndex: index },
      );
    }
    await prisma.chapterVersion.update({
      where: { id: chapitre.currentVersionId },
      data: { summary: champ(output, "summary", estTexte) },
    });
    return { type: "chapter_version", ids: [chapitre.currentVersionId] };
  },

  "E0-preambule": pieceFixe("preambule", POSITION_PREAMBULE, "Préambule"),
  "E5-intro-magistrale": pieceFixe("introduction", POSITION_INTRODUCTION, "Introduction"),

  // Conclusion et essentiel se placent APRÈS le dernier chapitre : leur position dépend donc
  // du nombre de chapitres, que le plan connaît. D'où un persisteur propre plutôt que
  // `pieceFixe`, qui suppose une position constante.
  "E6-conclusion-envol": async ({ prisma, bookId, template, output, locale }) => {
    const position = (await derniereePositionDeChapitre(prisma, bookId, locale)) + 1;
    const { chapterId, versionId } = await upsertPiece(
      { prisma },
      {
        bookId,
        locale,
        position,
        kind: "conclusion",
        title: "Conclusion",
        content: champ(output, "content", estTexte),
        producedBy: template.key,
      },
    );
    return { type: "chapter_version", ids: [chapterId, versionId] };
  },

  "E9-essentiel-du-livre": async ({ prisma, bookId, template, output, locale }) => {
    const position = (await derniereePositionDeChapitre(prisma, bookId, locale)) + 2;
    const { chapterId, versionId } = await upsertPiece(
      { prisma },
      {
        bookId,
        locale,
        position,
        kind: "essentiel",
        title: "L'essentiel du livre",
        content: champ(output, "content", estTexte),
        producedBy: template.key,
      },
    );
    return { type: "chapter_version", ids: [chapterId, versionId] };
  },

  /* ---------------------------------------------------------- passes globales */

  // W4 (harmonisation) et W6 (typographie) rendent des ÉDITIONS ANCRÉES sur le manuscrit
  // complet (docs/06 §2). Sans ce persisteur, les deux passes étaient payées et n'écrivaient
  // pas un caractère : le « manuscrit complet » du gate du lot 3 était le texte brut de E3.
  //
  // W5 est traité de la même façon quand ses constats portent une correction ; ceux qui n'en
  // portent pas restent dans `StepState.output` et alimenteront le Tribunal (lot 4).
  "W4-harmonisateur": appliquerPasseGlobale("W4 (harmonisation)"),
  "W6-polisseur-typographique": appliquerPasseGlobale("W6 (typographie)"),
  "W5-verificateur-final-faits": appliquerPasseGlobale("W5 (vérification des faits)"),

  // E8 (tension) et E10 (phrases-choc) sont EXACTEMENT le même cas que W4, et n'avaient
  // pourtant aucun persisteur : leurs sorties restaient dans `StepState`, et rien, nulle
  // part, ne les lisait. Deux passes complètes payées en quota, jugées ensuite par J15 et le
  // Juge Buzz — sur un manuscrit qui ne les avait jamais reçues.
  //
  // Ce qui l'a caché si longtemps : `persistOutput` rend `{ type: "none" }` quand aucun
  // persisteur n'est déclaré. C'est le bon comportement pour une étape d'analyse, dont la
  // sortie n'a rien à écrire dans le livre ; c'est un silence total pour une étape de
  // réécriture. Rien ne distinguait les deux, et l'étape passait `done` dans les deux cas.
  //
  // Elles ne diffèrent de W4 que par le NOM de leurs champs — `anchor`/`replacement` au lieu
  // de `before`/`after`, `chapterIndex` au lieu de `chapterId`. `extraireEditions` normalise
  // désormais les trois vocabulaires, plutôt que d'imposer le sien : trois gabarits écrits
  // sur trois lots ont nommé la même chose de trois façons, et c'est au lecteur de s'adapter.
  "E8-tension-narrative": appliquerPasseGlobale("E8 (tension narrative)"),
  "E10-phrases-choc": appliquerPasseGlobale("E10 (phrases-choc)"),

  /**
   * Z2 réécrit la PREMIÈRE PAGE du livre — celle que l'acheteur lit dans « Feuilleter ».
   *
   * Son schéma le dit sans ambiguïté : « la page elle-même, en pivot : c'est du contenu du
   * livre (docs/06 §2) ». Elle n'était persistée nulle part. Le Juge Buzz notait ensuite une
   * page qui n'existait que dans `StepState`, pendant que l'acheteur en lisait une autre.
   *
   * Le remplacement est ANCRÉ, comme toutes les passes globales : on ne pose la nouvelle page
   * que si l'ancienne se retrouve mot pour mot en tête du premier chapitre. Si le manuscrit a
   * bougé entre la lecture et l'écriture, on refuse plutôt que d'écraser — poser une page
   * réécrite à partir d'un texte disparu laisserait deux ouvertures qui se répondent mal, et
   * personne pour s'en apercevoir avant l'impression.
   */
  "Z2-hook-premiere-page": async ({ prisma, bookId, output, locale, pieces, openingAnchor }) => {
    const page = champ(output, "content", (v): v is string => typeof v === "string");
    const premier = [...pieces]
      .filter((piece) => piece.kind === "chapitre")
      .sort((a, b) => a.position - b.position)[0];

    if (premier === undefined || openingAnchor === undefined || openingAnchor.length === 0) {
      throw new BookForgeError(
        "ILLEGAL_TRANSITION",
        "Z2 a réécrit la première page, mais le manuscrit ne porte aucun chapitre où la poser.",
        { bookId },
      );
    }
    if (!premier.content.startsWith(openingAnchor)) {
      throw new BookForgeError(
        "ILLEGAL_TRANSITION",
        "Z2 a réécrit une première page qui n'est plus en tête du premier chapitre : le " +
          "manuscrit a changé entre la lecture et l'écriture. La page n'est pas posée.",
        { bookId, chapitre: premier.position },
      );
    }

    const { versionId } = await upsertPiece(
      { prisma },
      {
        bookId,
        locale,
        position: premier.position,
        kind: premier.kind,
        title: premier.title,
        content: page + premier.content.slice(openingAnchor.length),
        producedBy: "Z2-hook-premiere-page",
        summary: premier.summary,
      },
    );
    return { type: "chapter_version", ids: [versionId] };
  },

  // E7 réécrit TOUS les titres d'un bloc : ils se posent sur les chapitres existants. Un
  // titre qui resterait dans une sortie d'étape ne serait jamais imprimé.
  "E7-titres-internes": async ({ prisma, bookId, output, locale }) => {
    const titres = champ(output, "chapterTitles", estTableau);
    const retenus = titres
      .map((brut) => brut as { index?: unknown; title?: unknown })
      .filter(
        (titre): titre is { index: number; title: string } =>
          typeof titre.index === "number" && typeof titre.title === "string",
      );

    // Les chapitres visés sont vérifiés AVANT toute écriture. Un `update` sur une position
    // inexistante levait une erreur Prisma brute — « An operation failed because it depends
    // on one or more records that were required but not found » — après avoir déjà renommé
    // les précédents : le livre se retrouvait à moitié retitré, sur un message qui ne
    // nommait ni le chapitre ni la cause.
    const existants = await prisma.chapter.findMany({
      where: {
        bookId,
        language: locale,
        position: { in: retenus.map((titre) => positionDuChapitre(titre.index)) },
      },
      select: { position: true },
    });
    const positions = new Set(existants.map((chapitre) => chapitre.position));
    const absents = retenus
      .filter((titre) => !positions.has(positionDuChapitre(titre.index)))
      .map((titre) => titre.index);
    if (absents.length > 0) {
      throw new BookForgeError(
        "LLM_OUTPUT_INVALID",
        `E7 retitre les chapitres ${absents.join(", ")}, qui n'existent pas dans ce livre : ` +
          `aucun titre n'a été appliqué.`,
        { absents },
      );
    }

    const ids: string[] = [];
    for (const titre of retenus) {
      const chapitre = await prisma.chapter.update({
        where: {
          bookId_language_position: {
            bookId,
            language: locale,
            position: positionDuChapitre(titre.index),
          },
        },
        data: { title: titre.title },
        select: { id: true },
      });
      ids.push(chapitre.id);
    }
    return { type: "chapter_version", ids };
  },

  /* ------------------------------------------------------ traduction (docs/12) */

  // T1 fige le glossaire EN : chaque paire source→target devient une `GlossaryEntry`
  // langue cible (docs/12 §1.1 « écrit dans GlossaryEntry langue en »), idempotente par
  // (livre, langue, terme). La définition EN est la note d'arbitrage à défaut d'une
  // définition dédiée — mieux qu'un champ vide, et l'harmonisation peut l'affiner.
  "T1-bible-traduction": async ({ prisma, bookId, output, locale }) => {
    const bible = output as { glossary?: unknown };
    const paires = Array.isArray(bible.glossary) ? bible.glossary : [];
    const ids: string[] = [];
    // « Un concept = UN terme, réutilisé partout » (docs/12 §1.1) : deux concepts
    // français qui visent le MÊME terme cible les fusionneraient en une seule entrée,
    // la note du second perdue en silence (casseur lot 7, B6). L'invariant se vérifie
    // avant la première écriture.
    const cibles = new Map<string, string>();
    for (const brute of paires) {
      const paire = brute as { source?: unknown; target?: unknown };
      if (typeof paire.source !== "string" || typeof paire.target !== "string") continue;
      const deja = cibles.get(paire.target);
      if (deja !== undefined && deja !== paire.source) {
        throw new BookForgeError(
          "LLM_OUTPUT_INVALID",
          `Bible T1 : « ${deja} » et « ${paire.source} » visent tous deux le terme ` +
            `« ${paire.target} » — docs/12 §1.1 exige un concept = UN terme, et un terme = ` +
            `UN concept.`,
          { target: paire.target },
        );
      }
      cibles.set(paire.target, paire.source);
    }

    for (const brute of paires) {
      const paire = brute as { source?: unknown; target?: unknown; note?: unknown };
      // Une chaîne VIDE passait le contrôle de type et créait une entrée de glossaire au
      // terme vide, définie « équivalent du terme français «  » » (casseur lot 7, B7).
      if (
        typeof paire.source !== "string" ||
        typeof paire.target !== "string" ||
        paire.source.trim().length === 0 ||
        paire.target.trim().length === 0
      ) {
        continue;
      }
      const entree = await prisma.glossaryEntry.upsert({
        where: { bookId_language_term: { bookId, language: locale, term: paire.target } },
        create: {
          bookId,
          language: locale,
          term: paire.target,
          definition:
            typeof paire.note === "string" && paire.note.length > 0
              ? paire.note
              : `Equivalent of the French term « ${paire.source} ».`,
          // L'approbation vient du Tribunal EN, jamais de la traduction elle-même.
          approved: false,
          firstChapter: 1,
        },
        update: {},
        select: { id: true },
      });
      ids.push(entree.id);
    }
    return { type: "glossary", ids };
  },

  // T2 : la pièce traduite entre en base APRÈS la vérification mécanique post-T2
  // (docs/12 §1.2) — balises et figKeys préservés à l'identique, comparés à l'inventaire
  // du texte SOURCE, jamais à la déclaration du modèle.
  "T2-traducteur-chapitre": async ({ prisma, bookId, step, output, locale, piecesSource }) => {
    const source = pieceSourceDeTraduction(step, piecesSource ?? []);
    const contenuBrut = champ(output, "content", estTexte);

    const attendu = inventaireBalises([source]);
    const obtenu = inventaireBalises([{ title: source.title, content: contenuBrut }]);
    const ecarts: string[] = [];
    if (attendu.length !== obtenu.length) {
      ecarts.push(
        `${attendu.length} balise(s) dans la source, ${obtenu.length} dans la traduction`,
      );
    }
    for (let i = 0; i < Math.min(attendu.length, obtenu.length); i += 1) {
      const a = attendu[i];
      const b = obtenu[i];
      if (a === undefined || b === undefined) break;
      if (a.kind !== b.kind) {
        ecarts.push(`balise n°${i + 1} : « ${a.kind} » attendu, « ${b.kind} » trouvé`);
      } else if (a.kind === "fig" && a.value !== b.value) {
        // La figKey est un IDENTIFIANT, pas un texte : elle ne se traduit jamais.
        ecarts.push(`figKey n°${i + 1} : « ${a.value} » attendu, « ${b.value} » trouvé`);
      }
    }
    // Le TERME d'un lexique se traduit (D-031 §2), mais la DISTINCTION des concepts doit
    // survivre : deux termes sources différents rendus par le même terme cible
    // fusionneraient deux concepts en un, sans que rien ne le dise (casseur lot 7, B4).
    const distincts = (tags: { kind: string; value: string }[]): number =>
      new Set(tags.filter((tag) => tag.kind === "lexique").map((tag) => tag.value)).size;
    if (distincts(attendu) !== distincts(obtenu)) {
      ecarts.push(
        `${distincts(attendu)} terme(s) de lexique DISTINCTS dans la source, ` +
          `${distincts(obtenu)} dans la traduction : deux concepts ont fusionné`,
      );
    }
    if (ecarts.length > 0) {
      throw new BookForgeError(
        "LLM_OUTPUT_INVALID",
        `Vérification post-T2 (docs/12 §1.2) — balises non préservées dans « ${source.title} » : ` +
          ecarts.join(" | "),
        { step: step.key, ecarts },
      );
    }

    // Le titre EN arrive en PREMIÈRE LIGNE `# …` du contenu (contrat du gabarit T2,
    // D-031) : extrait comme titre de pièce, retiré du corps. `[ \t]+` et non `\s+` —
    // `\s` avale les sauts de ligne, et un `#` nu volait la première phrase du texte
    // comme titre, la retirant du livre publié (casseur lot 7, B5).
    /**
     * LE TITRE VIENT DU CHAMP, plus d'une convention d'écriture.
     *
     * Il était déduit d'un `# Titre` en tête du contenu, avec repli sur le titre FRANÇAIS
     * quand la ligne manquait. Rien n'imposait cette forme au modèle : le livre anglais du
     * run 7 est sorti avec ses sept titres en français, et rien ne l'a dit — ni la
     * fabrication, ni les juges de fond, qui lisent le CORPS des pièces.
     *
     * Le `#` de tête n'est retiré QUE s'il répète le titre rendu. La règle d'avant retirait
     * toute première ligne commençant par `#` : un `#` nu volait la première phrase du
     * chapitre, qui disparaissait du livre publié (casseur lot 7, B5). Comparer au titre
     * distingue enfin les deux cas — un titre répété, qu'il faut retirer pour ne pas
     * l'imprimer deux fois sous l'en-tête ; un intertitre ou une coquille, qui appartient au
     * texte et n'a pas à être mangé.
     */
    const title = titreDeLaPiece(source.kind, locale, champ(output, "title", estTexte));
    const enTete = /^#[ \t]+(.+)\n+/.exec(contenuBrut);
    const repeteLeTitre = enTete !== null && enTete[1]?.trim() === title.trim();
    const content =
      repeteLeTitre && enTete !== null ? contenuBrut.slice(enTete[0].length) : contenuBrut;

    const { chapterId, versionId } = await upsertPiece(
      { prisma },
      {
        bookId,
        locale,
        position: source.position,
        kind: source.kind,
        title,
        content,
        producedBy: "T2-traducteur-chapitre",
        summary: null,
      },
    );
    return { type: "chapter_version", ids: [chapterId, versionId] };
  },

  // T3 : les corrections d'harmonisation sont ANCRÉES (citation exacte) et appliquées
  // aux pièces EN — la même mécanique d'éditions que W4/W6. L'intégrité de balises
  // rendue par le modèle est un rapport ; la vérité mécanique a déjà été établie par la
  // vérification post-T2, pièce par pièce.
  "T3-harmonisateur-en": async (args) => appliquerHarmonisationEn(args),

  // T4 : le verdict du juge natif entre dans la table Verdict comme tout verdict — la
  // trace docs/04, et le Tribunal EN qui suit peut le relire.
  "T4-juge-natif": async ({ prisma, runId, output, locale }) => {
    const { id, passed, score } = await enregistrerVerdictNatif({
      prisma,
      runId,
      output,
      locale,
      loop: 1,
    });
    if (!passed) {
      // Un juge natif qui refuse bloque la branche EN : trois tentatives (docs/06 §5),
      // puis l'arbitrage humain habituel — jamais un livre EN qui « sent la traduction »
      // publié parce que personne n'a regardé le verdict.
      throw new BookForgeError(
        "LLM_OUTPUT_INVALID",
        `T4-juge-natif refuse le manuscrit ${locale} (note ${String(score)}).`,
        { runId },
      );
    }
    return { type: "verdict", ids: [id] };
  },
});

/**
 * L'APPLICATION D'UNE HARMONISATION ANGLAISE, hors de son persisteur.
 *
 * Elle est extraite parce qu'elle sert DEUX fois : à l'étape `T3:en`, par le chemin normal
 * des persisteurs ; et dans la boucle de correction native (`traduction.ts`), qui rejoue T3
 * avec les reproches du juge et a besoin des pièces corrigées EN MÉMOIRE pour les faire
 * relire au juge sans repasser par la base. Recopier cette mécanique aurait dédoublé la
 * vérification d'intégrité des balises — c'est-à-dire le seul garde-fou qui empêche une
 * correction d'effacer une figure du livre anglais.
 */
/**
 * LA PIÈCE QUE VISE UNE CORRECTION — nommée par le modèle, ou RETROUVÉE par sa citation.
 *
 * `chapterKey` était obligatoire, et c'était demander au modèle une comptabilité que le code
 * peut faire seul. La boucle de correction native l'a prouvé sur le run 7 : nourri des
 * reproches du juge, T3 rend des `before`/`after` justes et OMET la clé de chapitre — la
 * réponse est refusée par le schéma, la relance corrective de la passerelle n'y change rien,
 * et la correction entière est perdue pour une case administrative.
 *
 * Or la citation est EXACTE par contrat : c'est elle, pas la clé, qui désigne la cible.
 *
 * Et elle peut en désigner PLUSIEURS. Une première version refusait comme ambiguë une
 * citation présente dans deux pièces ; le run 7 a montré ce que ce refus coûte : « Follow up
 * too often and you stop looking persistent… » vit mot pour mot dans le chapitre 3 et dans
 * la pièce de synthèse, dont le métier est précisément de reprendre les phrases du livre.
 * L'étape mourait sur une situation structurellement normale. L'harmonisateur n'a pas de
 * cible unique — son métier est d'unifier la terminologie PARTOUT : deux pièces porteuses
 * demandent deux corrections, jamais un abandon. L'ambiguïté DANS une pièce reste refusée,
 * elle, par `appliquerEditions` : c'est une autre question, et elle est toujours tenue.
 */
function piecesDeLaCorrection(
  pieces: readonly PieceEcrite[],
  chapterKey: unknown,
  citation: string,
): PieceEcrite[] {
  const porteuses = pieces.filter((candidate) => candidate.content.includes(citation));
  if (porteuses.length > 0) return porteuses;

  // La citation ne se retrouve nulle part : la clé reste un dernier recours, et
  // `exigerApplication` dira ensuite précisément ce qui n'a pas mordu.
  if (typeof chapterKey === "string") {
    const nommee = pieces.find(
      (candidate) => candidate.title === chapterKey || String(candidate.position) === chapterKey,
    );
    if (nommee !== undefined) return [nommee];
  }
  return [];
}

/**
 * LE RENOMMAGE D'UN TERME FIGÉ, partout à la fois.
 *
 * Un terme du glossaire vit sous deux formes dans le manuscrit : dans sa balise
 * `{{lexique:…}}`, et en clair dans les phrases. Les deux doivent changer ensemble — un
 * terme renommé à moitié donne deux mots pour un concept, exactement ce que la bible existe
 * pour interdire. La balise est délimitée, donc sûre ; le texte nu est remplacé aux
 * FRONTIÈRES DE MOT, pour qu'un terme court n'aille pas manger l'intérieur d'un autre mot.
 */
function renommerTerme(contenu: string, ancien: string, nouveau: string): string {
  const echappe = ancien.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const capitale = (mot: string): string => mot.charAt(0).toUpperCase() + mot.slice(1);
  return contenu
    .replace(new RegExp(`\\{\\{lexique:${echappe}\\}\\}`, "g"), `{{lexique:${nouveau}}}`)
    .replace(new RegExp(`\\b${echappe}\\b`, "g"), nouveau)
    .replace(new RegExp(`\\b${capitale(echappe)}\\b`, "g"), capitale(nouveau));
}

/**
 * LES TERMES QUE LE JUGE A FAIT ROUVRIR.
 *
 * `terminologyLocked` était un accusé de réception : T3 y listait ce qu'il avait gardé
 * verrouillé, et le code n'en lisait rien. Mesuré sur le run 7 — le juge natif déclare « the
 * move » incompréhensible pour un lecteur américain, et T3 répond dans sa note « locked term
 * kept everywhere, the term itself was not touched ». Il obéissait : T1 fige à l'aveugle, T2
 * et T3 n'ont pas le droit d'y toucher, T4 refuse en boucle. Le livre était verrouillé dans
 * un cul-de-sac par construction.
 *
 * Une entrée dont la cible DIFFÈRE de celle que T1 avait figée est désormais un arbitrage :
 * la bible suit, et le manuscrit entier est renommé. Une entrée identique reste ce qu'elle
 * a toujours été — une confirmation, qui ne déclenche rien.
 */
async function renommagesArbitres({
  prisma,
  runId,
  locale,
  output,
}: {
  prisma: PrismaClient;
  runId: string;
  locale: string;
  output: unknown;
}): Promise<{ ancien: string; nouveau: string; note?: string }[]> {
  const rapport = output as { terminologyLocked?: unknown };
  const arbitrages = Array.isArray(rapport.terminologyLocked) ? rapport.terminologyLocked : [];
  if (arbitrages.length === 0) return [];

  const bible = await prisma.stepState.findFirst({
    where: { runId, stepKey: `T1:${locale}` },
    select: { output: true },
  });
  const paires = (bible?.output as { glossary?: unknown } | null)?.glossary;
  if (!Array.isArray(paires)) return [];

  const figes = new Map<string, string>();
  for (const brute of paires) {
    const paire = brute as { source?: unknown; target?: unknown; arbitre?: unknown };
    // UN TERME NE SE RÉ-ARBITRE QU'UNE FOIS. Sans cette borne, mesuré sur le run 7 : « votre
    // matière » est passé par raw material → source material → real material → raw material
    // → stuff en quatre tours, et la bible a fini avec deux entrées pour un concept. Le
    // ballottage est pire que le terme fautif — c'est précisément ce que la bible interdit.
    // Une chance de corriger ; si le juge insiste encore, c'est un désaccord pour l'humain.
    if (paire.arbitre === true) continue;
    if (typeof paire.source === "string" && typeof paire.target === "string") {
      figes.set(paire.source, paire.target);
    }
  }

  const renommages: { ancien: string; nouveau: string; note?: string }[] = [];
  for (const brute of arbitrages) {
    const arbitrage = brute as { source?: unknown; target?: unknown; note?: unknown };
    if (typeof arbitrage.source !== "string" || typeof arbitrage.target !== "string") continue;
    const ancien = figes.get(arbitrage.source);
    if (ancien === undefined || ancien === arbitrage.target) continue;
    renommages.push({
      ancien,
      nouveau: arbitrage.target,
      note: typeof arbitrage.note === "string" ? arbitrage.note : undefined,
    });
  }
  return renommages;
}

export async function appliquerHarmonisationEn({
  prisma,
  runId,
  bookId,
  output,
  locale,
  pieces,
}: {
  prisma: PrismaClient;
  runId: string;
  bookId: string;
  output: unknown;
  locale: string;
  pieces: readonly PieceEcrite[];
}): Promise<ArtifactRef> {
  {
    const rapport = output as { fixes?: unknown };
    const brutes = Array.isArray(rapport.fixes) ? rapport.fixes : [];
    if (brutes.length === 0) return { type: "none" };

    // Les corrections passent par la MÊME mécanique d'éditions ancrées que W4/W6
    // (`appliquerEditions`) : une ancre présente DEUX FOIS est refusée, là où
    // `String.replace` ne touchait que la première occurrence — pour un harmonisateur
    // dont le métier est d'unifier la terminologie PARTOUT, c'était le pire repli
    // possible : moitié « safe copy », moitié « backup copy », étape déclarée faite
    // (casseur lot 7, B1).
    const editions: AnchoredEdit[] = [];
    for (const brute of brutes) {
      const fix = brute as { chapterKey?: unknown; before?: unknown; after?: unknown };
      if (typeof fix.before !== "string" || typeof fix.after !== "string") continue;

      const porteuses = piecesDeLaCorrection(pieces, fix.chapterKey, fix.before);
      if (porteuses.length === 0) {
        throw new BookForgeError(
          "LLM_OUTPUT_INVALID",
          typeof fix.chapterKey === "string"
            ? `Correction T3 sur « ${fix.chapterKey} » : aucune pièce de ce nom ni de cette ` +
                `position, et la citation ne se retrouve dans aucune pièce.`
            : `Correction T3 sans pièce nommée : la citation « ${fix.before.slice(0, 60)}… » ` +
                `ne se retrouve dans aucune pièce.`,
          { chapterKey: typeof fix.chapterKey === "string" ? fix.chapterKey : null },
        );
      }
      for (const piece of porteuses) {
        editions.push({ chapterId: piece.title, before: fix.before, after: fix.after });
      }
    }
    const renommages = await renommagesArbitres({ prisma, runId, locale, output });
    if (editions.length === 0 && renommages.length === 0) return { type: "none" };

    const resultat = appliquerEditions(pieces, editions, { langue: locale });
    // Une correction dont la cible est introuvable ou ambiguë est INAPPLICABLE :
    // docs/12 §1.4 impose la citation exacte précisément pour que cet échec soit
    // détectable, et `exigerApplication` lève avec le détail.
    if (editions.length > 0) exigerApplication("T3-harmonisateur-en", resultat);

    // Le contenu final de CHAQUE pièce : l'édition ancrée quand il y en a une, puis les
    // renommages de termes — qui touchent aussi les pièces qu'aucune correction ne visait.
    const finales = new Map<number, string>(pieces.map((p) => [p.position, p.content]));
    for (const modifiee of resultat.updated) finales.set(modifiee.position, modifiee.content);
    for (const [position, contenu] of finales) {
      let sortie = contenu;
      for (const { ancien, nouveau } of renommages) sortie = renommerTerme(sortie, ancien, nouveau);
      finales.set(position, sortie);
    }

    const ids: string[] = [];
    for (const [position, contenuFinal] of finales) {
      const piece = pieces.find((candidate) => candidate.position === position);
      /* c8 ignore next — `finales` est construite depuis `pieces`. */
      if (piece === undefined) continue;
      if (contenuFinal === piece.content) continue;
      const modifiee = { position, content: contenuFinal };

      // T3 tourne APRÈS T2 : la vérification post-T2 ne dit RIEN de ce que
      // l'harmonisation vient de faire. Un fix dont le `before` couvre une balise
      // (« {{fig:…}} » → « the diagram above ») la ferait disparaître du livre anglais
      // — re-vérifié ici, pièce par pièce (casseur lot 7, B2).
      const avant = inventaireBalises([{ title: piece.title, content: piece.content }]);
      const apres = inventaireBalises([{ title: piece.title, content: modifiee.content }]);
      const signature = (tags: { kind: string; value: string }[]): string =>
        tags.map((tag) => `${tag.kind}:${tag.kind === "fig" ? tag.value : ""}`).join("|");
      if (signature(avant) !== signature(apres)) {
        throw new BookForgeError(
          "LLM_OUTPUT_INVALID",
          `Harmonisation T3 : une correction a détruit ou déplacé une balise dans ` +
            `« ${piece.title} » (${avant.length} balise(s) avant, ${apres.length} après).`,
          { piece: piece.title },
        );
      }

      const { versionId } = await upsertPiece(
        { prisma },
        {
          bookId,
          locale,
          position: piece.position,
          kind: piece.kind,
          title: piece.title,
          content: modifiee.content,
          producedBy: "T3-harmonisateur-en",
          summary: piece.summary,
        },
      );
      ids.push(versionId);
    }

    // La bible suit le manuscrit. Sans cela, le terme renommé dans le texte resterait figé
    // dans le glossaire, et la prochaine étape qui le lit le réimposerait — la correction
    // aurait l'air appliquée et ne tiendrait pas une étape.
    for (const { ancien, nouveau, note } of renommages) {
      const existante = await prisma.glossaryEntry.findUnique({
        where: { bookId_language_term: { bookId, language: locale, term: ancien } },
        select: { id: true, definition: true, firstChapter: true },
      });
      if (existante !== null) {
        /*
         * Le nouveau terme peut DÉJÀ exister : deux concepts que le juge pousse vers le même
         * mot, un aller-retour, ou un doublon laissé par un cycle antérieur. Une version
         * précédente vérifiait puis renommait — et s'est cassée en production sur un cas que
         * la vérification ne couvrait pas (unique constraint sur bookId+language+term).
         *
         * Plutôt que d'énumérer les collisions, on les rend impossibles : toute AUTRE ligne
         * portant déjà le nouveau terme est effacée d'abord. La bible garde une entrée par
         * concept, ce pour quoi elle existe, et le renommage ne peut plus échouer.
         */
        await prisma.glossaryEntry.deleteMany({
          where: { bookId, language: locale, term: nouveau, NOT: { id: existante.id } },
        });
        await prisma.glossaryEntry.update({
          where: { id: existante.id },
          data: { term: nouveau, definition: note ?? existante.definition, approved: false },
        });
        continue;
      }
      // L'ancienne entrée peut manquer — une reprise de branche efface le glossaire de la
      // langue avant de le refaire. Le manuscrit vient d'être renommé : la bible doit porter
      // le nouveau terme dans tous les cas, sans quoi elle contredit le livre.
      await prisma.glossaryEntry.upsert({
        where: { bookId_language_term: { bookId, language: locale, term: nouveau } },
        create: {
          bookId,
          language: locale,
          term: nouveau,
          definition: note ?? `Arbitré par le juge natif en remplacement de « ${ancien} ».`,
          approved: false,
          firstChapter: 1,
        },
        update: {},
        select: { id: true },
      });
    }

    // La SORTIE DE T1 porte elle aussi le renommage.
    //
    // C'est elle, pas la table, qui alimente la variable `translationBible` de tous les
    // gabarits de traduction, et le croisement qui détecte les termes contestés. La laisser
    // périmée montrerait à l'harmonisateur un glossaire qui contredit le manuscrit qu'il
    // relit : il « corrigerait » la dérive en restaurant le terme que le juge venait de
    // faire changer, et le tour suivant recommencerait.
    if (renommages.length > 0) {
      const etape = await prisma.stepState.findFirst({
        where: { runId, stepKey: `T1:${locale}` },
        select: { id: true, output: true },
      });
      const sortie = etape?.output as { glossary?: unknown } | null;
      if (etape !== null && sortie !== null && Array.isArray(sortie.glossary)) {
        const aJour = sortie.glossary.map((brute) => {
          const paire = brute as { target?: unknown };
          const renomme = renommages.find((r) => r.ancien === paire.target);
          // `arbitre` ferme la porte : ce concept a eu son tour, il ne rouvrira plus.
          return renomme === undefined
            ? brute
            : { ...(brute as object), target: renomme.nouveau, arbitre: true };
        });
        await prisma.stepState.update({
          where: { id: etape.id },
          data: { output: { ...sortie, glossary: aJour } as never },
        });
      }
    }
    return { type: "chapter_version", ids };
  }
}

/**
 * L'ÉCRITURE D'UN VERDICT NATIF, sans la décision qui va avec.
 *
 * Le persisteur de T4 refuse et lève ; la boucle de correction (`traduction.ts`), elle, a
 * besoin d'ENREGISTRER un refus pour pouvoir le corriger et rejuger. Séparer l'écriture de
 * la sanction est ce qui permet aux deux d'exister sans que l'une simule l'autre : le
 * verdict entre en base une fois, avec son numéro de tour, et c'est l'appelant qui dit ce
 * qu'il en fait.
 */
export async function enregistrerVerdictNatif({
  prisma,
  runId,
  output,
  locale,
  loop,
}: {
  prisma: PrismaClient;
  runId: string;
  output: unknown;
  locale: string;
  loop: number;
}): Promise<{ id: string; passed: boolean; score: number; charges: unknown[] }> {
  const verdict = output as { score?: unknown; passed?: unknown; findings?: unknown };
  const charges = Array.isArray(verdict.findings) ? verdict.findings : [];
  const score = typeof verdict.score === "number" ? verdict.score : 0;
  const cree = await prisma.verdict.create({
    data: {
      runId,
      judgeKey: "T4-juge-natif",
      language: locale,
      targetType: "manuscript",
      targetId: `manuscrit:${locale}`,
      loop,
      score,
      charges: charges as never,
      passed: verdict.passed === true,
    },
    select: { id: true },
  });
  return { id: cree.id, passed: verdict.passed === true, score, charges };
}

/* ================================================================== utilitaires */

/** Titre déjà posé par A4, ou un titre de repli explicite si le brief manque. */
async function titreExistant(
  prisma: PrismaClient,
  bookId: string,
  locale: string,
  position: number,
  index: number,
): Promise<string> {
  const chapitre = await prisma.chapter.findUnique({
    where: { bookId_language_position: { bookId, language: locale, position } },
    select: { title: true },
  });
  return chapitre?.title ?? `Chapitre ${index}`;
}

/** Position du dernier chapitre — base de calcul de la conclusion et de l'essentiel. */
async function derniereePositionDeChapitre(
  prisma: PrismaClient,
  bookId: string,
  locale: string,
): Promise<number> {
  const dernier = await prisma.chapter.findFirst({
    where: { bookId, language: locale, kind: "chapitre" },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  if (dernier === null) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      "Aucun chapitre en base : la conclusion et l'essentiel n'ont pas de place où aller.",
      { bookId, locale },
    );
  }
  return dernier.position;
}

/* ======================================================================= l'API */

/**
 * Range la sortie d'une étape. Rend la référence d'artefact, ou une référence `none` quand
 * le gabarit n'a rien de rangeable — ce qui est le cas le plus fréquent et parfaitement
 * légitime : la sortie reste intégralement lisible dans `StepState.output`.
 */
export async function persistStepOutput(input: PersistInput): Promise<ArtifactRef> {
  const persister = PERSISTEURS[input.template.key];
  if (persister === undefined) return { type: "none" };
  return persister(input);
}

/** Les gabarits dont la sortie est rangée dans une table du domaine — lu par les tests. */
export function persistedPromptKeys(): string[] {
  return Object.keys(PERSISTEURS).sort();
}
