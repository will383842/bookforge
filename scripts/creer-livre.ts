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
 *
 * Exemple :
 *   … creer-livre.ts title="Le Second" subtitle="L'employé IA qui ne dort jamais" \
 *       mold=essai targetWords=20000 locales=fr checkpointToc=oui \
 *       narration="Frontal provocateur"
 */

import { launchOptionsSchema, plafondDeMentions } from "@bookforge/shared";
import { disconnectPrisma, getPrisma } from "@bookforge/db";
import { creerLivre, RefusCreation } from "./lib/livre-github/creer-livre";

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
  const options = launchOptionsSchema.parse({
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
    // Le même chemin que la commande « lancer » de la console : `creerLivre` valide, refuse la
    // promesse non tenue, choisit persona et narration (par leur NOM, strict : un nom inconnu arrête
    // le lancement) puis écrit le livre, dans une seule transaction.
    const nomPersona = texteOuIndefini(args.persona);
    const nomNarration = texteOuIndefini(args.narration);
    const cree = await prisma
      .$transaction((tx) =>
        creerLivre(tx, {
          options,
          auteurStrict: true,
          ...(nomPersona === undefined ? {} : { auteur: nomPersona }),
          ...(nomNarration === undefined ? {} : { narration: nomNarration }),
        }),
      )
      .catch((erreur: unknown) => {
        if (erreur instanceof RefusCreation) throw new Error(erreur.message);
        throw erreur;
      });
    const livre = { id: cree.livre };
    const { persona, narration, chapitres } = cree;

    // `start-run` sans autre paramètre : le worker lance le run complet du livre nommé.
    await prisma.commandQueue.create({
      data: {
        command: "start-run",
        payload: { command: "start-run", bookId: livre.id } as never,
        status: "pending",
        updatedAt: new Date(),
      },
    });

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
