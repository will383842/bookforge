"use server";

/**
 * LES ACTIONS de l'assistant « Nouveau livre » (tâche 3.8d). Écritures dans le dépôt local de
 * la console, jamais dans la base, jamais sur GitHub. Chaque entrée est revalidée côté
 * serveur par Zod (`lib/nouveau/depot.ts`).
 */

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { identifiantValide } from "@/lib/depot-local";
import {
  creerBrouillon,
  enregistrerReponses,
  supprimerBrouillon,
  type ResultatEnregistrement,
} from "@/lib/nouveau/depot";

export async function commencerBrouillon(): Promise<void> {
  let id: string;
  try {
    id = (await creerBrouillon()).id;
  } catch {
    redirect("/nouveau?probleme=1");
  }
  revalidatePath("/nouveau");
  redirect(`/nouveau/${id}`);
}

export async function sauvegarderReponses(
  id: string,
  versionConnue: number,
  reponses: unknown,
): Promise<ResultatEnregistrement> {
  try {
    const r = await enregistrerReponses(id, versionConnue, reponses);
    return r;
  } catch {
    return {
      ok: false,
      conflit: false,
      erreur: "L'enregistrement a échoué sur le disque. Ton texte est toujours là : réessaie.",
    };
  }
}

export async function supprimerUnBrouillon(id: string): Promise<{ ok: boolean }> {
  if (!identifiantValide(id)) return { ok: false };
  try {
    const ok = await supprimerBrouillon(id);
    revalidatePath("/nouveau");
    return { ok };
  } catch {
    return { ok: false };
  }
}
