/**
 * `briefDepuisLancer` : transforme la commande `lancer` de la console en bref 2.1 (tâche 3.3-a).
 *
 * Règle d'or : on ne tronque JAMAIS. Tout écart entre ce que la console accepte et ce que le
 * bref accepte devient un refus clair, en français, qui NOMME le champ fautif mais ne recopie
 * pas le texte de l'auteur (les messages finissent dans des journaux).
 * Les schémas partagés ne sont pas modifiés.
 */
import type { BRIEF_ORIGINES } from "@bookforge/shared";
import {
  MOLD_KEYS,
  commandeSchema,
  launchBriefSchema,
  type Commande,
  type LaunchBrief,
} from "@bookforge/shared";
import { TRIM_FORMAT_IDS } from "@bookforge/fabrication";
import { PLAFOND_DEFAUT_CENTIMES, centimesVersUsd, normaliser } from "./commun";

/** Limites du bref 2.1 (`launch-brief.ts`), plus petites que celles de la commande. */
const MAX_HISTOIRE = 2000;
const MAX_HISTOIRES = 30;
const MAX_SUJET_LECTEUR = 500;
const MAX_AUTEUR = 120;
const MAX_STYLE = 80;
const MAX_BIOGRAPHIE = 4000;
/** Formats papier connus (docs/04 `trimFormat`). */
const FORMATS_PAPIER: readonly string[] = TRIM_FORMAT_IDS;

const MODE_DEPUIS_PAIEMENT = { credits_api: "api", forfait_max: "forfait" } as const;
const ORIGINE_AUTEUR: (typeof BRIEF_ORIGINES)[number] = "auteur";

export type CommandeLancer = Extract<Commande, { type: "lancer" }>;

/** Ce que la console ne porte pas : la biographie de la fiche d'auteur, copiée au lancement. */
export interface ContexteLancer {
  biographie: { texte: string; versionFiche: number | string };
}

export interface OptionsLancement {
  titre: string;
  sousTitre: string | null;
  typeLivre: string;
  longueurVisee: number;
  formatPapier: string;
  paiement: "api" | "forfait";
  /** Marque : `mention-discrete` si l'auteur l'a demandé, sinon `aucune`. */
  brand: "mention-discrete" | "aucune";
  /** Plafond en dollars, deux décimales, prêt pour Decimal(12,2). */
  plafondUsd: string;
  plafondCentimes: number;
}

export type ResultatLancer =
  | { ok: true; brief: LaunchBrief; options: OptionsLancement; avis: string[] }
  | { ok: false; erreurs: string[] };

/** Lit une commande `lancer` (plafond par défaut compris). Ne lève jamais. */
export function lireLancer(
  inconnu: unknown,
): { ok: true; commande: CommandeLancer } | { ok: false; erreurs: string[] } {
  if (inconnu === null || typeof inconnu !== "object" || Array.isArray(inconnu)) {
    return { ok: false, erreurs: ["La demande de lancement est illisible."] };
  }
  const brut = inconnu as Record<string, unknown>;
  if (brut.type !== "lancer") {
    return { ok: false, erreurs: ["Ce n'est pas une demande de lancement."] };
  }
  const avecDefaut = { ...brut, plafondCentimes: brut.plafondCentimes ?? PLAFOND_DEFAUT_CENTIMES };
  // Texte normalisé UNE seule fois, ici : le bref, les options et l'empreinte partent du même texte.
  const lue = commandeSchema.safeParse(normaliser(avecDefaut));
  if (!lue.success) {
    // Le chemin du champ suffit : le message de zod peut citer une valeur.
    const champs = [...new Set(lue.error.issues.map((i) => i.path.join(".") || "demande"))];
    return {
      ok: false,
      erreurs: [`La demande de lancement est invalide (champs : ${champs.join(", ")}).`],
    };
  }
  if (lue.data.type !== "lancer") {
    return { ok: false, erreurs: ["Ce n'est pas une demande de lancement."] };
  }
  return { ok: true, commande: lue.data };
}

