/**
 * `creerLivre` : la création d'un livre, commune au script `creer-livre.ts` et à la commande
 * `lancer` de la console (3.3-b b1, D-203 §3).
 *
 * Elle fait, dans la transaction que l'appelant lui donne : valider les options (`launchOptionsSchema`,
 * jamais une copie), lire le moule, REFUSER la promesse chiffrée non tenue, choisir le persona et le
 * profil de narration, puis écrire le livre. Aucune écriture hors de cette transaction : un refus la
 * fait échouer, il ne reste aucun livre à moitié créé.
 *
 * Le titre est celui de Will : jamais corrigé, jamais tronqué. Une promesse fausse est REFUSÉE.
 * La chaîne « clarte-1 » est posée ICI et nulle part ailleurs (D-203 §5) : ni la commande ni
 * `briefDepuisLancer` ne la portent.
 */
import {
  CHAINE_CLARTE_1,
  chapterCount,
  launchOptionsSchema,
  lirePromesseChiffree,
  longueurPourChapitres,
  moldConfigSchema,
  type LaunchBrief,
  type LaunchOptions,
  type LaunchOptionsInput,
} from "@bookforge/shared";
import type { PrismaClient } from "@bookforge/db";
import type { OptionsLancement } from "./lancer";

/** Le client d'une transaction interactive de Prisma. */
export type ClientTransaction = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

/** Un refus clair, en français : le message est sûr à montrer (il ne recopie jamais un texte libre). */
export class RefusCreation extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RefusCreation";
  }
}

export interface EntreeCreerLivre {
  /** Identifiant du livre. Absent : la base en génère un (script `creer-livre.ts`). */
  bookId?: string;
  /** Les options du livre : validées ici par `launchOptionsSchema`. */
  options: LaunchOptionsInput;
  /** Le bref enregistré (`Book.launchBrief`) ; la chaîne `clarte-1` y est ajoutée. */
  brief?: LaunchBrief;
  /** Nom de plume voulu. Sans correspondance : la première persona, sauf si `auteurStrict`. */
  auteur?: string;
  /** Vrai : un nom de plume inconnu est un refus (script en ligne de commande). */
  auteurStrict?: boolean;
  /** Nom du profil de narration (refus s'il est inconnu). */
  narration?: string;
  /** Format papier, type de livre, essai à blanc : posés tels quels. */
  trimFormat?: string;
  bookType?: string;
  checkpointTrial?: boolean;
}

export interface LivreCree {
  livre: string;
  options: LaunchOptions;
  persona: { id: string; penName: string };
  narration: { id: string; name: string } | null;
  /** Nombre de chapitres prévus, `undefined` si la config du moule est illisible. */
  chapitres: number | undefined;
}

/** Les options de la commande `lancer`, dans la forme que `launchOptionsSchema` attend. */
export function optionsDepuisLancement(o: OptionsLancement): LaunchOptionsInput {
  return {
    title: o.titre,
    ...(o.sousTitre === null ? {} : { subtitle: o.sousTitre }),
    mold: o.typeLivre,
    targetWords: o.longueurVisee,
    brand: o.brand,
    ...(o.brandMentions === undefined ? {} : { brandMentions: o.brandMentions }),
    checkpointToc: true,
  };
}

/** Options, format papier et type de livre de la commande `lancer`, prêts pour `creerLivre`. */
export function entreeDepuisLancement(
  o: OptionsLancement,
): Pick<EntreeCreerLivre, "options" | "trimFormat" | "bookType" | "checkpointTrial"> {
  return {
    options: optionsDepuisLancement(o),
    trimFormat: o.formatPapier,
    bookType: o.typeEcran,
    checkpointTrial: false,
  };
}

