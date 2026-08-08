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
import { archiverLivre, enregistrerEditionManuelle, restaurerLivre } from "@bookforge/db";
import { errorMessage } from "@bookforge/shared";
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

/* ------------------------------------------------- corbeille (docs/18 §4) */

const archivageSchema = z.object({ bookId: z.string().min(1) }).strict();

/**
 * Met le livre à la corbeille — la moitié RÉVERSIBLE de docs/18 §4.
 *
 * Elle est ici, dans le Studio, parce qu'elle ne détruit rien : le livre garde ses
 * chapitres, ses verdicts et ses fichiers, il sort simplement des listes. La moitié
 * irréversible — la purge, qui efface le disque — vit dans le CLI (`bookforge corbeille
 * --vider --yes`) : l'irréversible se tape, il ne se clique pas.
 *
 * Contrairement aux autres actions de cet écran, celle-ci n'écrit PAS dans `CommandQueue` :
 * il n'y a rien à exécuter par le worker, seulement une date à poser. La faire transiter
 * par la file aurait rendu asynchrone un geste que l'utilisateur doit voir aboutir.
 */
export async function archiverCeLivre(
  _precedent: ResultatRegeneration | undefined,
  donnees: FormData,
): Promise<ResultatRegeneration> {
  const parse = archivageSchema.safeParse({ bookId: donnees.get("bookId") });
  if (!parse.success) return { erreur: "Livre inconnu." };
  try {
    await archiverLivre(prisma(), parse.data.bookId);
  } catch (error) {
    // Le refus le plus fréquent est « un run est en cours », et son message dit quoi faire.
    return { erreur: errorMessage(error) };
  }
  revalidatePath("/");
  revalidatePath(`/livre/${parse.data.bookId}`);
  return { message: "Livre mis à la corbeille. Il reste restaurable depuis la bibliothèque." };
}

/** Sort le livre de la corbeille. Rien à confirmer : c'est l'annulation d'un geste. */
export async function restaurerCeLivre(
  _precedent: ResultatRegeneration | undefined,
  donnees: FormData,
): Promise<ResultatRegeneration> {
  const parse = archivageSchema.safeParse({ bookId: donnees.get("bookId") });
  if (!parse.success) return { erreur: "Livre inconnu." };
  await restaurerLivre(prisma(), parse.data.bookId);
  revalidatePath("/");
  revalidatePath(`/livre/${parse.data.bookId}`);
  return { message: "Livre restauré." };
}

/* --------------------------------------- édition manuelle (docs/06 §5, docs/14 §2) */

const editionSchema = z
  .object({
    bookId: z.string().min(1),
    chapterId: z.string().min(1),
    contenu: z.string().trim().min(1, "Un chapitre vide n'est pas une correction."),
  })
  .strict();

/**
 * ENREGISTRE UNE CORRECTION HUMAINE sur un chapitre (docs/14 §2, onglet Manuscrit).
 *
 * Comme l'archivage et contrairement aux régénérations, elle n'écrit PAS dans `CommandQueue` :
 * il n'y a rien à faire exécuter par le worker, seulement une version à créer. La faire
 * transiter par la file aurait rendu asynchrone un geste dont l'utilisateur doit voir le
 * résultat immédiatement — il vient de taper son texte.
 *
 * Le re-jugement, lui, n'est pas immédiat : l'étape de Tribunal du chapitre repasse en
 * attente et repartira à la reprise du run (docs/06 §5). C'est le pipeline qui juge, pas cet
 * écran.
 */
export async function enregistrerCorrection(
  _precedent: ResultatRegeneration | undefined,
  donnees: FormData,
): Promise<ResultatRegeneration> {
  const parse = editionSchema.safeParse({
    bookId: donnees.get("bookId"),
    chapterId: donnees.get("chapterId"),
    contenu: donnees.get("contenu") ?? "",
  });
  if (!parse.success) {
    return { erreur: parse.error.issues[0]?.message ?? "La correction n'a pas pu être lue." };
  }
  try {
    const resultat = await enregistrerEditionManuelle(prisma(), {
      chapterId: parse.data.chapterId,
      content: parse.data.contenu,
    });
    revalidatePath(`/livre/${parse.data.bookId}`);
    return {
      message:
        resultat.etapesARejuger.length > 0
          ? `Version ${resultat.numero} enregistrée. Le chapitre repassera devant les juges à la reprise.`
          : `Version ${resultat.numero} enregistrée.`,
    };
  } catch (error) {
    // Les refus portent leur geste : « mettez la fabrication en pause », « le texte est
    // identique ». Les remplacer par un message générique perdrait exactement l'information
    // qui permet de s'y prendre autrement.
    return { erreur: errorMessage(error) };
  }
}
