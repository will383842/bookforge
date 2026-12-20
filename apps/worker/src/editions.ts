/**
 * LA MÉCANIQUE D'ÉDITION (docs/15 §2) et le lancement d'un run de mise à jour (docs/15 §1).
 *
 * Le document tient en trois phrases, et chacune est une contrainte de code :
 *
 * - « Une mise à jour crée `Edition` v suivante (`1.0` → `1.1` ; majeure si contenu
 *   significatif) ; l'ancienne passe `superseded`, JAMAIS supprimée. » Rien ici n'efface
 *   quoi que ce soit : `superseded` est un statut, pas une corbeille. Des exemplaires
 *   papier de l'édition précédente circulent, et un livre dont on ne peut plus relire la
 *   version imprimée est un livre qu'on ne peut plus corriger. Le document ne dit pas
 *   QUAND l'ancienne bascule : ce fichier tranche pour la VALIDATION de la suivante, et
 *   non pour son lancement — voir `supersederLesPrecedentes`.
 * - docs/15 §2 bis : l'ASIN, l'URL Amazon et l'ISBN broché sont des identifiants du TITRE
 *   chez Amazon, pas de l'édition : une mise à jour remplace le fichier sous le même ASIN.
 *   Ils sont donc REPORTÉS sur l'édition suivante. Le `campaignCode`, lui, ne l'est jamais.
 * - « `changelog` généré (diff par chapitre) et ÉDITABLE. » Il est donc écrit deux fois :
 *   à la naissance de l'édition (ce qu'on a DEMANDÉ), puis à sa validation (ce qui a
 *   RÉELLEMENT changé). Et jamais par-dessus une main humaine — voir `rafraichirChangelog`.
 * - docs/15 §2 bis : « Les `campaignCode` ne sont jamais réutilisés ni retirés. Chaque
 *   `Edition` naît avec le sien. » Un QR imprimé est irrévocable : recycler un code ferait
 *   pointer un exemplaire papier vers le livre de quelqu'un d'autre.
 *
 * Le PLAN d'un run de mise à jour, lui, n'est pas construit ici : c'est
 * `buildUpdateRunPlan` (packages/shared) qui restreint le plan de production à ses
 * descendants. Ce fichier ne fait que l'ARCHIVER avec le run, exactement comme `launchRun`
 * le fait pour la génération initiale.
 */

import { randomInt } from "node:crypto";
import {
  BookForgeError,
  CAMPAIGN_CODE_ALPHABET,
  CAMPAIGN_CODE_LENGTH,
  buildUpdateRunPlan,
  campaignCodeSchema,
  moldConfigSchema,
  runScopeSchema,
  type RunKind,
  type RunPlan,
  type RunScope,
  type StepStatus,
} from "@bookforge/shared";
import { decimalVersNano } from "@bookforge/llm";
import type { Prisma, PrismaClient } from "@bookforge/db";
import { langueDeLEtape } from "./garde-depense";
import { costTokensAvecPlafondsLangues, plafondsLanguesDuRun } from "./plafond";
import { costTokensAvecModeles, generationDeModeles, optionsFromBook, plafondDuRun } from "./run";
import { POSITION_PREMIER_CHAPITRE } from "./persist";

/**
 * Client acceptant aussi bien `PrismaClient` qu'un client de transaction : la création
 * d'une édition et celle du run qui la porte doivent tenir dans UNE transaction — une
 * édition sans son run laisserait une version fantôme au catalogue, et un run sans son
 * édition n'aurait nulle part où archiver son rapport qualité (docs/08 §4).
 */
export type DbClient = Prisma.TransactionClient;

/* ============================================================ numéro de version */

/** `1.0`, `1.10`, `2.0` — deux entiers, rien d'autre. Un `v` ou un `1.0.0` est refusé. */
const VERSION_LABEL = /^(\d+)\.(\d+)$/;

export type PorteeMiseAJour = "mineure" | "majeure";

/**
 * Numéro de l'édition suivante (docs/15 §2 : « `1.0` → `1.1` ; majeure si contenu
 * significatif »).
 *
 * Le mineur n'est PAS un chiffre décimal : `1.9` donne `1.10`, pas `2.0`. Traiter le
 * couple comme un nombre à virgule ferait « déborder » un livre très corrigé en une
 * seconde édition majeure que personne n'a décidée — et la page copyright, qui affiche ce
 * numéro (docs/15 §2), mentirait au lecteur sur ce qu'il tient.
 */
export function prochaineVersion(courante: string, portee: PorteeMiseAJour): string {
  const trouve = VERSION_LABEL.exec(courante.trim());
  if (trouve === null) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Numéro d'édition illisible : « ${courante} ». Attendu « majeur.mineur » (ex. 1.0).`,
      { courante },
    );
  }
  const majeur = Number(trouve[1]);
  const mineur = Number(trouve[2]);
  return portee === "majeure" ? `${majeur + 1}.0` : `${majeur}.${mineur + 1}`;
}

