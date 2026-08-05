"use server";

/**
 * Les ACTIONS du wizard (docs/14 §2). Elles vivent côté serveur et ne font que deux
 * choses : écrire le livre en base, et poser une commande `run.start`.
 *
 * Le Studio ne lance RIEN lui-même (docs/02 §2) : c'est le worker qui prendra la
 * commande. C'est ce qui rend l'exigence UX 3 vraie — fermer l'app pendant une
 * génération est sans conséquence, parce que l'app n'exécute rien.
 */

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { poserCommande, prisma } from "@/lib/donnees";

const nouveauLivreSchema = z
  .object({
    title: z.string().min(1, "Un titre est obligatoire.").max(200),
    subtitle: z.string().max(200).optional(),
    moldKey: z.string().min(1),
    personaId: z.string().min(1),
    audience: z.string().min(1),
    targetWords: z.coerce.number().int().min(5_000).max(50_000),
    brand: z.enum(["aucune", "mention-discrete", "livre-de-marque"]),
    locales: z.array(z.enum(["fr", "en"])).min(1),
    formats: z.array(z.enum(["ebook", "print", "audio"])).min(1),
  })
  .strict();

/**
 * Crée le livre et demande son lancement. Rend l'erreur en FRANÇAIS SIMPLE plutôt que de
 * lever : l'exigence UX 4 veut une cause lisible et un geste, pas une page d'erreur.
 */
export async function creerLivre(
  _precedent: { erreur?: string } | undefined,
  donnees: FormData,
): Promise<{ erreur?: string }> {
  const brut = {
    title: donnees.get("title"),
    subtitle: donnees.get("subtitle") === "" ? undefined : donnees.get("subtitle"),
    moldKey: donnees.get("moldKey"),
    personaId: donnees.get("personaId"),
    audience: donnees.get("audience"),
    targetWords: donnees.get("targetWords"),
    brand: donnees.get("brand"),
    locales: donnees.getAll("locales"),
    formats: donnees.getAll("formats"),
  };

  const parse = nouveauLivreSchema.safeParse(brut);
  if (!parse.success) {
    return { erreur: parse.error.issues[0]?.message ?? "Un champ du formulaire est invalide." };
  }
  const champs = parse.data;

  let bookId: string;
  try {
    const db = prisma();
    const moule = await db.mold.findUnique({
      where: { key: champs.moldKey },
      select: { id: true },
    });
    if (moule === null) {
      return { erreur: `Le moule « ${champs.moldKey} » n'existe pas dans le référentiel.` };
    }
    const livre = await db.book.create({
      data: {
        title: champs.title,
        subtitle: champs.subtitle ?? null,
        moldId: moule.id,
        personaId: champs.personaId,
        audience: champs.audience,
        sliders: { technicite: 50, ton: 50, densite: 50, humour: 30 },
        brand: champs.brand,
        targetWords: champs.targetWords,
        locales: champs.locales,
        formats: champs.formats,
        status: "draft",
      },
      select: { id: true },
    });
    bookId = livre.id;
    await poserCommande({ type: "run.start", bookId, payload: { kind: "full" } });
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
