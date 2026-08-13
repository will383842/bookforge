"use server";

/**
 * L'ARBITRAGE HUMAIN (docs/08 §2.3) — le geste qui manquait.
 *
 * Le document est explicite : « l'UI montre le désaccord (texte, verdicts, historique) et
 * vous tranchez (`humanOverride`). AUCUN abaissement automatique de seuil, jamais. » Tout
 * existait SAUF le geste : la colonne `Verdict.humanOverride` en base, la commande
 * `arbitrate-verdict` dans le worker, le badge « Arbitrage humain » sur cet écran, et la
 * relecture du verdict arbitré par les boucles. L'écran montrait donc le désaccord et ne
 * permettait pas de trancher — l'unique sortie d'un run gelé était inatteignable autrement
 * qu'en écrivant une ligne de commande à la main en base (D-083).
 *
 * Comme partout ailleurs, le Studio ne décide rien : il POSE une commande que le worker
 * exécutera (docs/02 §2). Et « refuser » n'est pas un geste vide — c'est la trace que
 * l'humain a regardé et donné raison au juge ; le run reste gelé, ce qui est le
 * comportement voulu tant que personne n'a tranché POUR le texte.
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { poserCommande } from "@/lib/donnees";

const arbitrageSchema = z
  .object({
    bookId: z.string().min(1),
    verdictId: z.string().min(1),
    decision: z.enum(["accept", "reject"]),
  })
  .strict();

export type ResultatArbitrage = { erreur?: string; message?: string };

export async function arbitrerVerdict(
  _precedent: ResultatArbitrage | undefined,
  donnees: FormData,
): Promise<ResultatArbitrage> {
  const parse = arbitrageSchema.safeParse({
    bookId: donnees.get("bookId"),
    verdictId: donnees.get("verdictId"),
    decision: donnees.get("decision"),
  });
  if (!parse.success) {
    return { erreur: "L'arbitrage n'a pas pu être enregistré : verdict introuvable." };
  }

  try {
    await poserCommande({
      command: "arbitrate-verdict",
      verdictId: parse.data.verdictId,
      decision: parse.data.decision,
    });
  } catch (erreur) {
    return {
      erreur:
        erreur instanceof Error
          ? `L'arbitrage n'a pas pu être enregistré : ${erreur.message}`
          : "L'arbitrage n'a pas pu être enregistré.",
    };
  }

  revalidatePath(`/livre/${parse.data.bookId}/qualite`);
  return {
    message:
      parse.data.decision === "accept"
        ? "Arbitrage enregistré : vous passez outre ce juge. Reprenez le run pour que la branche continue."
        : "Arbitrage enregistré : le juge garde raison. Le run reste gelé tant que le texte n'a pas été repris.",
  };
}
