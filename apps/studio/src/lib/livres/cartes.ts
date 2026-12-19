/**
 * Mes livres : filtres et cartes (CONSOLE.md § 2). Fonctions pures sur le contrat `etat.json`.
 */
import type { EtatLivre } from "@bookforge/shared";
import { formaterDollars } from "../../components/etats";

export const FILTRES = [
  { cle: "toutes", libelle: "Tous" },
  { cle: "a_toi_de_jouer", libelle: "À toi de jouer" },
  { cle: "en_cours", libelle: "En cours" },
  { cle: "termines", libelle: "Terminés" },
  { cle: "anciens", libelle: "Anciens" },
] as const;
export type CleFiltre = (typeof FILTRES)[number]["cle"];

/**
 * Chaque livre est dans UN seul filtre (hors « Tous »). « En cours » regroupe tout ce qui
 * demande encore du travail du moteur ou de ta décision de reprendre : brouillon, en cours,
 * arrêté, crédits épuisés, plafond atteint, en panne.
 */
function filtreDe(e: EtatLivre): Exclude<CleFiltre, "toutes"> {
  switch (e.etat) {
    case "a_toi_de_jouer":
      return "a_toi_de_jouer";
    case "termine":
      return "termines";
    case "ancien":
      return "anciens";
    default:
      return "en_cours";
  }
}

export function filtrerLivres(livres: readonly EtatLivre[], filtre: CleFiltre): EtatLivre[] {
  return filtre === "toutes" ? [...livres] : livres.filter((l) => filtreDe(l) === filtre);
}

export function compterParFiltre(livres: readonly EtatLivre[]): Record<CleFiltre, number> {
  const comptes: Record<CleFiltre, number> = {
    toutes: livres.length,
    a_toi_de_jouer: 0,
    en_cours: 0,
    termines: 0,
    anciens: 0,
  };
  for (const l of livres) comptes[filtreDe(l)] += 1;
  return comptes;
}

export function filtreValide(valeur: string | undefined): CleFiltre {
  return FILTRES.find((f) => f.cle === valeur)?.cle ?? "toutes";
}

export interface CarteResume {
  id: string;
  titre: string;
  etat: EtatLivre["etat"];
  phrase: string;
  depense: string;
  langues: { code: string; nom: string }[];
  peutAjouterLangue: boolean;
  href: `/livre/${string}/suivi` | `/livre/${string}/accord`;
  misAJourLe: string;
}

export function resumerCarte(e: EtatLivre): CarteResume {
  const d = e.depense;
  const depense =
    e.etat === "brouillon"
      ? "Pas encore lancé"
      : d.plafondCentimes > 0
        ? `${formaterDollars(d.totalCentimes)} sur ${formaterDollars(d.plafondCentimes)}`
        : `${formaterDollars(d.totalCentimes)} dépensés`;
  const langues: { code: string; nom: string }[] =
    e.etat === "termine"
      ? [
          { code: "fr", nom: "français" },
          ...e.langues.filter((l) => l.etat === "prete").map((l) => ({ code: l.code, nom: l.nom })),
        ]
      : [];
  return {
    id: e.id,
    titre: e.titre,
    etat: e.etat,
    phrase: e.phraseEtat,
    depense,
    langues,
    peutAjouterLangue: e.etat === "termine",
    href: e.etat === "a_toi_de_jouer" ? `/livre/${e.id}/accord` : `/livre/${e.id}/suivi`,
    misAJourLe: e.misAJourLe,
  };
}
