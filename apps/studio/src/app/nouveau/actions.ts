"use server";

/**
 * Les ACTIONS du wizard (docs/14 §2). Elles vivent côté serveur et ne font que deux
 * choses : écrire le livre en base, et poser une commande `start-run`.
 *
 * Le Studio ne lance RIEN lui-même (docs/02 §2) : c'est le worker qui prendra la
 * commande. C'est ce qui rend l'exigence UX 3 vraie — fermer l'app pendant une
 * génération est sans conséquence, parce que l'app n'exécute rien.
 *
 * La validation passe par `launchOptionsSchema` de `@bookforge/shared`, jamais par un
 * schéma maison. Ce fichier en portait un, recopié à la main : `audience` y était un
 * `z.string()`, et le wizard proposait des publics (« initié », « professionnel ») qui
 * n'existent dans aucun référentiel. Le livre entrait en base, puis le pipeline cassait à
 * sa PREMIÈRE étape, parce que S1 doit « reprendre exactement la valeur reçue » et que
 * `audienceValueSchema` la refusait. Une frontière zod dupliquée est une frontière qui
 * diverge ; celle-ci avait déjà divergé.
 */

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  chapterCount,
  launchOptionsSchema,
  lirePromesseChiffree,
  longueurPourChapitres,
  moldConfigSchema,
  visualCount,
  wordsPerChapter,
} from "@bookforge/shared";
import { poserCommande, prisma } from "@/lib/donnees";

/**
 * Le nombre de mots qu'une fenêtre de quota Claude Max permet d'écrire, tout compris
 * (recherche, écriture, jugements, réécritures). Ordre de grandeur assumé et DIT comme tel
 * à l'écran : annoncer une durée précise serait mentir sur une variable que l'application
 * ne contrôle pas.
 */
const MOTS_PAR_FENETRE_QUOTA = 15_000;

export interface StructurePrevue {
  chapitres: number;
  motsParChapitre: number;
  visuels: number;
  fenetresQuota: number;
  erreur: string | null;
  /**
   * L'ÉCART ENTRE CE QUE LE TITRE PROMET ET CE QUE LE PLAN PRODUIRA.
   *
   * `null` quand le titre n'annonce aucun nombre — le cas normal — ou quand la promesse est
   * tenue. Sinon, de quoi écrire la phrase entière : ce qui est promis, ce qui sortira, et
   * la longueur qui réconcilierait les deux.
   */
  promesse: {
    /** L'expression repérée, telle qu'elle est écrite (« 12 méthodes »). */
    expression: string;
    annonce: number;
    obtenu: number;
    /** Longueur à viser pour tenir la promesse. */
    longueurRequise: number;
  } | null;
}

/**
 * La STRUCTURE PRÉVUE du récapitulatif (docs/14 §2 : « Récapitulatif honnête : structure
 * prévue, estimation temps/fenêtres de quota »).
 *
 * Le calcul vit CÔTÉ SERVEUR et passe par les fonctions du pipeline (`chapterCount`,
 * `wordsPerChapter`, `visualCount`) : ce que le récapitulatif annonce est très exactement
 * ce que l'architecte planifiera. Recopier la règle dans le composant aurait produit deux
 * arithmétiques concurrentes — et un récapitulatif « honnête » qui ne l'est plus dès la
 * première évolution du calcul.
 */
export async function estimerStructure(
  moldKey: string,
  targetWords: number,
  forcedChapters: number | null,
  /**
   * Le titre et le sous-titre saisis. Ils entrent dans l'estimation parce qu'ils portent
   * parfois une promesse chiffrée — et que jusqu'ici personne ne la lisait.
   */
  titre?: string,
  sousTitre?: string,
): Promise<StructurePrevue> {
  const fenetresQuota = Math.max(1, Math.ceil(targetWords / MOTS_PAR_FENETRE_QUOTA));
  const vide: StructurePrevue = {
    chapitres: 0,
    motsParChapitre: 0,
    visuels: 0,
    fenetresQuota,
    erreur: null,
    promesse: null,
  };
  try {
    const moule = await prisma().mold.findUnique({
      where: { key: moldKey },
      select: { config: true },
    });
    const config = moldConfigSchema.safeParse(moule?.config);
    if (!config.success) {
      return { ...vide, erreur: "La configuration de ce moule est illisible." };
    }
    const chapitres = chapterCount(config.data, targetWords, forcedChapters ?? undefined);
    const promesse = lirePromesseChiffree(titre, sousTitre);
    return {
      chapitres,
      motsParChapitre: wordsPerChapter(config.data, targetWords, chapitres),
      visuels: visualCount(config.data, targetWords),
      fenetresQuota,
      erreur: null,
      promesse:
        promesse === null || promesse.nombre === chapitres
          ? null
          : {
              expression: promesse.expression,
              annonce: promesse.nombre,
              obtenu: chapitres,
              longueurRequise: longueurPourChapitres(config.data, promesse.nombre),
            },
    };
  } catch (erreur) {
    // `chapterCount` refuse une demande impossible (trop de chapitres pour la longueur, ou
    // des pièces fixes qui consomment tout). Son message est déjà en français et explique
    // le conflit : le répéter tel quel vaut mieux que le remplacer par « valeur invalide ».
    return {
      ...vide,
      erreur: erreur instanceof Error ? erreur.message : "Structure impossible à estimer.",
    };
  }
}

