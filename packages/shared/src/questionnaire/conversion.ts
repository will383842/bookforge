/**
 * Du questionnaire de l'auteur vers un livre (tâche 4a.1) : règles pures, sans écran.
 *
 * `questionnaireVersLivre` rend les options de lancement et le bref du livre, validés par
 * leurs schémas. Tout nouveau livre reçoit `chaine: "clarte-1"` (options ET bref) ; un
 * livre existant, lui, ne passe jamais par ici et reste sur l'ancienne chaîne.
 */

import { z } from "zod";
import type { BrandLevel } from "../config";
import {
  BRIEF_MODES,
  BRIEF_PLACES_MARQUE,
  briefBiographieSchema,
  briefElementSchema,
  briefHistoireSchema,
  launchBriefSchema,
  LAUNCH_BRIEF_VERSION,
  type LaunchBrief,
} from "../schemas/launch-brief";
import {
  CHAINE_CLARTE_1,
  launchOptionsSchema,
  TARGET_WORDS_MAX,
  TARGET_WORDS_MIN,
  type LaunchOptions,
} from "../schemas/launch";
import { STYLE_CLES, STYLE_D_APRES_UN_LIVRE } from "./styles";
import { TYPE_DE_LIVRE_CLES, typeDeLivre } from "./types-de-livre";

export type PlaceMarque = (typeof BRIEF_PLACES_MARQUE)[number];

/** Livre modèle : titre ET auteur, tous deux obligatoires et non vides. */
const livreModeleSchema = z
  .object({
    titre: z.string().trim().min(1, "Le titre du livre modèle est vide.").max(200),
    auteur: z.string().trim().min(1, "L'auteur du livre modèle est vide.").max(200),
  })
  .strict();

const styleSaisieSchema = z
  .object({
    cle: z.enum(STYLE_CLES, { message: "Choisis un style de la liste." }),
    livreModele: livreModeleSchema.optional(),
  })
  .strict();

/**
 * Texte non vide après rognage et sans NUL. On REFUSE seulement : le texte accepté reste
 * celui de l'auteur, au caractère près.
 */
function texteSansVide(messageVide: string, nom: string) {
  return z
    .string()
    .refine((t) => t.trim().length > 0, messageVide)
    .refine((t) => !t.includes("\u0000"), `${nom} contient un caractère interdit (NUL).`);
}

/** Ce que l'auteur remplit. Le titre est rendu tel quel : jamais rogné ni réécrit. */
export const questionnaireSaisieSchema = z
  .object({
    titre: texteSansVide("Un titre est obligatoire.", "Le titre"),
    sousTitre: texteSansVide("Le sous-titre est vide.", "Le sous-titre").optional(),
    type: z.enum(TYPE_DE_LIVRE_CLES, { message: "Choisis un type de livre de la liste." }),
    style: styleSaisieSchema,
    sujet: launchBriefSchema.shape.sujet,
    lecteur: launchBriefSchema.shape.lecteur,
    promesse: launchBriefSchema.shape.promesse,
    histoires: z.array(briefHistoireSchema).max(30).optional(),
    faits: z.array(briefElementSchema).max(50).optional(),
    mode: z.enum(BRIEF_MODES),
    nomAuteur: launchBriefSchema.shape.nomAuteur,
    biographie: briefBiographieSchema,
    placeMarque: z.enum(BRIEF_PLACES_MARQUE).default("aucune"),
    /** Nombre de mots visé ; absent = défaut des options. */
    targetWords: z.number().int().min(TARGET_WORDS_MIN).max(TARGET_WORDS_MAX).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.style.cle !== STYLE_D_APRES_UN_LIVRE && v.style.livreModele) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["style", "livreModele"],
        message: "Le livre modèle n'est admis que pour le style « D'après un livre ».",
      });
    }
    if (v.style.cle === STYLE_D_APRES_UN_LIVRE && !v.style.livreModele) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["style", "livreModele"],
        message: "« D'après un livre » demande le titre ET l'auteur du livre.",
      });
    }
  });

export type QuestionnaireSaisie = z.input<typeof questionnaireSaisieSchema>;

const MARQUE: Record<PlaceMarque, { brand: BrandLevel; brandMentions?: number }> = {
  aucune: { brand: "aucune" },
  fin: { brand: "mention-discrete", brandMentions: 0 },
  livre: { brand: "livre-de-marque" },
};

/** Rend les options de lancement et le bref d'un NOUVEAU livre. Lève si la saisie est invalide. */
export function questionnaireVersLivre(entree: QuestionnaireSaisie): {
  options: LaunchOptions;
  brief: LaunchBrief;
} {
  const s = questionnaireSaisieSchema.parse(entree);
  const marque = MARQUE[s.placeMarque];

  const options = launchOptionsSchema.parse({
    title: s.titre,
    ...(s.sousTitre !== undefined ? { subtitle: s.sousTitre } : {}),
    mold: typeDeLivre(s.type).moule,
    ...(s.targetWords !== undefined ? { targetWords: s.targetWords } : {}),
    brand: marque.brand,
    ...(marque.brandMentions !== undefined ? { brandMentions: marque.brandMentions } : {}),
    chaine: CHAINE_CLARTE_1,
  });

  const brief = launchBriefSchema.parse({
    version: LAUNCH_BRIEF_VERSION,
    sujet: s.sujet,
    lecteur: s.lecteur,
    promesse: s.promesse,
    style: s.style,
    histoires: s.histoires ?? [],
    faits: s.faits ?? [],
    mode: s.mode,
    nomAuteur: s.nomAuteur,
    biographie: s.biographie,
    chaine: CHAINE_CLARTE_1,
    placeMarque: s.placeMarque,
  });

  return { options, brief };
}

