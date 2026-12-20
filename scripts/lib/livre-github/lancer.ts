/**
 * `briefDepuisLancer` : transforme la commande `lancer` de la console en bref 2.1 (tâche 3.3-a).
 *
 * Règle d'or : on ne tronque JAMAIS. Tout écart entre ce que la console accepte et ce que le
 * bref accepte devient un refus clair, en français, qui NOMME le champ fautif mais ne recopie
 * pas le texte de l'auteur (les messages finissent dans des journaux).
 * Les schémas partagés ne sont pas modifiés.
 */
import type { BRIEF_ORIGINES, BRIEF_PLACES_MARQUE } from "@bookforge/shared";
import {
  LIMITES_LANCER,
  MOLD_KEYS,
  TYPES_DE_LIVRE,
  commandeSchema,
  placeMarqueDeLancer,
  launchBriefSchema,
  type Commande,
  type LaunchBrief,
} from "@bookforge/shared";
import { TRIM_FORMAT_IDS } from "@bookforge/fabrication";
import { PLAFOND_DEFAUT_CENTIMES, centimesVersUsd, normaliser } from "./commun";

/** Limites : celles du bref, lues à la source (`LIMITES_LANCER`), jamais recopiées (D-189). */
const MAX_HISTOIRE = LIMITES_LANCER.histoire;
const MAX_HISTOIRES = LIMITES_LANCER.histoires;
const MAX_SUJET_LECTEUR = LIMITES_LANCER.sujet;
const MAX_PROMESSE = LIMITES_LANCER.promesse;
const MAX_AUTEUR = LIMITES_LANCER.auteur;
const MAX_STYLE = LIMITES_LANCER.style;
const MAX_BIOGRAPHIE = 4000;
/** Formats papier connus (docs/04 `trimFormat`). */
const FORMATS_PAPIER: readonly string[] = TRIM_FORMAT_IDS;

/** Même correspondance que `questionnaireVersLivre` (un test les compare). */
const MARQUE: Record<
  (typeof BRIEF_PLACES_MARQUE)[number],
  Pick<OptionsLancement, "brand" | "brandMentions">
> = {
  aucune: { brand: "aucune" },
  fin: { brand: "mention-discrete", brandMentions: 0 },
  livre: { brand: "livre-de-marque" },
};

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
  /** Le type choisi à l'écran de lancement (enregistré dans `Book.bookType`). */
  typeEcran: string;
  longueurVisee: number;
  formatPapier: string;
  paiement: "api" | "forfait";
  /** Marque, selon la place choisie (aucune, fin, livre). */
  brand: "mention-discrete" | "livre-de-marque" | "aucune";
  /** Nombre de mentions : 0 pour « à la fin » seulement (comme le questionnaire). */
  brandMentions?: number;
  /** Plafond en dollars, deux décimales, prêt pour Decimal(12,2). */
  plafondUsd: string;
  plafondCentimes: number;
}

export type ResultatLancer =
  | { ok: true; brief: LaunchBrief; options: OptionsLancement; avis: string[] }
  | { ok: false; erreurs: string[] };

const taille = (v: unknown): number => (typeof v === "string" ? v.length : 0);

/**
 * Refus nommés des textes trop longs : dits AVANT le schéma, pour que l'auteur sache de
 * combien il dépasse et où (le message ne recopie jamais le texte).
 */
