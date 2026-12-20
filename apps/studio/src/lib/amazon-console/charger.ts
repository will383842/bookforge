/**
 * Charge ce dont l'écran Amazon a besoin : le livre, puis la fiche de la langue demandée.
 * La source est reçue en paramètre (deux méthodes de `SourceLivres`) : l'écran réel passe
 * `source()` ; les tests passent un double. Aucun appel direct à GitHub ici.
 */
import type { EtatLivre } from "@bookforge/shared";
import type { CodeErreur, RefContenu, Resultat } from "../source/types";
import { analyserFiche, type FicheLue } from "./fiche";

export interface SourceAmazon {
  lireLivre(livre: string): Promise<Resultat<EtatLivre>>;
  lireTexte(
    livre: string,
    ref: RefContenu,
  ): Promise<Resultat<{ texte: string; empreinte: string }>>;
}

export interface LangueFiche {
  code: string;
  nom: string;
}

/** D'où vient ce qui est affiché : `depuisCache` = GitHub était injoignable, `lueLe` = la plus ancienne lecture. */
export interface Fraicheur {
  depuisCache: boolean;
  lueLe: string;
}

export type ChargementAmazon =
  | { type: "ancien" }
  | { type: "illisible"; code: CodeErreur; message: string }
  | { type: "pas_termine"; etat: EtatLivre }
  | ({ type: "sans_fiche"; etat: EtatLivre; langue: string; langues: LangueFiche[] } & Fraicheur)
  | ({
      type: "fiche_illisible";
      etat: EtatLivre;
      langue: string;
      langues: LangueFiche[];
      code: CodeErreur;
      message: string;
    } & Fraicheur)
  | {
      type: "pret";
      etat: EtatLivre;
      langue: string;
      langues: LangueFiche[];
      fiche: FicheLue;
      lueLe: string;
      depuisCache: boolean;
    };

/** Un livre de la base locale a un identifiant `cuid` ; un livre GitHub, jamais. */
export function estAncienLivre(id: string): boolean {
  return /^c[a-z0-9]{20,30}$/.test(id);
}

export async function chargerAmazon(
  src: SourceAmazon,
  id: string,
  langueDemandee: string | undefined,
): Promise<ChargementAmazon> {
  if (estAncienLivre(id)) return { type: "ancien" };
  const livre = await src.lireLivre(id);
  if (!livre.ok) return { type: "illisible", code: livre.code, message: livre.message };
  const etat = livre.valeur;
  if (etat.etat !== "termine") return { type: "pas_termine", etat };

  // Le français d'abord, puis les langues qui ont déjà une fiche.
  const langues: LangueFiche[] = [
    { code: "fr", nom: "Français" },
    ...etat.langues
      .filter((l) => l.ficheAmazon !== null)
      .map((l) => ({ code: l.code, nom: l.nom })),
  ];
  const langue = langues.find((l) => l.code === langueDemandee)?.code ?? "fr";
  const chemin =
    langue === "fr"
      ? etat.ficheAmazon
      : (etat.langues.find((l) => l.code === langue)?.ficheAmazon ?? null);
  const fraicheurLivre: Fraicheur = { depuisCache: livre.depuisCache, lueLe: livre.lueLe };
  if (chemin === null) return { type: "sans_fiche", etat, langue, langues, ...fraicheurLivre };

  const texte = await src.lireTexte(id, {
    nature: "fiche",
    cle: langue === "fr" ? "amazon" : langue,
  });
  if (!texte.ok) {
    return {
      type: "fiche_illisible",
      etat,
      langue,
      langues,
      code: texte.code,
      message: texte.message,
      ...fraicheurLivre,
    };
  }
  const fiche = analyserFiche(texte.valeur.texte);
  // La plus ancienne des deux lectures : c'est elle qui dit l'âge de ce qu'on voit.
  const fraicheur: Fraicheur =
    !livre.depuisCache && !texte.depuisCache
      ? { depuisCache: false, lueLe: texte.lueLe }
      : {
          depuisCache: true,
          lueLe:
            [livre, texte]
              .filter((r) => r.depuisCache)
              .map((r) => r.lueLe)
              .sort()[0] ?? texte.lueLe,
        };
  if (fiche.champs.length === 0) {
    return { type: "sans_fiche", etat, langue, langues, ...fraicheur };
  }
  return {
    type: "pret",
    etat,
    langue,
    langues,
    fiche,
    ...fraicheur,
  };
}