export function briefDepuisLancer(inconnu: unknown, contexte: ContexteLancer): ResultatLancer {
  const lue = lireLancer(inconnu);
  if (!lue.ok) return lue;
  const c = lue.commande;
  const bioTexte = contexte.biographie.texte.normalize("NFC");
  const erreurs: string[] = [];
  const avis: string[] = [];

  if (c.plafondCentimes === 0) {
    erreurs.push("Le plafond de dépense ne peut pas être de 0 $ : choisis un montant.");
  }
  if (c.titre.includes("\u0000")) {
    erreurs.push("Le titre contient un caractère nul (NUL) : retire-le.");
  }
  if (c.sousTitre?.includes("\u0000")) {
    erreurs.push("Le sous-titre contient un caractère nul (NUL) : retire-le.");
  }
  if (!(MOLD_KEYS as readonly string[]).includes(c.typeLivre)) {
    erreurs.push("Le type de livre n'est pas dans la liste : choisis-en un.");
  }
  if (!FORMATS_PAPIER.includes(c.formatPapier)) {
    erreurs.push(`Le format papier n'est pas dans la liste (${FORMATS_PAPIER.join(", ")}).`);
  }
  if (c.auteur.length > MAX_AUTEUR) {
    erreurs.push(
      `Le nom d'auteur est trop long (${c.auteur.length} caractères, ${MAX_AUTEUR} au plus) : raccourcis-le.`,
    );
  }
  if (c.style.length > MAX_STYLE) {
    erreurs.push(
      `Le style est trop long (${c.style.length} caractères, ${MAX_STYLE} au plus) : choisis-en un autre.`,
    );
  }
  if (bioTexte.length > MAX_BIOGRAPHIE) {
    erreurs.push(
      `La biographie de la fiche est trop longue (${bioTexte.length} caractères, 4 000 au plus) : raccourcis-la dans la fiche d'auteur.`,
    );
  }
  if (c.sujet.length > MAX_SUJET_LECTEUR) {
    erreurs.push(
      `Le sujet est trop long (${c.sujet.length} caractères, ${MAX_SUJET_LECTEUR} au plus) : raccourcis-le.`,
    );
  }
  if (c.lecteur.length > MAX_SUJET_LECTEUR) {
    erreurs.push(
      `Le lecteur est trop long (${c.lecteur.length} caractères, ${MAX_SUJET_LECTEUR} au plus) : raccourcis-le.`,
    );
  }
  if (c.histoires.length > MAX_HISTOIRES) {
    erreurs.push(
      `Il y a ${c.histoires.length} histoires, et le livre en accepte ${MAX_HISTOIRES} au plus : retires-en.`,
    );
  }
  c.histoires.forEach((h, i) => {
    if (h.length > MAX_HISTOIRE) {
      erreurs.push(
        `L'histoire n° ${i + 1} est trop longue (${h.length} caractères, 2 000 au plus) : raccourcis-la.`,
      );
    }
  });
  if (erreurs.length > 0) return { ok: false, erreurs };

  // Le bref exige une promesse que la commande n'a pas : on reprend le sujet, et on le dit.
  avis.push("Aucune promesse n'a été donnée : le sujet sert de promesse au départ.");

  const candidat = {
    version: 1 as const,
    sujet: c.sujet,
    lecteur: c.lecteur,
    promesse: c.sujet,
    style: {
      cle: c.style,
      ...(c.styleModele
        ? { livreModele: { titre: c.styleModele.titre, auteur: c.styleModele.auteur } }
        : {}),
    },
    histoires: c.histoires.map((texte) => ({ texte, origine: ORIGINE_AUTEUR })),
    faits: [],
    mode: MODE_DEPUIS_PAIEMENT[c.paiement],
    nomAuteur: c.auteur,
    biographie: {
      texte: bioTexte,
      versionFiche: String(contexte.biographie.versionFiche),
    },
  };
  const verifie = launchBriefSchema.safeParse(candidat);
  if (!verifie.success) {
    const champs = [...new Set(verifie.error.issues.map((i) => i.path.join(".") || "bref"))];
    return {
      ok: false,
      erreurs: [`Le bref du livre est invalide (champs : ${champs.join(", ")}).`],
    };
  }

  return {
    ok: true,
    brief: verifie.data,
    options: {
      titre: c.titre,
      sousTitre: c.sousTitre,
      typeLivre: c.typeLivre,
      longueurVisee: c.longueurVisee,
      formatPapier: c.formatPapier,
      paiement: MODE_DEPUIS_PAIEMENT[c.paiement],
      brand: c.mentionAxionIa ? "mention-discrete" : "aucune",
      plafondUsd: centimesVersUsd(c.plafondCentimes),
      plafondCentimes: c.plafondCentimes,
    },
    avis,
  };
}
