/**
 * 3.8k (D-178) — les seuls gestes encore permis sur un ancien livre : ARRÊTER, METTRE EN PAUSE,
 * RESTAURER. Logique pure, sans base ni file : l'appelant fournit le dépôt (testé par doublure).
 *
 * « Reprendre » relance une dépense : il est refusé, quel que soit l'état du run.
 */
import { z } from "zod";
import { gestePermis } from "../anciens/gestes-permis";
import { refuserEcritureAncienne } from "./local";

export interface DepotGestes {
  lireRun(runId: string): Promise<{ id: string; bookId: string; status: string } | null>;
  poserCommande(commande: {
    command: "pause-run" | "cancel-run";
    bookId: string;
    runId: string;
  }): Promise<unknown>;
  restaurer(bookId: string): Promise<void>;
}

export type ResultatGeste = { erreur?: string; message?: string };

const commandeSchema = z
  .object({ runId: z.string().min(1), geste: z.enum(["pause", "arret", "reprise"]) })
  .strict();
const restaurationSchema = z.object({ bookId: z.string().min(1) }).strict();

export async function commanderUnRunAncien(
  depot: DepotGestes,
  brut: { runId: unknown; geste: unknown },
): Promise<ResultatGeste> {
  const parse = commandeSchema.safeParse(brut);
  if (!parse.success) return { erreur: "La commande n'a pas pu être enregistrée." };
  // La reprise relance une dépense : elle ne passe jamais.
  if (parse.data.geste === "reprise") return refuserEcritureAncienne();
  try {
    const run = await depot.lireRun(parse.data.runId);
    if (run === null) return { erreur: "Cette génération n'existe pas." };
    if (!gestePermis(parse.data.geste, run.status)) {
      return {
        erreur:
          parse.data.geste === "pause"
            ? "Aucune écriture ne tourne sur ce livre : il n'y a rien à mettre en pause. Recharge la page."
            : "L'écriture de ce livre est déjà terminée : il n'y a rien à arrêter. Recharge la page.",
      };
    }
    await depot.poserCommande({
      command: parse.data.geste === "pause" ? "pause-run" : "cancel-run",
      bookId: run.bookId,
      runId: run.id,
    });
  } catch {
    return { erreur: "La commande n'a pas pu être enregistrée. Réessaie dans un instant." };
  }
  return {
    message:
      parse.data.geste === "arret"
        ? "Arrêt demandé. Si une étape est en cours, elle ira à son terme, puis l'écriture s'arrêtera."
        : "Pause demandée. Elle sera prise en compte au prochain passage.",
  };
}

export async function restaurerUnAncienLivre(
  depot: DepotGestes,
  brut: { bookId: unknown },
): Promise<ResultatGeste> {
  const parse = restaurationSchema.safeParse(brut);
  if (!parse.success) return { erreur: "Livre inconnu." };
  try {
    await depot.restaurer(parse.data.bookId);
  } catch {
    return { erreur: "Le livre n'a pas pu être restauré. Réessaie dans un instant." };
  }
  return { message: "Livre restauré." };
}