function erreursLongueurs(brut: Record<string, unknown>): string[] {
  const erreurs: string[] = [];
  const trop = (nom: string, valeur: unknown, max: number, conseil: string, article = "Le") => {
    const n = taille(valeur);
    if (n > max) {
      erreurs.push(
        `${article} ${nom} est trop ${article === "La" ? "longue" : "long"} (${n} caractères, ${max} au plus) : ${conseil}`,
      );
    }
  };
  trop("nom d'auteur", brut.auteur, MAX_AUTEUR, "raccourcis-le.");
  trop("style", brut.style, MAX_STYLE, "choisis-en un autre.");
  trop("sujet", brut.sujet, MAX_SUJET_LECTEUR, "raccourcis-le.");
  trop("lecteur", brut.lecteur, MAX_SUJET_LECTEUR, "raccourcis-le.");
  trop("promesse", brut.promesse, MAX_PROMESSE, "raccourcis-la.", "La");
  if (Array.isArray(brut.histoires)) {
    if (brut.histoires.length > MAX_HISTOIRES) {
      erreurs.push(
        `Il y a ${brut.histoires.length} histoires, et le livre en accepte ${MAX_HISTOIRES} au plus : retires-en.`,
      );
    }
    brut.histoires.forEach((h: unknown, i: number) => {
      const n = taille(h);
      if (n > MAX_HISTOIRE) {
        erreurs.push(
          `L'histoire n° ${i + 1} est trop longue (${n} caractères, 2 000 au plus) : raccourcis-la.`,
        );
      }
    });
  }
  return erreurs;
}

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
  const normalisee = normaliser(avecDefaut);
  const trops = erreursLongueurs(normalisee as Record<string, unknown>);
  if (trops.length > 0) return { ok: false, erreurs: trops };
  const lue = commandeSchema.safeParse(normalisee);
  if (!lue.success) {
    // Le chemin du champ suffit : le message de zod peut citer une valeur.
    const champs = [...new Set(lue.error.issues.map((i) => i.path.join(".") || "demande"))];
    const erreurs = [`La demande de lancement est invalide (champs : ${champs.join(", ")}).`];
    // Les deux réponses se contredisent : on le dit, ce n'est pas un texte de l'auteur.
    if (lue.error.issues.some((i) => i.path[0] === "placeMarque" && i.code === "custom")) {
      erreurs.push(
        "La place d'Axion-IA.com et la case « parler d'Axion-IA.com » se contredisent : garde-en une seule.",
      );
    }
    return { ok: false, erreurs };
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
  // L'assistant envoie l'un de ses six types ; le moteur travaille sur le moule du type.
  const moule =
    TYPES_DE_LIVRE.find((t) => t.cle === c.typeLivre)?.moule ??
    (MOLD_KEYS as readonly string[]).find((m) => m === c.typeLivre);
  if (moule === undefined) {
    erreurs.push("Le type de livre n'est pas dans la liste : choisis-en un.");
  }
  if (!FORMATS_PAPIER.includes(c.formatPapier)) {
    erreurs.push(`Le format papier n'est pas dans la liste (${FORMATS_PAPIER.join(", ")}).`);
  }
  if (bioTexte.length > MAX_BIOGRAPHIE) {
    erreurs.push(
      `La biographie de la fiche est trop longue (${bioTexte.length} caractères, 4 000 au plus) : raccourcis-la dans la fiche d'auteur.`,
    );
  }
  if (erreurs.length > 0) return { ok: false, erreurs };

  // Promesse donnée : telle quelle, sans avis. Sinon le bref exige quand même une promesse :
  // on reprend le sujet, et on le dit.
  if (c.promesse === undefined) {
    avis.push("Aucune promesse n'a été donnée : le sujet sert de promesse au départ.");
  }
  const place = placeMarqueDeLancer(c);

  const candidat = {
    version: 1 as const,
    sujet: c.sujet,
    lecteur: c.lecteur,
    promesse: c.promesse ?? c.sujet,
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
    placeMarque: place,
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
      typeLivre: moule ?? c.typeLivre,
      typeEcran: c.typeLivre,
      longueurVisee: c.longueurVisee,
      formatPapier: c.formatPapier,
      paiement: MODE_DEPUIS_PAIEMENT[c.paiement],
      ...MARQUE[place],
      plafondUsd: centimesVersUsd(c.plafondCentimes),
      plafondCentimes: c.plafondCentimes,
    },
    avis,
  };
}