/**
 * « Majeure si contenu significatif » (docs/15 §2).
 *
 * Un seul `kind` refait le livre entier avec les gabarits actuels — `new-edition-full`, que
 * docs/15 §1 nomme littéralement « seconde édition majeure ». Tous les autres sont des runs
 * PARTIELS : par construction, ils ne touchent qu'une fraction du livre. Décider de la
 * portée d'après le type de run plutôt que d'après un jugement sur le texte est le seul
 * critère mécanique disponible — et c'est celui que le document donne.
 */
export function porteeDeLaMiseAJour(kind: RunKind): PorteeMiseAJour {
  return kind === "new-edition-full" || kind === "full" ? "majeure" : "mineure";
}

/* =========================================================== code de campagne */

/**
 * Un `campaignCode` neuf (docs/09 §6, docs/15 §2 bis).
 *
 * `randomInt` de `node:crypto` et non `Math.random` : le code est l'identifiant public
 * imprimé au dos d'un livre, et un générateur prévisible laisserait deviner les codes des
 * éditions voisines. Le tirage est UNIFORME sur l'alphabet (pas de modulo sur un octet),
 * sinon les premières lettres sortiraient plus souvent que les dernières.
 */
export function genererCodeCampagne(
  tirage: (max: number) => number = (max) => randomInt(max),
): string {
  let code = "";
  for (let i = 0; i < CAMPAIGN_CODE_LENGTH; i += 1) {
    code += CAMPAIGN_CODE_ALPHABET[tirage(CAMPAIGN_CODE_ALPHABET.length)] ?? "";
  }
  // Le schéma partagé est la seule autorité sur le format : un générateur qui produirait un
  // code refusé par lui poserait une colonne `@unique` que rien ne saurait relire.
  return campaignCodeSchema.parse(code);
}

/** Nombre de tirages avant d'abandonner. Une collision sur 30^10 tient de l'impossible. */
const TIRAGES_MAX = 8;

/**
 * Un code de campagne LIBRE, vérifié contre la base.
 *
 * La colonne est `@unique` : une collision ferait échouer la transaction entière — donc le
 * lancement du run — pour une raison qu'aucun message n'expliquerait. On la prévient plutôt
 * que de la subir.
 */
export async function reserverCodeCampagne(db: DbClient): Promise<string> {
  for (let essai = 0; essai < TIRAGES_MAX; essai += 1) {
    const code = genererCodeCampagne();
    const pris = await db.edition.findUnique({
      where: { campaignCode: code },
      select: { id: true },
    });
    if (pris === null) return code;
  }
  throw new BookForgeError(
    "CONFIG_INVALID",
    `Aucun code de campagne libre après ${TIRAGES_MAX} tirages : l'alphabet ou la longueur sont à revoir (docs/09 §6).`,
    { tirages: TIRAGES_MAX },
  );
}

/**
 * Pose un code sur une édition qui n'en a pas.
 *
 * Les éditions nées avant docs/15 §2 bis — dont la `1.0` créée par `launchRun` — n'en
 * portent pas. Sans code, la page 5 imprime un QR vers nulle part et le paquet web sort
 * avec un `campaignCode: null` (docs/13 §3 bis). On ne RÉÉCRIT jamais un code existant :
 * des exemplaires papier circulent avec lui.
 */
export async function assignerCodeCampagne(
  prisma: PrismaClient,
  editionId: string,
): Promise<string> {
  const edition = await prisma.edition.findUniqueOrThrow({
    where: { id: editionId },
    select: { campaignCode: true },
  });
  if (edition.campaignCode !== null) return edition.campaignCode;
  const code = await reserverCodeCampagne(prisma);
  await prisma.edition.update({ where: { id: editionId }, data: { campaignCode: code } });
  return code;
}

/**
 * Plafond d'un passage de rattrapage. Le battement repasse toutes les deux secondes : un
 * retard, même de plusieurs centaines d'éditions, se résorbe en quelques tours sans jamais
 * tenir la base occupée le temps d'un long balayage.
 */
const RATTRAPAGE_MAX = 50;

