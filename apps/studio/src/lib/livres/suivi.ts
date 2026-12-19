/** Suivi d'un livre : sept lignes, chapitres, contrôles, jauge (CONSOLE.md § 2, etat.ts en-tête). */
import type { EtatLivre } from "@bookforge/shared";
import { formaterDollars } from "../../components/etats";

export type EtatLigne = "a_faire" | "en_cours" | "fait" | "en_panne";
export interface LigneEtape {
  libelle: string;
  etat: EtatLigne;
}

type Etapes = Partial<Record<EtatLivre["etapes"][number]["nom"], EtatLigne>>;

/**
 * Les 7 lignes de la maquette viennent des 7 étapes du contrat (voir l'en-tête de `etat.ts`) :
 * « Début du livre » et « Chapitres » partagent l'étape d'écriture et se distinguent par
 * l'état des chapitres ; « Schémas et couverture » fusionne deux étapes.
 */
export function lignesEtapes(e: EtatLivre): LigneEtape[] {
  const par: Etapes = {};
  for (const x of e.etapes) par[x.nom] = x.etat;
  const etat = (n: keyof Etapes): EtatLigne => par[n] ?? "a_faire";

  const ecriture = etat("ecriture");
  const pret = (numero: number): boolean =>
    e.chapitres.some((c) => c.numero === numero && c.etat === "pret");
  const debutFait = ecriture === "fait" || (pret(0) && pret(1));
  let debut: EtatLigne;
  let chapitres: EtatLigne;
  if (ecriture === "en_panne") {
    debut = debutFait ? "fait" : "en_panne";
    chapitres = debutFait ? "en_panne" : "a_faire";
  } else if (ecriture === "fait") {
    debut = "fait";
    chapitres = "fait";
  } else if (ecriture === "en_cours") {
    debut = debutFait ? "fait" : "en_cours";
    chapitres = debutFait ? "en_cours" : "a_faire";
  } else {
    debut = debutFait ? "fait" : "a_faire";
    chapitres = "a_faire";
  }

  const s = etat("schemas");
  const c = etat("couverture");
  let visuels: EtatLigne;
  if (s === "en_panne" || c === "en_panne") visuels = "en_panne";
  else if (s === "fait" && c === "fait") visuels = "fait";
  else if (s === "a_faire" && c === "a_faire") visuels = "a_faire";
  else visuels = "en_cours";

  return [
    { libelle: "Questionnaire", etat: etat("cadrage") },
    { libelle: "Sommaire", etat: etat("plan") },
    { libelle: "Début du livre", etat: debut },
    { libelle: "Chapitres", etat: chapitres },
    { libelle: "Relecture du livre", etat: etat("relecture") },
    { libelle: "Schémas et couverture", etat: visuels },
    { libelle: "Prêt pour Amazon", etat: etat("fabrication") },
  ];
}

export function resumeChapitres(
  chapitres: EtatLivre["chapitres"],
): Record<EtatLivre["chapitres"][number]["etat"], number> {
  const r = { a_ecrire: 0, en_ecriture: 0, en_relecture: 0, pret: 0, a_revoir: 0 };
  for (const c of chapitres) r[c.etat] += 1;
  return r;
}

export const LIBELLES_CHAPITRE: Record<EtatLivre["chapitres"][number]["etat"], string> = {
  a_ecrire: "À écrire",
  en_ecriture: "En écriture",
  en_relecture: "En relecture",
  pret: "Prêt",
  a_revoir: "À revoir",
};

/** Un contrôle non exécuté est « non fait », jamais « réussi ». */
export function libelleControle(r: "non_fait" | "reussi" | "echoue"): string {
  return r === "non_fait" ? "non fait" : r === "reussi" ? "réussi" : "échoué";
}

export interface Jauge {
  texte: string;
  /** Part du plafond utilisée, entre 0 et 1 ; nulle si le plafond n'est pas fixé. */
  fraction: number | null;
  atteint: boolean;
}

export function jaugeDepense(d: EtatLivre["depense"]): Jauge {
  if (d.plafondCentimes <= 0) {
    return {
      texte: `${formaterDollars(d.totalCentimes)} dépensés, plafond non fixé`,
      fraction: null,
      atteint: false,
    };
  }
  return {
    texte: `${formaterDollars(d.totalCentimes)} sur ${formaterDollars(d.plafondCentimes)}`,
    fraction: Math.min(1, d.totalCentimes / d.plafondCentimes),
    atteint: d.totalCentimes >= d.plafondCentimes,
  };
}
