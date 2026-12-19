"use server";

/**
 * LES ACTIONS de la page « Auteurs » (tâche 3.8m). Écritures dans le dépôt local de la
 * console, jamais dans la base. Chaque entrée est revalidée côté serveur par Zod.
 */

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { reprendreAnciennesFiches, type BilanReprise } from "@/lib/auteurs/anciennes";
import type { SaisieAuteur } from "@/lib/auteurs/fiche";
import {
  archiverAuteur,
  creerAuteur,
  definirPhoto,
  enregistrerAuteur,
  retirerPhoto,
  validerRelecture,
  type ResultatEnregistrement,
} from "@/lib/auteurs/service";
import { identifiantValide } from "@/lib/depot-local";

export type EtatCreation = { erreur?: string };

export async function creerNouvelAuteur(
  _precedent: EtatCreation | undefined,
  donnees: FormData,
): Promise<EtatCreation> {
  const nom = donnees.get("nom");
  const r = await creerAuteur({ nom: typeof nom === "string" ? nom : "" });
  if (!r.ok) return { erreur: r.erreur };
  revalidatePath("/auteurs");
  redirect(`/auteurs/${r.valeur.id}`);
}

export async function enregistrerFiche(
  id: string,
  versionConnue: number,
  saisie: SaisieAuteur,
  forcer: boolean,
): Promise<ResultatEnregistrement> {
  if (!identifiantValide(id)) return { ok: false, conflit: false, erreur: "Fiche introuvable." };
  try {
    const r = await enregistrerAuteur(id, versionConnue, saisie, forcer === true);
    if (r.ok && r.change) revalidatePath("/auteurs");
    return r;
  } catch {
    return {
      ok: false,
      conflit: false,
      erreur: "L'enregistrement a échoué sur le disque. Ton texte est toujours là : réessaie.",
    };
  }
}

export type ResultatSimple =
  { ok: true; version: number; photo: boolean; archive: boolean } | { ok: false; erreur: string };

export async function archiverFiche(id: string, archive: boolean): Promise<ResultatSimple> {
  if (!identifiantValide(id)) return { ok: false, erreur: "Fiche introuvable." };
  try {
    const r = await archiverAuteur(id, archive === true);
    if (!r.ok) return { ok: false, erreur: r.erreur };
    revalidatePath("/auteurs");
    return {
      ok: true,
      version: r.valeur.version,
      photo: r.valeur.photo !== null,
      archive: r.valeur.archive,
    };
  } catch {
    return { ok: false, erreur: "L'archivage a échoué sur le disque. Réessaie." };
  }
}

export async function ajouterPhoto(id: string, donnees: FormData): Promise<ResultatSimple> {
  if (!identifiantValide(id)) return { ok: false, erreur: "Fiche introuvable." };
  const fichier = donnees.get("fichier");
  if (!(fichier instanceof File) || fichier.size === 0) {
    return { ok: false, erreur: "Choisis une photo (JPEG ou PNG)." };
  }
  if (fichier.size > 10 * 1024 * 1024) return { ok: false, erreur: "La photo dépasse 10 Mo." };
  try {
    const octets = new Uint8Array(await fichier.arrayBuffer());
    const r = await definirPhoto(id, octets, donnees.get("confirmee") === "oui");
    if (!r.ok) return { ok: false, erreur: r.erreur };
    revalidatePath("/auteurs");
    return { ok: true, version: r.valeur.version, photo: true, archive: r.valeur.archive };
  } catch {
    return { ok: false, erreur: "La photo n'a pas pu être enregistrée sur le disque. Réessaie." };
  }
}

export async function enleverPhoto(id: string): Promise<ResultatSimple> {
  if (!identifiantValide(id)) return { ok: false, erreur: "Fiche introuvable." };
  try {
    const r = await retirerPhoto(id);
    if (!r.ok) return { ok: false, erreur: r.erreur };
    revalidatePath("/auteurs");
    return { ok: true, version: r.valeur.version, photo: false, archive: r.valeur.archive };
  } catch {
    return { ok: false, erreur: "La photo n'a pas pu être retirée. Réessaie." };
  }
}

export async function reprendreFiches(): Promise<BilanReprise> {
  try {
    const bilan = await reprendreAnciennesFiches();
    if (bilan.reprises > 0) revalidatePath("/auteurs");
    return bilan;
  } catch {
    return {
      message: "La reprise a échoué. Rien n'a été modifié ; tu peux réessayer.",
      reprises: 0,
    };
  }
}

export async function validerBiographie(id: string): Promise<ResultatSimple> {
  if (!identifiantValide(id)) return { ok: false, erreur: "Fiche introuvable." };
  try {
    const r = await validerRelecture(id);
    if (!r.ok) return { ok: false, erreur: r.erreur };
    revalidatePath("/auteurs");
    return {
      ok: true,
      version: r.valeur.version,
      photo: r.valeur.photo !== null,
      archive: r.valeur.archive,
    };
  } catch {
    return { ok: false, erreur: "La validation a échoué sur le disque. Réessaie." };
  }
}
