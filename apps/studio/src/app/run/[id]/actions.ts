"use server";

/**
 * Les commandes du tableau de bord (docs/14 §2 : « Boutons : pause, voir les prompts
 * compilés, arrêter proprement »).
 *
 * Elles étaient `disabled` : trois boutons qui portaient le nom d'une action et ne la
 * faisaient pas. Un bouton grisé sans explication est une promesse rompue à chaque regard.
 *
 * « Arrêter proprement » est la seule action DESTRUCTIVE du Studio : docs/14 §1 exige une
 * confirmation pour celles-ci, et elle est côté client, dans le composant. Ici, on vérifie
 * ce que le client ne peut pas garantir : que le run existe et qu'il est encore arrêtable.
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { poserCommande, prisma } from "@/lib/donnees";

const commandeSchema = z
  .object({
    runId: z.string().min(1),
    geste: z.enum(["pause", "reprise", "arret"]),
  })
  .strict();

export type ResultatCommandeRun = { erreur?: string; message?: string };

/** Ce qu'on peut demander à un run selon son état — le reste n'aurait aucun sens. */
const GESTES_POSSIBLES: Record<string, ("pause" | "reprise" | "arret")[]> = {
  running: ["pause", "arret"],
  paused_quota: ["arret"],
  paused_user: ["reprise", "arret"],
  // `failed` n'est pas une fin : la reprise après correction rouvre le run là où il est
  // tombé, sans repayer les étapes acquises (docs/06 §5). Sans cette ligne, la reprise
  // existerait dans le worker et aucun bouton ne l'atteindrait.
  failed: ["reprise"],
};

export async function commanderLeRun(
  _precedent: ResultatCommandeRun | undefined,
  donnees: FormData,
): Promise<ResultatCommandeRun> {
  const parse = commandeSchema.safeParse({
    runId: donnees.get("runId"),
    geste: donnees.get("geste"),
  });
  if (!parse.success) {
    return { erreur: "La commande n'a pas pu être enregistrée." };
  }

  try {
    const run = await prisma().pipelineRun.findUnique({
      where: { id: parse.data.runId },
      select: { id: true, bookId: true, status: true },
    });
    if (run === null) return { erreur: "Cette génération n'existe pas." };

    const possibles = GESTES_POSSIBLES[run.status] ?? [];
    if (!possibles.includes(parse.data.geste)) {
      return {
        erreur: `Cette génération est « ${run.status} » : ce geste ne s'y applique pas. Rechargez la page.`,
      };
    }

    await poserCommande({
      command:
        parse.data.geste === "pause"
          ? "pause-run"
          : parse.data.geste === "reprise"
            ? "resume-run"
            : "cancel-run",
      bookId: run.bookId,
      runId: run.id,
    });
    revalidatePath(`/run/${run.id}`);
  } catch (erreur) {
    return {
      erreur:
        erreur instanceof Error
          ? `La commande n'a pas pu être enregistrée : ${erreur.message}`
          : "La commande n'a pas pu être enregistrée.",
    };
  }

  return {
    message:
      parse.data.geste === "arret"
        ? "Arrêt demandé. Le worker terminera l'étape en cours puis s'arrêtera — rien n'est perdu."
        : "Demande enregistrée. Le worker la prendra à son prochain passage.",
  };
}
