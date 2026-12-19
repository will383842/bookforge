"use server";
import "server-only";
import { listerAuteurs } from "@/lib/auteurs/service";
import {
  enregistrerReglages,
  PAIEMENTS,
  PAPIERS,
  type Reglages,
} from "@/lib/reglages-console/reglages";

export type RetourEnregistrement =
  | { ok: true; version: number }
  | { ok: false; code: "conflit" | "invalide" | "erreur"; message: string };

/** Enregistre les réglages. Le plafond arrive en dollars entiers ou à virgule ; converti en centimes ici. */
export async function enregistrer(formulaire: FormData): Promise<RetourEnregistrement> {
  try {
    const versionConnue = Number(formulaire.get("version"));
    const brut = String(formulaire.get("plafond") ?? "")
      .replace(",", ".")
      .trim();
    const dollars = Number(brut);
    const centimes = Math.round(dollars * 100);
    if (brut === "" || !Number.isFinite(dollars) || Math.abs(dollars * 100 - centimes) > 1e-6) {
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
    return r.ok
      ? { ok: true, version: r.valeur.version }
      : { ok: false, code: r.code, message: r.message };
  } catch {
    return {
      ok: false,
      code: "erreur",
      message: "L'enregistrement a échoué. Ce que tu as saisi est gardé : réessaie.",
    };
  }
}
