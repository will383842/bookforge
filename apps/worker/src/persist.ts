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

import { BookForgeError, chapterKindSchema, sourceRefSchema } from "@bookforge/shared";
import type { PromptTemplate } from "@bookforge/prompts";
import type { PrismaClient } from "@bookforge/db";
import type { RunPlanStep } from "@bookforge/shared";
import { upsertPiece } from "./execute";
import { appliquerEditions, exigerApplication, extraireEditions } from "./edits";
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

    const resultat = appliquerEditions(pieces, editions);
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
      const connus = new Map(existants.map((f) => [`${f.claim} ${f.sourceUrl}`, f.id]));

      const resultat: string[] = [];
      for (const ligne of lignes) {
        const cle = `${ligne.claim} ${ligne.sourceUrl}`;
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
        const ligne = await prisma.glossaryEntry.upsert({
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
});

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