/**
 * RATTRAPE les éditions déjà en base qui n'ont pas de code de campagne (docs/15 §2 bis).
 *
 * **Ce que la correction précédente ne couvrait pas.** Le code n'était posé qu'à la NAISSANCE
 * de l'édition — ce que dit le document, et c'est la bonne règle pour l'avenir. Mais elle ne
 * dit rien des éditions DÉJÀ créées : les éditions sœurs des langues traduites, nées dans la
 * fabrication, n'en portent pas. Leur kit imprime « aucun code posé », leur paquet web sort
 * avec `campaignCode: null` (docs/13 §3 bis), et le QR d'un exemplaire imprimé ne se résout
 * nulle part. Un QR mort sur un livre papier ne se corrige pas après coup : le livre est
 * imprimé.
 *
 * **Pourquoi un balayage PÉRIODIQUE plutôt qu'un script de migration.** Une migration SQL ne
 * saurait pas tirer les codes — ils viennent de `randomInt` et doivent franchir
 * `campaignCodeSchema`. Et surtout, elle ne couvrirait que le passé : tant qu'une édition
 * peut naître ailleurs que dans `creerEditionSuivante`, le manque revient. Le battement,
 * lui, referme le trou quel que soit l'endroit d'où l'édition sort. C'est le même argument
 * que pour le `superseded` posé à la validation (D-034 §1) : ce qui n'a rien à reconstituer
 * et couvre les chemins qu'on ne voit pas vaut mieux qu'un correctif ponctuel.
 *
 * `assignerCodeCampagne` ne réécrit JAMAIS un code existant : repasser sur la même édition
 * est sans effet, et un code déjà imprimé ne peut pas être changé par ce chemin.
 */
export async function rattraperLesCodesDeCampagne(
  prisma: PrismaClient,
  options: { max?: number } = {},
): Promise<string[]> {
  const sansCode = await prisma.edition.findMany({
    // `deletedAt: null` : une édition supprimée n'imprime plus rien, lui poser un code
    // consommerait un identifiant public pour personne.
    where: { campaignCode: null, deletedAt: null },
    orderBy: { createdAt: "asc" },
    take: options.max ?? RATTRAPAGE_MAX,
    select: { id: true },
  });

  const posees: string[] = [];
  for (const edition of sansCode) {
    await assignerCodeCampagne(prisma, edition.id);
    posees.push(edition.id);
  }
  return posees;
}

/* =============================================================== le changelog */

/** Ce qu'un chapitre est devenu entre l'édition précédente et celle-ci. */
export interface DiffPiece {
  position: number;
  title: string;
  etat: "nouveau" | "reecrit" | "inchange" | "retire";
  motsAvant?: number;
  motsApres?: number;
}

/**
 * Rend un entier lisible à l'œil : `1 310` plutôt que `1310`.
 *
 * Le séparateur est posé à la main plutôt que par la localisation : selon la version d'ICU,
 * le français utilise l'espace insécable ou l'espace fine insécable, et le changelog est
 * comparé caractère à caractère par `rafraichirChangelog` — un séparateur qui change avec
 * la plateforme ferait croire à une édition humaine du texte.
 */