/* ---------------------------------------------------------------- nombre annoncé */

const UNITES = [
  "", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze",
  "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf",
]; // prettier-ignore
const DIZAINES: Record<number, string> = {
  2: "vingt",
  3: "trente",
  4: "quarante",
  5: "cinquante",
  6: "soixante",
};

/** Les nombres en lettres de 3 à 100, avec les variantes `vingt et un` / `vingt-et-un`. */
function nombresEnLettres(): Map<string, number> {
  const m = new Map<string, number>();
  const ajouter = (mot: string, n: number) => m.set(mot, n);
  for (let n = 3; n <= 19; n++) ajouter(UNITES[n]!, n);
  for (let n = 20; n <= 69; n++) {
    const d = DIZAINES[Math.floor(n / 10)]!;
    const u = n % 10;
    ajouter(u === 0 ? d : u === 1 ? `${d}-et-un` : `${d}-${UNITES[u]}`, n);
  }
  for (let n = 70; n <= 79; n++) {
    ajouter(n === 71 ? "soixante-et-onze" : `soixante-${UNITES[n - 60]}`, n);
  }
  ajouter("quatre-vingt", 80);
  ajouter("quatre-vingts", 80);
  for (let n = 81; n <= 89; n++) ajouter(`quatre-vingt-${UNITES[n - 80]}`, n);
  for (let n = 90; n <= 99; n++) ajouter(`quatre-vingt-${UNITES[n - 80]}`, n);
  ajouter("cent", 100);
  return m;
}
const EN_LETTRES = nombresEnLettres();

/**
 * Mots qui, après un nombre, ne désignent PAS une liste de choses : âges, durées, sommes,
 * mesures. « 12 ans », « 30 jours », « 10 000 euros » n'annoncent pas un nombre de chapitres.
 */
const NON_COMPTABLES = new Set([
  "an", "ans", "année", "années", "mois", "semaine", "semaines", "jour", "jours", "heure",
  "heures", "minute", "minutes", "seconde", "secondes", "euro", "euros", "dollar", "dollars",
  "pour", "cent", "pourcent", "kg", "km", "m", "h", "min", "s",
  "million", "millions", "milliard", "milliards", "millier", "milliers", "mille",
  "mètre", "mètres", "metre", "metres", "kilo", "kilos", "kilomètre", "kilomètres",
  "litre", "litres", "degré", "degrés", "lecteur", "lecteurs", "personnes", "pays",
  "%", "€", "$",
]); // prettier-ignore
const PETITS_MOTS = new Set([
  "de", "du", "des", "à", "au", "aux", "a", "en", "et", "ou", "par", "sur", "dans", "avec",
  "la", "le", "les", "l", "d", "un", "une", "qui", "que", "fois",
]); // prettier-ignore

/** Plus petit nombre pris pour une liste : « deux mentors » n'annonce pas un sommaire. */
const NOMBRE_MIN = 3;
const NOMBRE_MAX = 100;

function nomComptable(mot: string | undefined): boolean {
  if (!mot || !/^\p{L}{2,}/u.test(mot)) return false;
  return !NON_COMPTABLES.has(mot) && !PETITS_MOTS.has(mot);
}

/**
 * Le nombre d'éléments annoncé par un titre (« 7 habitudes… », « Sept habitudes… »), ou
 * `null`. Chiffres ou lettres, suivis d'un nom comptable. Ignore les années, les âges
 * (« 12 ans »), les durées, les sommes. Le premier nombre annoncé l'emporte.
 */
export function nombreAnnonce(titre: string): number | null {
  const mots = titre
    .toLowerCase()
    .replace(/[’']/g, " ")
    .match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu);
  if (!mots) return null;

  for (let i = 0; i < mots.length; i++) {
    const mot = mots[i]!;
    if (/^\d+$/.test(mot)) {
      // Pas de zéro initial : « 000 » dans « 10 000 » n'est pas un nombre annoncé.
      if (mot.startsWith("0")) continue;
      const n = Number(mot);
      if (n >= NOMBRE_MIN && n <= NOMBRE_MAX && nomComptable(mots[i + 1])) return n;
      continue;
    }
    for (let longueur = 4; longueur >= 1; longueur--) {
      if (i + longueur > mots.length) continue;
      const n = EN_LETTRES.get(mots.slice(i, i + longueur).join("-"));
      if (n !== undefined && n >= NOMBRE_MIN && nomComptable(mots[i + longueur])) return n;
    }
  }
  return null;
}