/** Lit un entier de formulaire, en distinguant « vide » de « zéro ». */
function entierOuIndefini(valeur: FormDataEntryValue | null): number | undefined {
  if (typeof valeur !== "string" || valeur.trim() === "") return undefined;
  const nombre = Number(valeur);
  return Number.isFinite(nombre) ? nombre : Number.NaN;
}

/** Lit une chaîne de formulaire, en traitant la chaîne vide comme « non renseigné ». */
function texteOuIndefini(valeur: FormDataEntryValue | null): string | undefined {
  return typeof valeur === "string" && valeur.trim() !== "" ? valeur : undefined;
}

/**
 * Le nom FRANÇAIS des champs du formulaire (exigence UX 4 : « cause en français
 * simple »). Un refus qui dit « caps.maxQualityLoops » nomme une structure de données,
 * pas un réglage que l'utilisateur reconnaîtrait à l'écran.
 */
const NOM_DU_CHAMP: Record<string, string> = {
  title: "Le titre",
  subtitle: "Le sous-titre",
  mold: "Le moule éditorial",
  targetWords: "La longueur visée",
  forcedChapters: "Le nombre de chapitres forcé",
  audience: "Le public visé",
  sliders: "Les curseurs de voix",
  locales: "Les langues",
  formats: "Les formats",
  brand: "Le niveau de marque",
  brandMentions: "Le nombre de mentions de la marque",
  cover: "Le mode de couverture",
  checkpointToc: "La validation du sommaire",
  "caps.maxQualityLoops": "Le nombre de boucles qualité",
  "caps.maxDurationMinutes": "La durée maximale",
};

function enFrancais(probleme: { path: (string | number)[]; message: string } | undefined): string {
  if (probleme === undefined) return "Un champ du formulaire est invalide.";
  const chemin = probleme.path.join(".");
  const nom = NOM_DU_CHAMP[chemin] ?? NOM_DU_CHAMP[String(probleme.path[0] ?? "")];
  // Le message du schéma se suffit quand il est déjà une phrase française complète.
  if (nom === undefined) return probleme.message;
  return probleme.message.startsWith("Un ") || probleme.message.startsWith("La ")
    ? probleme.message
    : `${nom} : ${probleme.message}`;
}

/**
 * Crée le livre et demande son lancement. Rend l'erreur en FRANÇAIS SIMPLE plutôt que de
 * lever : l'exigence UX 4 veut une cause lisible et un geste, pas une page d'erreur.
 */
