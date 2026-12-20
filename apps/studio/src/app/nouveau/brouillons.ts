"use server";

/**
 * LES ACTIONS de l'assistant « Nouveau livre » (tâche 3.8d). Écritures dans le dépôt local de
 * la console, jamais dans la base, jamais sur GitHub. Chaque entrée est revalidée côté
 * serveur par Zod (`lib/nouveau/depot.ts`).
 */

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { identifiantValide } from "@/lib/depot-local";
import { controlerPourLancer, type ResultatControle } from "@/lib/nouveau/controle";
import type { Brouillon } from "@/lib/nouveau/brouillon";
import {
  creerBrouillonAvecAvis,
  lireBrouillon,
  enregistrerReponses,
  supprimerBrouillon,
  type ResultatEnregistrement,
} from "@/lib/nouveau/depot";

export async function commencerBrouillon(): Promise<void> {
  let id: string;
  let avis: string | null;
  try {
    const r = await creerBrouillonAvecAvis();
    id = r.brouillon.id;
    avis = r.avis;
  } catch {
    redirect("/nouveau?probleme=1");
  }
  revalidatePath("/nouveau");
  redirect(avis === null ? `/nouveau/${id}` : `/nouveau/${id}?reglages=illisibles`);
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

/** Le contrat accepte-t-il la commande « lancer » de CE brouillon, tel qu'il est sur le disque ? */
export async function verifierLancement(id: string): Promise<ResultatControle> {
  if (!identifiantValide(id)) return { ok: false, raison: "Brouillon introuvable." };
  try {
    return await controlerPourLancer(id);
  } catch {
    return { ok: false, raison: "Le contrôle n'a pas pu se faire : réessaie dans un instant." };
  }
}

/** Relit le brouillon sur le disque (« Prendre l'autre version »). Nul si illisible. */
export async function relireBrouillon(id: string): Promise<Brouillon | null> {
  if (!identifiantValide(id)) return null;
  try {
    const b = await lireBrouillon(id);
    return typeof b === "string" ? null : b;
  } catch {
    return null;
  }
}
