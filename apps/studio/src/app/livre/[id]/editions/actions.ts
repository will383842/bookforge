"use server";

/**
 * LE RETOUR DE PUBLICATION (docs/15 §2 bis, écran « Publication » de docs/14 §2).
 *
 * Ce sont les seules données du produit qui ne peuvent PAS être fabriquées : Amazon
 * attribue l'ASIN et l'URL à la mise en ligne, l'ISBN broché vient de KDP ou de l'AFNIL,
 * et la mise en ligne de la page web est un geste humain. Les saisir est donc un acte
 * d'édition, et non une commande au worker — d'où l'écriture directe en base, contrairement
 * à tout le reste du Studio.
 *
 * Un garde-fou compte plus que les autres : `campaignCode` n'est PAS modifiable ici. Des
 * exemplaires papier circulent avec ce code imprimé, et un QR imprimé est irrévocable
 * (docs/15 §2 bis). Ce que cet écran écrit doit rester rattrapable.
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/donnees";

const publicationSchema = z
  .object({
    bookId: z.string().min(1),
    editionId: z.string().min(1),
    /**
     * Un ASIN Amazon fait dix caractères alphanumériques majuscules. Le vérifier ici évite
     * de fabriquer une page produit dont le bouton d'achat mène nulle part — docs/15 §2 bis
     * appelle cela « une vente perdue qu'aucun test automatique ne détectera ».
     */
    asin: z
      .string()
      .trim()
      .regex(/^[A-Z0-9]{10}$/, "Un ASIN Amazon fait dix caractères, chiffres et majuscules.")
      .optional(),
    amazonUrl: z
      .string()
      .trim()
      .url("L'adresse de la fiche Amazon doit être une URL complète (https://…).")
      .optional(),
    /** ISBN-13, avec ou sans tirets. */
    printIsbn: z
      .string()
      .trim()
      .regex(/^(97[89])[- ]?(\d[- ]?){9}\d$/, "Un ISBN broché comporte treize chiffres.")
      .optional(),
    webEnLigne: z.boolean(),
  })
  .strict();

export type ResultatPublication = { erreur?: string; message?: string };

/** Vide → `undefined` : « non renseigné » et « chaîne vide » sont la même intention ici. */
function renseigne(valeur: FormDataEntryValue | null): string | undefined {
  return typeof valeur === "string" && valeur.trim() !== "" ? valeur.trim() : undefined;
}

export async function enregistrerPublication(
  _precedent: ResultatPublication | undefined,
  donnees: FormData,
): Promise<ResultatPublication> {
  const parse = publicationSchema.safeParse({
    bookId: donnees.get("bookId"),
    editionId: donnees.get("editionId"),
    asin: renseigne(donnees.get("asin")),
    amazonUrl: renseigne(donnees.get("amazonUrl")),
    printIsbn: renseigne(donnees.get("printIsbn")),
    webEnLigne: donnees.get("webEnLigne") === "oui",
  });
  if (!parse.success) {
    return { erreur: parse.error.issues[0]?.message ?? "Une valeur saisie est invalide." };
  }
  const saisie = parse.data;

  try {
    const db = prisma();
    // L'édition visée vient d'un champ caché : on vérifie qu'elle appartient bien au livre
    // ouvert avant d'écrire quoi que ce soit dessus.
    const edition = await db.edition.findFirst({
      where: { id: saisie.editionId, bookId: saisie.bookId },
      select: { id: true, publishedAt: true, webPublishedAt: true },
    });
    if (edition === null) {
      return { erreur: "Cette édition n'appartient pas à ce livre." };
    }

    const maintenant = new Date();
    await db.edition.update({
      where: { id: edition.id },
      data: {
        asin: saisie.asin ?? null,
        amazonUrl: saisie.amazonUrl ?? null,
        printIsbn: saisie.printIsbn ?? null,
        // La date de mise en ligne est POSÉE une fois et conservée : décocher la case dit
        // « la page n'est plus en ligne », pas « elle ne l'a jamais été ».
        webPublishedAt: saisie.webEnLigne ? (edition.webPublishedAt ?? maintenant) : null,
        // Un ASIN saisi vaut publication : c'est le moment où le livre existe pour un
        // lecteur. La date n'est posée qu'une fois.
        ...(saisie.asin !== undefined && edition.publishedAt === null
          ? { publishedAt: maintenant, status: "published" }
          : {}),
      },
    });
  } catch (erreur) {
    return {
      erreur:
        erreur instanceof Error
          ? `Le retour de publication n'a pas pu être enregistré : ${erreur.message}`
          : "Le retour de publication n'a pas pu être enregistré.",
    };
  }

  revalidatePath(`/livre/${saisie.bookId}/editions`);
  return { message: "Retour de publication enregistré." };
}