export async function creerLivre(
  tx: ClientTransaction,
  entree: EntreeCreerLivre,
): Promise<LivreCree> {
  const lue = launchOptionsSchema.safeParse(entree.options);
  if (!lue.success) {
    // Le chemin du champ suffit : le message de zod peut citer la valeur.
    const champs = [...new Set(lue.error.issues.map((i) => i.path.join(".") || "options"))];
    throw new RefusCreation(`Les options du livre sont invalides (champs : ${champs.join(", ")}).`);
  }
  const options = lue.data;

  const moule = await tx.mold.findUnique({
    where: { key: options.mold },
    select: { id: true, config: true },
  });
  if (moule === null) {
    throw new RefusCreation(`Le moule « ${options.mold} » n'existe pas dans le référentiel.`);
  }

  // LE REFUS DE LA PROMESSE NON TENUE : un titre qui annonce un nombre et une longueur qui en
  // produit un autre se retournent contre l'auteur sur la fiche Amazon. Le titre n'est jamais corrigé.
  const configMoule = moldConfigSchema.safeParse(moule.config);
  const promesse = lirePromesseChiffree(options.title, options.subtitle);
  if (promesse !== null && configMoule.success) {
    const prevus = chapterCount(configMoule.data, options.targetWords, options.forcedChapters);
    if (prevus !== promesse.nombre) {
      const requise = longueurPourChapitres(configMoule.data, promesse.nombre);
      throw new RefusCreation(
        `Votre titre promet « ${promesse.expression} », mais ${options.targetWords} mots ` +
          `produiront ${prevus} chapitre(s). Deux sorties : viser ${requise} mots, ou ` +
          `retirer le nombre du titre.`,
      );
    }
  }

  const voulu = entree.auteur?.trim();
  const persona =
    voulu === undefined || voulu === ""
      ? await tx.authorPersona.findFirst({
          where: { deletedAt: null },
          orderBy: { penName: "asc" },
          select: { id: true, penName: true },
        })
      : ((await tx.authorPersona.findFirst({
          where: { penName: voulu, deletedAt: null },
          select: { id: true, penName: true },
        })) ??
        (entree.auteurStrict === true
          ? null
          : await tx.authorPersona.findFirst({
              where: { deletedAt: null },
              orderBy: { penName: "asc" },
              select: { id: true, penName: true },
            })));
  if (persona === null) {
    throw new RefusCreation(`L'auteur « ${voulu ?? "(défaut)"} » n'existe pas au référentiel.`);
  }

  let narration: { id: string; name: string } | null = null;
  if (entree.narration !== undefined) {
    narration = await tx.narrationProfile.findFirst({
      where: { name: entree.narration },
      select: { id: true, name: true },
    });
    if (narration === null) {
      const connus = await tx.narrationProfile.findMany({ select: { name: true } });
      throw new RefusCreation(
        `Le profil de narration « ${entree.narration} » n'existe pas. ` +
          `Profils connus : ${connus.map((profil) => profil.name).join(", ")}.`,
      );
    }
  }

  const livre = await tx.book.create({
    data: {
      ...(entree.bookId === undefined ? {} : { id: entree.bookId }),
      title: options.title,
      subtitle: options.subtitle ?? null,
      moldId: moule.id,
      personaId: persona.id,
      narrationId: narration?.id ?? null,
      audience: options.audience,
      sliders: options.sliders,
      brand: options.brand,
      brandMentions: options.brandMentions ?? null,
      targetWords: options.targetWords,
      forcedChapters: options.forcedChapters ?? null,
      checkpointToc: options.checkpointToc,
      coverMode: options.cover ?? null,
      locales: options.locales,
      formats: options.formats,
      status: "draft",
      ...(entree.brief === undefined
        ? {}
        : { launchBrief: { ...entree.brief, chaine: CHAINE_CLARTE_1 } as never }),
      ...(entree.trimFormat === undefined ? {} : { trimFormat: entree.trimFormat }),
      ...(entree.bookType === undefined ? {} : { bookType: entree.bookType }),
      ...(entree.checkpointTrial === undefined ? {} : { checkpointTrial: entree.checkpointTrial }),
    },
    select: { id: true },
  });

  return {
    livre: livre.id,
    options,
    persona,
    narration,
    chapitres: configMoule.success
      ? chapterCount(configMoule.data, options.targetWords, options.forcedChapters)
      : undefined,
  };
}
