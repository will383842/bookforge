"use server";

/**
 * LA VALIDATION HUMAINE DES FAITS (N.1, docs/14 §2 : « les faits critiques à valider »).
 *
 * N.1 fait de cette validation une responsabilité de l'AUTEUR : c'est son nom qui figure
 * sur le livre, et un fait critique faux est un problème juridique avant d'être un problème
 * éditorial. L'onglet affichait l'état `humanApproved` sans offrir aucun moyen de le poser :
 * le fait restait éternellement non validé, et rien ne le disait.
 *
 * Comme le retour de publication, c'est un acte d'ÉDITION humaine et non une commande au
 * worker : il s'écrit directement, mais il s'écrit vérifié.
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/donnees";

const decisionSchema = z
  .object({
    bookId: z.string().min(1),
    factId: z.string().min(1),
    /** `true` = je le confirme, `false` = je le récuse. Pas de troisième état. */
    approuve: z.boolean(),
  })
  .strict();

export type ResultatFait = { erreur?: string; message?: string };

export async function deciderDuFait(
  _precedent: ResultatFait | undefined,
  donnees: FormData,
): Promise<ResultatFait> {
  const parse = decisionSchema.safeParse({
    bookId: donnees.get("bookId"),
    factId: donnees.get("factId"),
    approuve: donnees.get("decision") === "confirme",
  });
  if (!parse.success) {
    return { erreur: "La décision n'a pas pu être enregistrée : fait introuvable." };
  }

  try {
    const db = prisma();
    // Le fait vient d'un champ caché : on vérifie qu'il appartient bien au livre ouvert.
    const fait = await db.fact.findFirst({
      where: { id: parse.data.factId, bookId: parse.data.bookId },
      select: { id: true },
    });
    if (fait === null) return { erreur: "Ce fait n'appartient pas à ce livre." };

    await db.fact.update({
      where: { id: fait.id },
      data: { humanApproved: parse.data.approuve },
    });
  } catch (erreur) {
    return {
      erreur:
        erreur instanceof Error
          ? `La décision n'a pas pu être enregistrée : ${erreur.message}`
          : "La décision n'a pas pu être enregistrée.",
    };
  }

  revalidatePath(`/livre/${parse.data.bookId}/faits`);
  return {
    message: parse.data.approuve
      ? "Fait confirmé — il peut rester dans le livre."
      : "Fait récusé — il sera retiré ou re-sourcé à la prochaine passe.",
  };
}