export async function creerLivre(
  _precedent: { erreur?: string } | undefined,
  donnees: FormData,
): Promise<{ erreur?: string }> {
  const parse = launchOptionsSchema.safeParse({
    title: donnees.get("title") ?? "",
    subtitle: texteOuIndefini(donnees.get("subtitle")),
    mold: donnees.get("moldKey") ?? undefined,
    targetWords: entierOuIndefini(donnees.get("targetWords")),
    forcedChapters: entierOuIndefini(donnees.get("forcedChapters")),
    audience: donnees.get("audience") ?? undefined,
    sliders: {
      technicite: entierOuIndefini(donnees.get("slider.technicite")) ?? 50,
      ton: entierOuIndefini(donnees.get("slider.ton")) ?? 50,
      densite: entierOuIndefini(donnees.get("slider.densite")) ?? 50,
      humour: entierOuIndefini(donnees.get("slider.humour")) ?? 30,
    },
    locales: donnees.getAll("locales"),
    formats: donnees.getAll("formats"),
    brand: donnees.get("brand") ?? undefined,
    brandMentions: entierOuIndefini(donnees.get("brandMentions")),
    cover: texteOuIndefini(donnees.get("cover")),
    checkpointToc: donnees.get("checkpointToc") === "oui",
    caps: {
      maxQualityLoops: entierOuIndefini(donnees.get("maxQualityLoops")),
      maxDurationMinutes: entierOuIndefini(donnees.get("maxDurationMinutes")),
    },
  });

  if (!parse.success) {
    return { erreur: enFrancais(parse.error.issues[0]) };
  }
  const options = parse.data;

  // Le persona et le profil de narration ne font pas partie des options de lancement du
  // pipeline (docs/10 §1 les nomme, mais ils vivent en base, pas dans le plan) : on les
  // lit à part, avec le même soin.
  const personaId = texteOuIndefini(donnees.get("personaId"));
  const narrationId = texteOuIndefini(donnees.get("narrationId"));

  let bookId: string;
  try {
    const db = prisma();
    const moule = await db.mold.findUnique({
      where: { key: options.mold },
      // `config` est lu ici et pas dans une seconde requête : le contrôle de promesse en a
      // besoin, et deux allers-retours pour la même ligne se désynchronisent un jour.
      select: { id: true, config: true },
    });
    if (moule === null) {
      return { erreur: `Le moule « ${options.mold} » n'existe pas dans le référentiel.` };
    }

    /**
     * LE REFUS DE LA PROMESSE NON TENUE.
     *
     * Un livre a été publié en annonçant « 12 méthodes concrètes » et en contenant trois.
     * Le sous-titre est un champ libre que rien ne lisait : le nombre de chapitres se
     * déduit de la longueur (docs/06 §3), et l'architecte le reçoit tout fait — son gabarit
     * lui dit « tu ne le calcules pas, tu ne le discutes pas ». Les deux nombres pouvaient
     * donc diverger jusqu'à la fiche Amazon sans que personne les rapproche.
     *
     * Le refus est ICI, au lancement, et pas au Tribunal : le Tribunal juge le texte, jamais
     * la couverture, et il tourne après plusieurs fenêtres de quota. Refuser à la seconde où
     * la faute se commet ne coûte rien ; la découvrir au point de contrôle final coûte le
     * livre entier.
     *
     * Il NOMME les deux sorties, parce qu'un refus qui n'en propose aucune n'est qu'un mur :
     * allonger le livre pour tenir la promesse, ou changer la promesse.
     */
    const configMoule = moldConfigSchema.safeParse(moule.config);
    const promesse = lirePromesseChiffree(options.title, options.subtitle);
    if (promesse !== null && configMoule.success) {
      const prevus = chapterCount(configMoule.data, options.targetWords, options.forcedChapters);
      if (prevus !== promesse.nombre) {
        const requise = longueurPourChapitres(configMoule.data, promesse.nombre);
        return {
          erreur:
            `Votre titre promet « ${promesse.expression} », mais la longueur demandée ` +
            `(${options.targetWords.toLocaleString("fr-FR")} mots) produira ${prevus} chapitre` +
            `${prevus > 1 ? "s" : ""}. Un livre qui annonce ${promesse.nombre} ${promesse.nom} ` +
            `et en livre ${prevus} se retourne contre vous sur la fiche Amazon. ` +
            `Deux sorties : viser ${requise.toLocaleString("fr-FR")} mots pour tenir la ` +
            `promesse, ou retirer le nombre du titre.`,
        };
      }
    }

    // Le persona vient d'un `<select>` : c'est une valeur postée, pas une vérité. Un
    // identifiant forgé créerait un livre rattaché à un auteur qui n'existe pas, et
    // l'erreur ne surgirait qu'à la compilation des prompts.
    const persona =
      personaId === undefined
        ? await db.authorPersona.findFirst({
            where: { deletedAt: null },
            orderBy: { penName: "asc" },
            select: { id: true },
          })
        : await db.authorPersona.findFirst({
            where: { id: personaId, deletedAt: null },
            select: { id: true },
          });
    if (persona === null) {
      return { erreur: "L'auteur choisi n'existe pas (ou plus) dans le référentiel." };
    }

    let narration: { id: string } | null = null;
    if (narrationId !== undefined) {
      narration = await db.narrationProfile.findUnique({
        where: { id: narrationId },
        select: { id: true },
      });
      if (narration === null) {
        return { erreur: "Le profil de narration choisi n'existe pas dans le référentiel." };
      }
    }

    const livre = await db.book.create({
      data: {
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
      },
      select: { id: true },
    });
    bookId = livre.id;
    // `start-run` sans autre paramètre : le TYPE de run ne fait pas partie du contrat de
    // commande (docs/02 §3, `commandPayloadSchema`), et le worker lance le run complet du
    // livre qu'on lui nomme. Les sept types partiels de docs/15 §1 demanderont un champ
    // dédié au lot 9 — l'inventer ici produirait une ligne que le schéma partagé refuse.
    await poserCommande({ command: "start-run", bookId });
  } catch (erreur) {
    return {
      erreur:
        erreur instanceof Error
          ? `Le livre n'a pas pu être créé : ${erreur.message}`
          : "Le livre n'a pas pu être créé.",
    };
  }

  revalidatePath("/");
  redirect(`/livre/${bookId}`);
}
