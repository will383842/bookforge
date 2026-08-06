"use server";

/**
 * Les commandes que l'atelier peut poser sur un livre (docs/02 §3, docs/14 §2).
 *
 * Comme partout dans le Studio : on n'exécute rien, on pose une ligne que le worker
 * viendra prendre. La nouveauté ici est qu'elles touchent le QUOTA — une réécriture est un
 * appel LLM payé — ce qui justifie deux garde-fous : la consigne est obligatoire, et la
 * charge utile passe par le schéma partagé avant d'entrer en base.
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { poserCommande, prisma } from "@/lib/donnees";

const regenerationSchema = z
  .object({
    bookId: z.string().min(1),
    position: z.coerce.number().int().min(0),
    consigne: z
      .string()
      .trim()
      .min(10, "Dites ce qui doit changer — au moins une phrase.")
      .max(4_000, "La consigne est trop longue : allez à l'essentiel."),
  })
  .strict();

export type ResultatRegeneration = { erreur?: string; message?: string };

export async function regenererChapitre(
  _precedent: ResultatRegeneration | undefined,
  donnees: FormData,
): Promise<ResultatRegeneration> {
  const parse = regenerationSchema.safeParse({
    bookId: donnees.get("bookId"),
    position: donnees.get("position"),
    consigne: donnees.get("consigne") ?? "",
  });
  if (!parse.success) {
    return { erreur: parse.error.issues[0]?.message ?? "La demande n'a pas pu être enregistrée." };
  }

  try {
    // La pièce visée doit exister : une position forgée ferait réécrire dans le vide, ou
    // pire, une pièce d'un autre livre.
    const piece = await prisma().chapter.findFirst({
      where: { bookId: parse.data.bookId, position: parse.data.position, language: "fr" },
      select: { id: true },
    });
    if (piece === null) {
      return { erreur: "Cette pièce n'existe pas dans ce livre." };
    }

    await poserCommande({
      command: "regenerate-chapter",
      bookId: parse.data.bookId,
      chapterPosition: parse.data.position,
      note: parse.data.consigne,
    });
  } catch (erreur) {
    return {
      erreur:
        erreur instanceof Error
          ? `La demande n'a pas pu être enregistrée : ${erreur.message}`
          : "La demande n'a pas pu être enregistrée.",
    };
  }

  revalidatePath(`/livre/${parse.data.bookId}`);
  return {
    message: "Demande enregistrée. Le worker la prendra à son prochain passage.",
  };
}
