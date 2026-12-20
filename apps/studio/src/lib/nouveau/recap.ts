/**
 * Le récapitulatif et l'estimation de coût (tâche 3.8d). PUR : le navigateur l'importe.
 */
import { formaterDollars } from "../../components/etats";
import type { Brouillon, CleEcran } from "./brouillon";
import {
  CLE_STYLE_MODELE,
  FORMATS_PAPIER,
  PAIEMENTS,
  PLACES_AXION,
  TYPES_LIVRE,
} from "./registres";
import { migrerCleStyle, presentationStyle } from "../styles-presentation";

/**
 * Ordre de grandeur de moteur.md : 35 à 70 $ pour un livre de 25 000 mots, marqué [S]
 * (supposé, à mesurer sur le premier livre). Mis à l'échelle de la longueur. C'est une
 * ESTIMATION, affichée comme telle ; le plafond reste le seul garde-fou réel.
 */
const REFERENCE_MOTS = 25_000;
const REFERENCE_MIN_CENTIMES = 3500;
const REFERENCE_MAX_CENTIMES = 7000;

export function estimerCout(mots: number): { minCentimes: number; maxCentimes: number } {
  const facteur = mots / REFERENCE_MOTS;
  return {
    minCentimes: Math.round(REFERENCE_MIN_CENTIMES * facteur),
    maxCentimes: Math.round(REFERENCE_MAX_CENTIMES * facteur),
  };
}

export interface LigneRecap {
  readonly cle: string;
  readonly ecran: CleEcran;
  readonly etiquette: string;
  readonly valeur: string;
}

const NOMBRE = new Intl.NumberFormat("fr-FR");

export function resumeReponses(b: Brouillon): LigneRecap[] {
  const type = TYPES_LIVRE.find((t) => t.cle === b.typeCle);
  const modele = b.styleCle === CLE_STYLE_MODELE;
  const style = presentationStyle(migrerCleStyle(b.styleCle).cle ?? "");
  const place = PLACES_AXION.find((p) => p.cle === b.axion.place);
  const papier = FORMATS_PAPIER.find((f) => f.cle === b.formatPapier);
  const paiement = PAIEMENTS.find((p) => p.cle === b.paiement);
  const histoires = b.histoires.map((h) => h.trim()).filter((h) => h !== "");
  return [
    { cle: "titre", ecran: "titre", etiquette: "Titre", valeur: b.titre },
    {
      cle: "sousTitre",
      ecran: "titre",
      etiquette: "Sous-titre",
      valeur: b.sousTitre.trim() || "aucun",
    },
    { cle: "auteur", ecran: "titre", etiquette: "Auteur", valeur: b.auteurNom },
    { cle: "sujet", ecran: "sujet", etiquette: "Sujet", valeur: b.sujet },
    { cle: "lecteur", ecran: "sujet", etiquette: "Lecteur", valeur: b.lecteur },
    {
      cle: "promesse",
      ecran: "sujet",
      etiquette: "Promesse",
      valeur:
        b.promesse.trim() === "" ? "Non donnée : le sujet servira de promesse." : b.promesse.trim(),
    },
    { cle: "type", ecran: "type", etiquette: "Type", valeur: type?.libelle ?? "à choisir" },
    {
      cle: "style",
      ecran: "style",
      etiquette: "Style",
      valeur: modele
        ? `D'après « ${b.styleModele.titre} », de ${b.styleModele.auteur} (jamais cités dans le livre)`
        : (style?.nom ?? "à choisir"),
    },
    {
      cle: "histoires",
      ecran: "histoires",
      etiquette: "Histoires vraies",
      valeur:
        histoires.length === 0
          ? "Aucune : le livre n'inventera pas de souvenir."
          : `${histoires.length} histoire${histoires.length > 1 ? "s" : ""}`,
    },
    {
      cle: "axion",
      ecran: "axion",
      etiquette: "Axion-IA.com",
      valeur: b.axion.actif
        ? `Oui, ${place?.libelle.toLowerCase() ?? "place à choisir"}`
        : "Non, le livre n'en parle pas.",
    },
    {
      cle: "longueur",
      ecran: "longueur",
      etiquette: "Longueur",
      valeur: `${NOMBRE.format(b.longueur)} mots`,
    },
    {
      cle: "papier",
      ecran: "longueur",
      etiquette: "Papier",
      valeur: papier?.libelle ?? "à choisir",
    },
    {
      cle: "paiement",
      ecran: "paiement",
      etiquette: "Paiement",
      valeur: paiement?.libelle ?? "à choisir",
    },
    {
      cle: "plafond",
      ecran: "paiement",
      etiquette: "Plafond",
      valeur: formaterDollars(b.plafondCentimes),
    },
  ];
}
