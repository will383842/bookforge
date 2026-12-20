"use server";
import "server-only";
import { revalidatePath } from "next/cache";
import { listerAuteurs } from "@/lib/auteurs/service";
import { centimesDepuisTexte } from "@/lib/reglages-console/plafond";
import {
  enregistrerReglages,
  PAIEMENTS,
  PAPIERS,
  type Reglages,
} from "@/lib/reglages-console/reglages";

export type RetourEnregistrement =
  | { ok: true; valeur: Reglages }
  | { ok: false; code: "conflit"; message: string; actuel: Reglages }
  | { ok: false; code: "invalide" | "erreur"; message: string };

/** Enregistre les réglages. Le plafond arrive en dollars entiers ou à virgule ; converti en centimes ici. */
export async function enregistrer(formulaire: FormData): Promise<RetourEnregistrement> {
  try {
    const versionConnue = Number(formulaire.get("version"));
    const centimes = centimesDepuisTexte(String(formulaire.get("plafond") ?? ""));
    if (centimes === null) {
      return {
        ok: false,
        code: "invalide",
        message: "Le plafond doit être un montant en dollars, avec au plus deux décimales.",
      };
    }
    const papier = String(formulaire.get("papier") ?? "");
    const paiement = String(formulaire.get("paiement") ?? "");
    if (!(PAPIERS as readonly string[]).includes(papier))
      return { ok: false, code: "invalide", message: "Choisis un format de papier de la liste." };
    if (!(PAIEMENTS as readonly string[]).includes(paiement))
      return { ok: false, code: "invalide", message: "Choisis un mode de paiement de la liste." };
    const auteurId = String(formulaire.get("auteurId") ?? "");
    let auteurNom = String(formulaire.get("auteurNom") ?? "").trim();
    if (auteurId !== "") {
      const { fiches } = await listerAuteurs();
      const f = fiches.find((x) => x.id === auteurId);
      if (f === undefined)
        return {
          ok: false,
          code: "invalide",
          message: "Cet auteur n'existe plus. Choisis-en un autre.",
        };
      auteurNom = f.nom;
    }
    const r = await enregistrerReglages(
      {
        auteurId: auteurId === "" ? null : auteurId,
        auteurNom,
        paiement: paiement as Reglages["paiement"],
        plafondCentimes: centimes,
        papier: papier as Reglages["papier"],
        emailAlerte: String(formulaire.get("emailAlerte") ?? "").trim(),
      },
      versionConnue,
    );
    if (r.ok) revalidatePath("/reglages");
    return r;
  } catch {
    return {
      ok: false,
      code: "erreur",
      message: "L'enregistrement a échoué. Pas enregistré. Ton texte est toujours là : réessaie.",
    };
  }
}