function mots(valeur: number | undefined): string {
  return valeur === undefined ? "—" : String(valeur).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

/**
 * Le changelog D'INTENTION, écrit à la naissance de l'édition.
 *
 * À cet instant, RIEN n'a encore changé : le diff par chapitre est vide et le rester
 * afficherait « aucun changement » sur la page produit d'une édition en cours de
 * fabrication. Ce que l'on sait, en revanche, c'est ce qui a été DEMANDÉ — le type de run
 * et son périmètre — et c'est déjà le texte utile pour le lecteur (docs/15 §2 : le
 * changelog « sert aussi de texte "ce qui change" pour la page produit »).
 */
export function changelogDIntention(input: {
  versionLabel: string;
  kind: RunKind;
  motif?: string;
  chapitres?: readonly number[];
}): string {
  const lignes = [`# Édition ${input.versionLabel} — ce qui change`, ""];
  lignes.push(`Mise à jour demandée : **${input.kind}** (docs/15 §1).`);
  if (input.chapitres !== undefined && input.chapitres.length > 0) {
    lignes.push("", `Chapitres visés : ${[...input.chapitres].sort((a, b) => a - b).join(", ")}.`);
  }
  if (input.motif !== undefined && input.motif.trim().length > 0) {
    lignes.push("", `Motif : ${input.motif.trim()}`);
  }
  lignes.push("", "_Le détail par chapitre sera mesuré à la validation de l'édition._");
  return `${lignes.join("\n")}\n`;
}

/**
 * Le changelog MESURÉ — « généré (diff par chapitre) » (docs/15 §2).
 *
 * Les chapitres INCHANGÉS sont comptés, pas listés : les nommer un à un noierait les deux
 * lignes qui intéressent le lecteur. Un chapitre réécrit affiche son écart de mots, qui est
 * l'information la plus honnête disponible sans faire relire le texte à quiconque.
 */
export function changelogMesure(input: {
  versionLabel: string;
  kind: RunKind;
  motif?: string;
  pieces: readonly DiffPiece[];
}): string {
  const lignes = [`# Édition ${input.versionLabel} — ce qui change`, ""];
  if (input.motif !== undefined && input.motif.trim().length > 0) {
    lignes.push(`Motif : ${input.motif.trim()}`, "");
  }

  const modifiees = input.pieces.filter((piece) => piece.etat !== "inchange");
  if (modifiees.length === 0) {
    // Une mise à jour qui n'a rien changé DOIT le dire. Un changelog vide serait lu comme
    // « pas encore écrit » ; « aucun chapitre modifié » est une information.
    lignes.push("Aucun chapitre modifié : le contenu de cette édition est celui de la précédente.");
  }
  for (const piece of modifiees) {
    if (piece.etat === "nouveau") {
      lignes.push(`- **${piece.title}** — nouvelle pièce (${mots(piece.motsApres)} mots).`);
    } else if (piece.etat === "retire") {
      lignes.push(`- **${piece.title}** — retirée de cette édition.`);
    } else {
      lignes.push(
        `- **${piece.title}** — réécrit (${mots(piece.motsAvant)} → ${mots(piece.motsApres)} mots).`,
      );
    }
  }

  const inchangees = input.pieces.length - modifiees.length;
  if (inchangees > 0) {
    lignes.push("", `${inchangees} pièce(s) inchangée(s), reprises telles quelles.`);
  }
  lignes.push("", `_Type de mise à jour : ${input.kind} (docs/15 §1)._`);
  return `${lignes.join("\n")}\n`;
}

/**
 * Le diff par chapitre d'une édition, mesuré EN BASE.
 *
 * La frontière entre « avant » et « après » est la date de création de l'édition : tout ce
 * qui a été écrit après elle appartient à cette édition. C'est la seule borne disponible —
 * `ChapterVersion` n'est rattachée à aucune édition (docs/04) — et c'est une borne exacte,
 * puisqu'une édition naît AVEC le run qui la remplit.
 */
export async function diffParChapitre(
  prisma: PrismaClient,
  editionId: string,
): Promise<DiffPiece[]> {
  const edition = await prisma.edition.findUniqueOrThrow({
    where: { id: editionId },
    select: { bookId: true, language: true, createdAt: true },
  });
  const chapitres = await prisma.chapter.findMany({
    where: { bookId: edition.bookId, language: edition.language },
    orderBy: { position: "asc" },
    select: {
      position: true,
      title: true,
      currentVersionId: true,
      versions: {
        select: { id: true, wordCount: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  return chapitres.map((chapitre) => {
    const courante = chapitre.versions.find((version) => version.id === chapitre.currentVersionId);
    const anterieure = chapitre.versions.find((version) => version.createdAt < edition.createdAt);
    const etat: DiffPiece["etat"] =
      courante === undefined
        ? "retire"
        : anterieure === undefined
          ? "nouveau"
          : anterieure.id === courante.id
            ? "inchange"
            : "reecrit";
    return {
      position: chapitre.position,
      title: chapitre.title,
      etat,
      ...(anterieure === undefined ? {} : { motsAvant: anterieure.wordCount }),
      ...(courante === undefined ? {} : { motsApres: courante.wordCount }),
    };
  });
}

/**
 * Remplace le changelog d'intention par le changelog mesuré — SAUF si un humain y a touché.
 *
 * docs/15 §2 dit deux choses à la fois : le changelog est « généré » ET « éditable ». Les
 * concilier demande de savoir si le texte en base est encore celui de la machine. Aucune
 * colonne ne le dit ; on le DÉDUIT en recalculant le texte d'intention et en le comparant à
 * ce qui est stocké. Identique ⇒ personne ne l'a repris ⇒ on peut l'enrichir. Différent ⇒
 * c'est une main humaine, et une main humaine ne s'écrase pas.
 */
export async function rafraichirChangelog(
  prisma: PrismaClient,
  editionId: string,
): Promise<{ ecrit: boolean; raison?: string }> {
  const edition = await prisma.edition.findUniqueOrThrow({
    where: { id: editionId },
    select: { changelog: true, versionLabel: true },
  });
  const run = await prisma.pipelineRun.findFirst({
    where: { editionId },
    orderBy: { createdAt: "desc" },
    select: { kind: true, scope: true },
  });
  const kind = (run?.kind ?? "full") as RunKind;
  const scope = runScopeSchema.partial().safeParse(run?.scope ?? {});
  const motif = scope.success ? scope.data.reason : undefined;
  const chapitres = scope.success ? (scope.data.chapterPositions ?? []) : [];

  const intention = changelogDIntention({
    versionLabel: edition.versionLabel,
    kind,
    ...(motif === undefined ? {} : { motif }),
    chapitres,
  });
  if (edition.changelog !== null && edition.changelog !== intention) {
    return { ecrit: false, raison: "le changelog a été modifié à la main : il n'est pas écrasé" };
  }

  const changelog = changelogMesure({
    versionLabel: edition.versionLabel,
    kind,
    ...(motif === undefined ? {} : { motif }),
    pieces: await diffParChapitre(prisma, editionId),
  });
  await prisma.edition.update({ where: { id: editionId }, data: { changelog } });
  return { ecrit: true };
}

/* ====================================================== création de l'édition */

export interface EditionSuivante {
  id: string;
  versionLabel: string;
  campaignCode: string;
  /**
   * L'édition dont celle-ci prend la suite. Elle reste l'édition COURANTE du catalogue tant
   * que la nouvelle n'a pas été validée, et n'est jamais supprimée.
   */
  precedenteId: string;
  precedenteVersionLabel: string;
}

/**
 * Les statuts d'une édition qui compte encore pour un lecteur — celle dont une mise à jour
 * doit partir.
 *
 * `building` en est volontairement absent : une édition `building` est soit en cours de
 * fabrication (et le verrou « un seul run actif » interdit d'en lancer une autre), soit le
 * cadavre d'un run échoué. Partir d'un cadavre reprendrait son numéro et son ASIN comme si
 * le run avait abouti.
 */
const STATUTS_VIVANTS = ["published", "ready", "awaiting_review"] as const;

/** Les champs REPORTÉS d'une édition à la suivante — plus l'identité de la précédente. */
const CHAMPS_PRECEDENTE = {
  id: true,
  versionLabel: true,
  asin: true,
  amazonUrl: true,
  printIsbn: true,
} as const;

/**
 * Crée l'édition suivante (docs/15 §2). Elle NE fait PAS passer l'ancienne en `superseded`.
 *
 * **C'est une correction de fond, et elle mérite son argumentaire.** Le statut était posé au
 * LANCEMENT, dans la même transaction que la création du run. Un run de mise à jour qui
 * échouait, ou qu'on annulait, laissait donc l'édition 1.0 publiée — celle qui porte l'ASIN,
 * les exports, la couverture et les exemplaires papier — définitivement `superseded` au
 * profit d'une 1.1 `building` et morte, qui devenait l'édition courante du catalogue. Rien
 * ne revenait en arrière, et rien ne le pouvait : le statut d'avant n'était noté nulle part.
 *
 * Des deux corrections possibles — restaurer sur échec, ou basculer à la validation — la
 * seconde est retenue, pour trois raisons :
 *
 * 1. **Elle n'a rien à reconstituer.** Restaurer suppose de se souvenir du statut d'avant
 *    (`published` ? `ready` ?), et aucune colonne ne le porte : il faudrait le DEVINER, donc
 *    se tromper un jour sur le statut d'une édition publiée.
 * 2. **Elle couvre tous les échecs, y compris ceux qu'on ne voit pas.** Un `SIGKILL` du
 *    worker ne déclenche aucun code de restauration ; « n'avoir rien cassé » tient sans code.
 * 3. **Elle dit la vérité au catalogue.** Tant que la 1.1 n'est pas validée, l'édition à
 *    montrer, à vendre et à résoudre par QR est la 1.0. `superseded` veut dire « il en
 *    existe une plus récente », et une édition en fabrication n'existe pas encore.
 *
 * Le passage effectif a lieu dans `supersederLesPrecedentes`, appelé à la validation du
 * point de contrôle final (commands.ts) — et sur refus explicite d'un humain, qui est la
 * seule autre décision irréversible sur une édition.
 */
export async function creerEditionSuivante(
  db: DbClient,
  input: {
    bookId: string;
    language?: string;
    kind: RunKind;
    motif?: string;
    chapitres?: readonly number[];
  },
): Promise<EditionSuivante> {
  const language = input.language ?? "fr";

  // L'édition COURANTE est la plus récente qui compte encore pour un lecteur. Depuis que le
  // `superseded` n'est plus posé au lancement, deux éditions peuvent coexister hors
  // `superseded` : la vivante et le cadavre d'un run échoué. « La plus récente non
  // superseded » choisirait le cadavre, reprendrait son numéro et son ASIN, et enchaînerait
  // les mises à jour sur une édition qui n'a jamais existé.
  //
  // Le repli sur « la plus récente non superseded » reste nécessaire : la toute première
  // édition, créée par `launchRun`, est `building` jusqu'à sa validation, et une mise à jour
  // lancée avant elle (une `refabricate`, par exemple) doit bien partir de quelque part.
  const courante =
    (await db.edition.findFirst({
      where: {
        bookId: input.bookId,
        language,
        status: { in: [...STATUTS_VIVANTS] },
        deletedAt: null,
      },
      orderBy: { createdAt: "desc" },
      select: CHAMPS_PRECEDENTE,
    })) ??
    (await db.edition.findFirst({
      where: { bookId: input.bookId, language, status: { not: "superseded" }, deletedAt: null },
      orderBy: { createdAt: "desc" },
      select: CHAMPS_PRECEDENTE,
    }));
  if (courante === null) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Ce livre n'a aucune édition en ${language} : il n'y a rien à mettre à jour (docs/15 §2). Lancez d'abord une génération complète.`,
      { bookId: input.bookId, language },
    );
  }

  // Le numéro doit être LIBRE. Une édition 1.1 abandonnée puis rejouée donnerait sinon un
  // conflit sur `@@unique([bookId, language, versionLabel])` au milieu de la transaction.
  let versionLabel = prochaineVersion(courante.versionLabel, porteeDeLaMiseAJour(input.kind));
  for (let garde = 0; garde < 100; garde += 1) {
    const occupe = await db.edition.findUnique({
      where: { bookId_language_versionLabel: { bookId: input.bookId, language, versionLabel } },
      select: { id: true },
    });
    if (occupe === null) break;
    versionLabel = prochaineVersion(versionLabel, "mineure");
  }

  const campaignCode = await reserverCodeCampagne(db);
  const edition = await db.edition.create({
    data: {
      bookId: input.bookId,
      language,
      versionLabel,
      status: "building",
      campaignCode,
      /**
       * LE RETOUR DE PUBLICATION SE REPORTE, LE CODE DE CAMPAGNE JAMAIS (docs/15 §2 bis).
       *
       * « L'ASIN ne change pas lors d'une mise à jour » : chez KDP, une mise à jour REMPLACE
       * le fichier d'un titre déjà en ligne — même fiche, même ASIN, même ISBN broché, même
       * URL. Les recréer vides faisait retomber chaque édition sur « paquet web incomplet »
       * (docs/13 §3 bis) : le bouton d'achat de la page produit perdait sa destination, et
       * l'écran redemandait une donnée déjà saisie. C'est la « vente perdue » que docs/15
       * §2 bis nomme, réintroduite à chaque mise à jour.
       *
       * Le `campaignCode`, lui, est l'identifiant de CETTE édition et de nulle autre : le
       * reporter ferait pointer le QR d'un exemplaire papier vers une édition qu'il ne
       * contient pas, et la colonne `@unique` refuserait de toute façon le doublon.
       * `publishedAt` et `webPublishedAt` ne se reportent pas non plus : cette édition-ci
       * n'est ni publiée ni en ligne, et prétendre le contraire ferait disparaître le rappel
       * de mise à jour KDP.
       */
      asin: courante.asin,
      amazonUrl: courante.amazonUrl,
      printIsbn: courante.printIsbn,
      // Le changelog naît avec l'édition : la fabrication peut passer AVANT le checkpoint
      // (le paquet web le lit, docs/13 §3 bis), et un champ nul y imprimerait
      // « Première édition. » sur une 1.1 — un contresens sur la page produit.
      changelog: changelogDIntention({
        versionLabel,
        kind: input.kind,
        ...(input.motif === undefined ? {} : { motif: input.motif }),
        ...(input.chapitres === undefined ? {} : { chapitres: input.chapitres }),
      }),
    },
    select: { id: true, versionLabel: true, campaignCode: true },
  });

  return {
    id: edition.id,
    versionLabel: edition.versionLabel,
    campaignCode: edition.campaignCode ?? campaignCode,
    precedenteId: courante.id,
    precedenteVersionLabel: courante.versionLabel,
  };
}

/**
 * Fait passer `superseded` tout ce que cette édition remplace — À SA VALIDATION (docs/15 §2).
 *
 * C'est le pendant de `creerEditionSuivante`, et le moment est le seul qui soit sûr : une
 * édition qui vient d'être validée EXISTE, elle a ses fichiers et son rapport qualité. Tant
 * que ce moment n'est pas venu, l'édition d'avant reste la courante — un run qui échoue,
 * qu'on annule, ou que le worker emporte avec lui dans un `SIGKILL` ne laisse alors aucune
 * trace au catalogue.
 *
 * Toutes les éditions ANTÉRIEURES de la même langue basculent, pas seulement la précédente
 * immédiate : les cadavres des runs échoués entre-temps sont ainsi ramassés au passage, au
 * lieu de traîner en `building` pour toujours. Rien n'est supprimé, jamais — « l'ancienne
 * passe `superseded`, JAMAIS supprimée ».
 */
export async function supersederLesPrecedentes(db: DbClient, editionId: string): Promise<string[]> {
  const edition = await db.edition.findUniqueOrThrow({
    where: { id: editionId },
    select: { bookId: true, language: true, createdAt: true },
  });
  const precedentes = await db.edition.findMany({
    where: {
      bookId: edition.bookId,
      language: edition.language,
      id: { not: editionId },
      // Strictement ANTÉRIEURES : une édition créée après celle-ci (une traduction sœur en
      // cours, une reprise déjà lancée) n'est pas remplacée par elle.
      createdAt: { lt: edition.createdAt },
      status: { not: "superseded" },
      deletedAt: null,
    },
    select: { id: true },
  });
  if (precedentes.length === 0) return [];
  await db.edition.updateMany({
    where: { id: { in: precedentes.map((precedente) => precedente.id) } },
    data: { status: "superseded" },
  });
  return precedentes.map((precedente) => precedente.id);
}

/* ================================================== lancement d'un run partiel */

/** L'index de chapitre (1..n) correspondant à une `Chapter.position` (docs/04). */
export function indexDuChapitre(position: number): number {
  return position - POSITION_PREMIER_CHAPITRE + 1;
}

export interface LaunchUpdateRunInput {
  bookId: string;
  /** Jamais `full` : la génération initiale passe par `launchRun` (docs/06 §2). */
  kind: Exclude<RunKind, "full">;
  scope?: Partial<RunScope>;
  language?: string;
  /** Plafond choisi (dollars). Absent : celui du dernier run du livre, sinon 60,00 $ (2.4-b). */
  maxCostUsd?: string | number;
}

export interface LaunchedUpdateRun {
  runId: string;
  plan: RunPlan;
  editionId: string;
  versionLabel: string;
  campaignCode: string;
  /**
   * L'édition dont la nouvelle prend la suite. Elle n'est PAS `superseded` à ce stade : elle
   * reste l'édition courante du livre jusqu'à la validation de celle-ci (docs/15 §2).
   */
  precedenteId: string;
}

/**
 * Lance un run de mise à jour : édition suivante + plan partiel + `StepState` (docs/15 §1).
 *
 * Tout tient dans UNE transaction, pour la même raison que `launchRun` : une édition sans
 * run resterait au catalogue sans jamais se remplir, et un run sans ses `StepState`
 * n'avancerait jamais tout en occupant le verrou « un seul run actif par livre » — le livre
 * deviendrait impossible à relancer (docs/04 §3).
 *
 * Le plan est construit AVANT d'ouvrir la transaction : `buildUpdateRunPlan` lève sur un
 * périmètre vide ou impossible (« une mise à jour de chapitre doit nommer au moins un
 * chapitre »), et il vaut mieux échouer sans avoir rien écrit que de dérouler une
 * transaction pour l'annuler.
 */
/**
 * La langue TRADUITE que ce plan produit, s'il n'en produit qu'une.
 *
 * Lue dans les clés du plan (`T1:<locale>`) : c'est la seule source qui dise ce que le run
 * va réellement écrire. Rendre `undefined` quand il y en a zéro ou plusieurs est
 * volontaire — choisir au hasard rattacherait les fichiers d'une langue à l'édition d'une
 * autre, ce qui est pire que de retomber sur le défaut.
 */
function langueTraduiteDuPlan(plan: {
  steps: readonly { key: string; locale?: string | undefined }[];
}): string | undefined {
  const locales = new Set<string>();
  for (const etape of plan.steps) {
    // `locale` D'ABORD, la clé ensuite. Un `translate-sync` CIBLÉ (docs/12 §2 : « ne
    // retraduit QUE les chapitres modifiés ») n'a plus d'étape `T1` — sa racine est un
    // `T2:<locale>:chapitre:N`. Ne lire que la clé rendait alors `undefined`, et
    // l'édition retombait en français : c'est le défaut qui détruisait l'édition
    // française publiée, réarmé sur le chemin ciblé. Toutes les étapes traduites portent
    // `locale` depuis la construction du plan ; c'est la source la plus sûre.
    if (etape.locale !== undefined && etape.locale !== "fr") locales.add(etape.locale);
    const trouve = /^T[1-4]:([a-z]{2})/.exec(etape.key);
    if (trouve?.[1] !== undefined) locales.add(trouve[1]);
  }
  return locales.size === 1 ? [...locales][0] : undefined;
}

export async function launchUpdateRun(
  prisma: PrismaClient,
  input: LaunchUpdateRunInput,
): Promise<LaunchedUpdateRun> {
  const book = await prisma.book.findUnique({
    where: { id: input.bookId },
    include: { mold: true },
  });
  if (book === null) {
    throw new BookForgeError("CONFIG_INVALID", `Livre introuvable : ${input.bookId}.`, {
      bookId: input.bookId,
    });
  }

  const options = optionsFromBook(book);
  const mold = moldConfigSchema.parse(book.mold.config);
  const scope = runScopeSchema.partial().parse(input.scope ?? {});
  const plan = buildUpdateRunPlan({ options, mold, kind: input.kind, scope });

  /**
   * LA LANGUE DE L'ÉDITION SUIVANTE, et c'est une correction de fond.
   *
   * `translate-sync` ne produit QUE des étapes anglaises — aucune `FABRICATION:fr`, aucun
   * `KIT-KDP:fr`. L'édition créée était pourtant française, faute de langue transmise : la
   * FR 1.0 — celle qui porte l'ASIN, les exports, la couverture et le kit — passait
   * `superseded` au profit d'une FR 1.1 qui ne contenait pas un seul fichier, et devenait
   * l'édition courante du catalogue. Une resynchronisation de la traduction faisait donc
   * disparaître l'édition française publiée.
   *
   * La langue est déduite du PLAN plutôt que devinée : c'est lui qui dit ce que le run va
   * réellement produire.
   */
  const langueDuPlan = langueTraduiteDuPlan(plan);
  const language = input.language ?? (input.kind === "translate-sync" ? langueDuPlan : undefined);

  // Le plafond de dépense suit le livre : une mise à jour reprend celui du dernier run, sinon
  // la garde d'argent la refuserait (`plafond_absent`).
  const dernierRun = await prisma.pipelineRun.findFirst({
    where: { bookId: book.id },
    orderBy: { createdAt: "desc" },
    select: { maxCostUsd: true, costTokens: true },
  });
  const plafondsLangues = plafondsLanguesDuRun(dernierRun?.costTokens);

  // 2.4-b : une mise à jour garde les modèles du DÉBUT de son livre, et pose toujours un plafond.
  const premierRun = await prisma.pipelineRun.findFirst({
    where: { bookId: book.id },
    orderBy: { createdAt: "asc" },
    select: { costTokens: true },
  });
  const generation = generationDeModeles(premierRun);
  const maxCostUsd = plafondDuRun(input.maxCostUsd, dernierRun?.maxCostUsd);

  return prisma.$transaction(async (tx) => {
    const edition = await creerEditionSuivante(tx, {
      bookId: book.id,
      ...(language === undefined ? {} : { language }),
      kind: input.kind,
      ...(scope.reason === undefined ? {} : { motif: scope.reason }),
      ...(scope.chapterPositions === undefined ? {} : { chapitres: scope.chapterPositions }),
    });

    const run = await tx.pipelineRun.create({
      data: {
        bookId: book.id,
        editionId: edition.id,
        kind: input.kind,
        // Le périmètre est ARCHIVÉ avec le run : c'est lui qui explique, six mois plus tard,
        // pourquoi ce run n'a touché qu'un chapitre sur douze (docs/04 `PipelineRun.scope`).
        scope: scope as never,
        plan: plan as never,
        status: "running",
        maxCostUsd,
        costTokens: costTokensAvecPlafondsLangues(
          costTokensAvecModeles(null, generation),
          plafondsLangues,
        ) as never,
      },
      select: { id: true },
    });
    await tx.stepState.createMany({
      data: plan.steps.map((step) => ({
        runId: run.id,
        stepKey: step.key,
        status: "pending" satisfies StepStatus,
      })),
    });

    return {
      runId: run.id,
      plan,
      editionId: edition.id,
      versionLabel: edition.versionLabel,
      campaignCode: edition.campaignCode,
      precedenteId: edition.precedenteId,
    };
  });
}

/* ================================================== dépense d'un livre */

export interface DepenseDuLivre {
  /** Nano-dollars : dépensé (soldé) ou réservé (appel en cours ou jamais soldé). */
  total: bigint;
  parEtape: Record<string, bigint>;
  parLangue: Record<string, bigint>;
  parCompte: Record<string, bigint>;
}

/**
 * Ce qu'un livre a coûté, en nano-dollars entiers : total, par étape, par langue et par compte.
 * Compte les lignes chiffrées de TOUS ses runs (`reservedUsd` non nul) : coût mesuré si l'appel
 * est soldé, réserve sinon. Les lignes de journal de fin d'appel n'y entrent jamais.
 */
export async function depenseDuLivre(
  prisma: PrismaClient,
  bookId: string,
): Promise<DepenseDuLivre> {
  const runs = await prisma.pipelineRun.findMany({ where: { bookId }, select: { id: true } });
  const lignes = await prisma.llmCall.findMany({
    where: { runId: { in: runs.map((r) => r.id) }, reservedUsd: { not: null } },
    select: { stepKey: true, language: true, compte: true, costUsd: true, reservedUsd: true },
  });
  const resultat: DepenseDuLivre = { total: 0n, parEtape: {}, parLangue: {}, parCompte: {} };
  const ajouter = (table: Record<string, bigint>, cle: string, nano: bigint): void => {
    table[cle] = (table[cle] ?? 0n) + nano;
  };
  for (const ligne of lignes) {
    const brut = (ligne.costUsd ?? ligne.reservedUsd)?.toString() ?? "0";
    const nano = decimalVersNano(brut);
    if (nano === null) {
      // Jamais ignoré : un montant perdu fausserait le total, donc le plafond.
      throw new BookForgeError(
        "CONFIG_INVALID",
        "Un montant du relevé de dépense est illisible : le relevé s'arrête.",
        { bookId },
      );
    }
    resultat.total += nano;
    ajouter(resultat.parEtape, ligne.stepKey ?? "(sans étape)", nano);
    ajouter(resultat.parLangue, langueDeLEtape(ligne.language, ligne.stepKey), nano);
    ajouter(resultat.parCompte, ligne.compte ?? "(inconnu)", nano);
  }
  return resultat;
}
