/**
 * CRÉER UN LIVRE ET LANCER SA GÉNÉRATION, SANS PASSER PAR LE WIZARD.
 *
 * Pendant du `poser-commande.ts` (D-102), pour l'étape que celui-ci ne couvrait pas : la
 * CRÉATION. `poser-commande.ts` sait relancer, annuler, arbitrer — mais il exige un
 * `bookId`, et il n'existait aucun chemin pour en obtenir un hors du navigateur.
 *
 * Ce script fait EXACTEMENT ce que fait `creerLivre()` (apps/studio/src/app/nouveau/
 * actions.ts), dans le même ordre et avec les mêmes refus :
 *   1. `launchOptionsSchema` valide les options — le schéma partagé, jamais une copie ;
 *   2. le moule est lu dans le référentiel ;
 *   3. LE REFUS DE LA PROMESSE NON TENUE : un titre qui annonce « 7 méthodes » et une
 *      longueur qui produit 5 chapitres est refusé au lancement, pas au point de contrôle ;
 *   4. le persona et le profil de narration sont vérifiés en base ;
 *   5. le livre est écrit, puis une commande `start-run` est posée.
 *
 * Il n'ouvre AUCUNE porte que l'écran n'ouvre pas. Le worker ne fait aucune différence.
 *
 * Usage :
 *   pnpm tsx scripts/with-env.ts tsx scripts/creer-livre.ts cle=valeur ...
 *
 * Clés reconnues (les autres sont refusées, le schéma est `.strict()`) :
 *   title=          OBLIGATOIRE
 *   subtitle=
 *   mold=           essai | guide | workbook | prompts | skills | technique |
 *                   automatisations | marque | fiction
 *   targetWords=    entier
 *   forcedChapters= entier, sinon calculé depuis targetWords et le moule
 *   audience=       grand-public | …
 *   locales=        liste séparée par des virgules — « fr » pour un livre français seul
 *   formats=        liste séparée par des virgules — ebook,print
 *   brand=          aucune | mention-discrete | livre-de-marque
 *   brandMentions=  plafond de mentions de la marque (mention-discrete ; defaut 2)
 *   cover=
 *   checkpointToc=  oui | non — « oui » gèle le run sur le sommaire, AVANT tout chapitre
 *   narration=      NOM du profil de narration (pas son identifiant)
 *   persona=        nom de plume (pas son identifiant)
 *   slider.technicite= slider.ton= slider.densite= slider.humour=
 *   questionnaire=  chemin d'un fichier JSON : la saisie du questionnaire (types, styles,
 *                   marque, nom d'auteur…). Le livre est alors construit par
 *                   `questionnaireVersLivre` (chaîne « clarte-1 »), sans passer par title=,
 *                   mold=, brand=… (refusés avec lui). persona= et narration= restent permis ;
 *                   sans narration=, le profil du style choisi est utilisé.
 *
 * Exemple :
 *   … creer-livre.ts title="Le Second" subtitle="L'employé IA qui ne dort jamais" \
 *       mold=essai targetWords=20000 locales=fr checkpointToc=oui \
 *       narration="Frontal provocateur"
 */

import { readFileSync } from "node:fs";
import {
  chapterCount,
  launchOptionsSchema,
  lirePromesseChiffree,
  longueurPourChapitres,
  moldConfigSchema,
  plafondDeMentions,
  questionnaireVersLivre,
  styleParCle,
} from "@bookforge/shared";
import { disconnectPrisma, getPrisma } from "@bookforge/db";

function lireArguments(argv: string[]): Record<string, string> {
  const paires: Record<string, string> = {};
  for (const brut of argv) {
    const separateur = brut.indexOf("=");
    if (separateur <= 0) {
      throw new Error(`Argument « ${brut} » : la forme attendue est cle=valeur.`);
    }
    paires[brut.slice(0, separateur)] = brut.slice(separateur + 1);
  }
  return paires;
}

/** Une valeur vide vaut « non fournie » : le schéma appliquera son défaut. */
function texteOuIndefini(valeur: string | undefined): string | undefined {
  const propre = valeur?.trim();
  return propre === undefined || propre === "" ? undefined : propre;
}

function entierOuIndefini(valeur: string | undefined): number | undefined {
  const propre = texteOuIndefini(valeur);
  if (propre === undefined) return undefined;
  const nombre = Number(propre);
  if (!Number.isInteger(nombre)) {
    throw new Error(`« ${propre} » n'est pas un entier.`);
  }
  return nombre;
}

/** `locales=fr,en` → `["fr","en"]`. Absent → le schéma décide (français seul). */
function listeOuIndefinie(valeur: string | undefined): string[] | undefined {
  const propre = texteOuIndefini(valeur);
  return propre === undefined ? undefined : propre.split(",").map((part) => part.trim());
}

async function principal(): Promise<void> {
  const args = lireArguments(process.argv.slice(2));

  // Le MÊME schéma que le wizard. Les défauts (langues, formats, curseurs, bornes de
  // longueur) viennent de lui : les recopier ici les ferait diverger le jour où ils bougent.
  // Sous `questionnaire=`, TOUT vient de `questionnaireVersLivre` : une option donnée en plus
  // serait en silence ignorée ou contredirait la saisie, donc elle est refusée.
  const cheminQuestionnaire = texteOuIndefini(args.questionnaire);
  const incompatibles = [
    "title",
    "subtitle",
    "mold",
    "targetWords",
    "forcedChapters",
    "brand",
    "brandMentions",
  ].filter((cle) => texteOuIndefini(args[cle]) !== undefined);
  if (cheminQuestionnaire !== undefined && incompatibles.length > 0) {
    throw new Error(
      `questionnaire= ne se combine pas avec ${incompatibles.join(", ")} : ces valeurs viennent de la saisie.`,
    );
  }
  const depuisQuestionnaire =
    cheminQuestionnaire === undefined
      ? undefined
      : questionnaireVersLivre(JSON.parse(readFileSync(cheminQuestionnaire, "utf8")) as never);

  const options =
    depuisQuestionnaire?.options ??
    launchOptionsSchema.parse({
      title: args.title ?? "",
      subtitle: texteOuIndefini(args.subtitle),
      mold: texteOuIndefini(args.mold),
      targetWords: entierOuIndefini(args.targetWords),
      forcedChapters: entierOuIndefini(args.forcedChapters),
      audience: texteOuIndefini(args.audience),
      sliders: {
        technicite: entierOuIndefini(args["slider.technicite"]) ?? 50,
        ton: entierOuIndefini(args["slider.ton"]) ?? 50,
        densite: entierOuIndefini(args["slider.densite"]) ?? 50,
        humour: entierOuIndefini(args["slider.humour"]) ?? 30,
      },
      locales: listeOuIndefinie(args.locales),
      formats: listeOuIndefinie(args.formats),
      brand: texteOuIndefini(args.brand),
      brandMentions: entierOuIndefini(args.brandMentions),
      cover: texteOuIndefini(args.cover),
      checkpointToc: args.checkpointToc === "oui",
      caps: {
        maxQualityLoops: entierOuIndefini(args.maxQualityLoops),
        maxDurationMinutes: entierOuIndefini(args.maxDurationMinutes),
      },
    });

  const prisma = getPrisma();
  try {
    const moule = await prisma.mold.findUnique({
      where: { key: options.mold },
      select: { id: true, config: true },
    });
    if (moule === null) {
      throw new Error(`Le moule « ${options.mold} » n'existe pas dans le référentiel.`);
    }

    // LE REFUS DE LA PROMESSE NON TENUE — même contrôle, même raison que le wizard : un
    // titre qui annonce un nombre et une longueur qui en produit un autre se retournent
    // contre l'auteur sur la fiche Amazon, et le Tribunal ne juge jamais la couverture.
    const configMoule = moldConfigSchema.safeParse(moule.config);
    const promesse = lirePromesseChiffree(options.title, options.subtitle);
    if (promesse !== null && configMoule.success) {
      const prevus = chapterCount(configMoule.data, options.targetWords, options.forcedChapters);
      if (prevus !== promesse.nombre) {
        const requise = longueurPourChapitres(configMoule.data, promesse.nombre);
        throw new Error(
          `Votre titre promet « ${promesse.expression} », mais ${options.targetWords} mots ` +
            `produiront ${prevus} chapitre(s). Deux sorties : viser ${requise} mots, ou ` +
            `retirer le nombre du titre.`,
        );
      }
    }

    // Le persona et le profil de narration se désignent ici par leur NOM et non par leur
    // identifiant : un script se relit, et un cuid ne se relit pas. La résolution reste
    // stricte — un nom inconnu arrête le lancement plutôt que de rattacher le livre à un
    // auteur qui n'existe pas, panne que le wizard ne découvrait qu'à la compilation.
    const nomPersona = texteOuIndefini(args.persona);
    const persona =
      nomPersona === undefined
        ? await prisma.authorPersona.findFirst({
            where: { deletedAt: null },
            orderBy: { penName: "asc" },
            select: { id: true, penName: true },
          })
        : await prisma.authorPersona.findFirst({
            where: { penName: nomPersona, deletedAt: null },
            select: { id: true, penName: true },
          });
    if (persona === null) {
      throw new Error(`L'auteur « ${nomPersona ?? "(défaut)"} » n'existe pas au référentiel.`);
    }

    const nomNarration =
      texteOuIndefini(args.narration) ??
      (depuisQuestionnaire === undefined
        ? undefined
        : styleParCle(depuisQuestionnaire.brief.style.cle)?.profil);
    let narration: { id: string; name: string } | null = null;
    if (nomNarration !== undefined) {
      narration = await prisma.narrationProfile.findFirst({
        where: { name: nomNarration },
        select: { id: true, name: true },
      });
      if (narration === null) {
        const connus = await prisma.narrationProfile.findMany({ select: { name: true } });
        throw new Error(
          `Le profil de narration « ${nomNarration} » n'existe pas. ` +
            `Profils connus : ${connus.map((profil) => profil.name).join(", ")}.`,
        );
      }
    }

    const livre = await prisma.book.create({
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
        ...(depuisQuestionnaire === undefined
          ? {}
          : { launchBrief: depuisQuestionnaire.brief as never }),
      },
      select: { id: true },
    });

    // `start-run` sans autre paramètre : le worker lance le run complet du livre nommé.
    await prisma.commandQueue.create({
      data: {
        command: "start-run",
        payload: { command: "start-run", bookId: livre.id } as never,
        status: "pending",
        updatedAt: new Date(),
      },
    });

    const chapitres = configMoule.success
      ? chapterCount(configMoule.data, options.targetWords, options.forcedChapters)
      : undefined;

    process.stdout.write(
      [
        `livre créé : ${livre.id}`,
        `  titre        : ${options.title}`,
        `  sous-titre   : ${options.subtitle ?? "(aucun)"}`,
        `  moule        : ${options.mold}${chapitres === undefined ? "" : ` → ${chapitres} chapitres`}`,
        `  longueur     : ${options.targetWords} mots`,
        `  langues      : ${options.locales.join(", ")}`,
        `  marque       : ${options.brand}${
          options.brand === "mention-discrete"
            ? ` — au plus ${plafondDeMentions(options.brand, options.brandMentions)} mention(s)`
            : ""
        }`,
        `  formats      : ${options.formats.join(", ")}`,
        `  auteur       : ${persona.penName}`,
        `  narration    : ${narration?.name ?? "(aucune)"}`,
        `  sommaire     : ${options.checkpointToc ? "VALIDATION HUMAINE avant écriture" : "sans pause"}`,
        `commande « start-run » posée.`,
        "",
      ].join("\n"),
    );
  } finally {
    await disconnectPrisma();
  }
}

await principal();
