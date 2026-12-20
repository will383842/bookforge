/**
 * LE BROUILLON DE L'ASSISTANT « NOUVEAU LIVRE » : ce qui est gardé à chaque réponse, et la
 * vérification de chaque écran (tâche 3.8d).
 *
 * PUR et sans dépendance autre que Zod : le navigateur l'importe pour montrer les erreurs
 * pendant la frappe, le serveur le réimporte pour les refuser une seconde fois.
 *
 * Le brouillon accepte des textes PLUS LONGS que la commande ne le permet : sinon la page
 * jetterait ce que tu as tapé au lieu de te dire de combien tu dépasses. C'est
 * `erreursEcran` qui nomme le dépassement ; le texte saisi n'est jamais coupé ni réécrit.
 */
import { z } from "zod";
// Import relatif : `@bookforge/shared` tire `node:fs` et casse le build du navigateur ;
// `commandes.ts` est pur (même repli que `langues-console/shared-pur.ts`, D-186).
import { LIMITES_LANCER } from "../../../../../packages/shared/src/console/commandes";
import {
  BORNES_LONGUEUR,
  CLE_STYLE_MODELE,
  FORMATS_PAPIER,
  FORMAT_PAPIER_DEFAUT,
  LONGUEUR_DEFAUT,
  PLACES_AXION,
  PLAFOND_DEFAUT_CENTIMES,
  PLAFOND_MIN_CENTIMES,
  TYPES_LIVRE,
} from "./registres";
import { migrerCleStyle, presentationStyle } from "../styles-presentation";

/**
 * Ce que la commande accepte. Les nombres du bref viennent de `LIMITES_LANCER` (une seule
 * source, D-189) ; titre, sous-titre et livre modèle suivent la commande.
 */
export const LIMITES = {
  titre: 200,
  sousTitre: 200,
  auteurNom: LIMITES_LANCER.auteur,
  sujet: LIMITES_LANCER.sujet,
  lecteur: LIMITES_LANCER.lecteur,
  promesse: LIMITES_LANCER.promesse,
  styleModele: 200,
  histoire: LIMITES_LANCER.histoire,
  histoires: LIMITES_LANCER.histoires,
  plafondMax: 100_000_000,
} as const;

/**
 * Ce que le brouillon accepte de LIRE : les anciennes limites, plus larges. Un brouillon écrit
 * avant D-189 doit encore s'ouvrir ; c'est `erreursEcran` qui dit de combien il dépasse.
 */
const LECTURE = {
  auteurNom: 200,
  sujet: 2000,
  lecteur: 2000,
  histoire: 5000,
  histoires: 50,
} as const;

export const ECRANS = [
  { cle: "titre", titre: "Quel est le titre ?" },
  { cle: "sujet", titre: "De quoi parle le livre, et pour qui ?" },
  { cle: "type", titre: "Quel type de livre ?" },
  { cle: "style", titre: "Dans quel style ?" },
  { cle: "histoires", titre: "Des histoires vraies à y mettre ?" },
  { cle: "axion", titre: "Parler d'Axion-IA.com ?" },
  { cle: "longueur", titre: "Quelle longueur, quel papier ?" },
  { cle: "paiement", titre: "Comment tu paies, et jusqu'où ?" },
  { cle: "recap", titre: "Tout est bon ?" },
] as const;
export type CleEcran = (typeof ECRANS)[number]["cle"];

/** Limite large côté brouillon : on garde la saisie, on nomme le dépassement. */
const large = (max: number) => z.string().max(max * 20);

export const brouillonSchema = z
  .object({
    schema: z.literal(1),
    id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/),
    /** Identifiant de la commande « lancer », créé UNE fois avec le brouillon. */
    idCommande: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/),
    version: z.number().int().nonnegative(),
    creeLe: z.string().max(40),
    modifieLe: z.string().max(40),
    etape: z
      .number()
      .int()
      .min(0)
      .max(ECRANS.length - 1),
    titre: large(LIMITES.titre),
    sousTitre: large(LIMITES.sousTitre),
    auteurId: z.string().max(80).nullable(),
    auteurNom: large(LECTURE.auteurNom),
    sujet: large(LECTURE.sujet),
    lecteur: large(LECTURE.lecteur),
    /** Ce que le lecteur saura faire à la fin. Vide = le sujet sert de promesse. */
    promesse: large(LIMITES.promesse).default(""),
    typeCle: z.string().max(80).nullable(),
    styleCle: z.string().max(80).nullable(),
    styleModele: z
      .object({ titre: large(LIMITES.styleModele), auteur: large(LIMITES.styleModele) })
      .strict(),
    histoires: z.array(large(LECTURE.histoire)).max(LECTURE.histoires + 20),
    axion: z.object({ actif: z.boolean(), place: z.string().max(80).nullable() }).strict(),
    longueur: z.number().int().min(0).max(10_000_000),
    formatPapier: z.string().max(40),
    paiement: z.enum(["credits_api", "forfait_max"]),
    plafondCentimes: z
      .number()
      .int()
      .min(0)
      .max(LIMITES.plafondMax * 10),
  })
  .strict();

export type Brouillon = z.output<typeof brouillonSchema>;

/** Les valeurs de départ qu'un réglage peut fixer pour un NOUVEAU brouillon. */
export type DefautsBrouillon = Partial<
  Pick<
    Brouillon,
    "longueur" | "formatPapier" | "paiement" | "plafondCentimes" | "auteurId" | "auteurNom"
  >
>;

/** Un brouillon déjà créé garde sa clé de style d'avant : celles qui ont un équivalent sont remplacées. */
export function migrerBrouillon(b: Brouillon): Brouillon {
  const m = migrerCleStyle(b.styleCle);
  // « À redemander » : la clé reste (rien n'est perdu), l'écran Style le dit.
  return m.aRechoisir || m.cle === b.styleCle ? b : { ...b, styleCle: m.cle };
}

export function brouillonVide(
  id: string,
  maintenant: string,
  idCommande: string,
  defauts: DefautsBrouillon = {},
): Brouillon {
  return {
    schema: 1,
    id,
    idCommande,
    version: 1,
    creeLe: maintenant,
    modifieLe: maintenant,
    etape: 0,
    titre: "",
    sousTitre: "",
    auteurId: defauts.auteurId ?? null,
    auteurNom: defauts.auteurNom ?? "",
    sujet: "",
    lecteur: "",
    promesse: "",
    typeCle: null,
    styleCle: null,
    styleModele: { titre: "", auteur: "" },
    histoires: [],
    axion: { actif: false, place: null },
    longueur: defauts.longueur ?? LONGUEUR_DEFAUT,
    formatPapier: defauts.formatPapier ?? FORMAT_PAPIER_DEFAUT,
    paiement: defauts.paiement ?? "credits_api",
    plafondCentimes: defauts.plafondCentimes ?? PLAFOND_DEFAUT_CENTIMES,
  };
}

/** Le texte trop long, avec son dépassement exact (même mesure que la commande : texte rogné). */
export function messageTropLong(longueur: number, max: number): string {
  return `Ce texte est trop long : ${longueur} caractères, ${longueur - max} de trop (maximum ${max}).`;
}

function verifierTexte(
  erreurs: Record<string, string>,
  cle: string,
  valeur: string,
  max: number,
  obligatoire: boolean,
  manque: string,
): void {
  const n = valeur.trim().length;
  if (n === 0) {
    if (obligatoire) erreurs[cle] = manque;
  } else if (n > max) {
    erreurs[cle] = messageTropLong(n, max);
  }
}

/**
 * Un conseil sous le champ, jamais un blocage et jamais une réécriture : le titre est celui
 * de Will, au caractère près.
 */
export function conseilTitre(titre: string): string | null {
  const t = titre.trim();
  if (t === "") return null;
  if (!/\p{L}/u.test(t)) {
    return "Ce titre ne contient aucune lettre : il risque de ne pas être clair. C'est un conseil, tu peux le garder.";
  }
  if (/\d/.test(t)) {
    return "Ton titre contient un nombre. Si ce nombre doit changer un jour (pages, chiffres, années), le titre deviendra faux. C'est un conseil, tu peux le garder.";
  }
  if ([...t].length < 4) {
    return "Ton titre est très court : il risque de ne pas dire de quoi parle le livre. C'est un conseil, tu peux le garder.";
  }
  return null;
}

/** Les erreurs d'un écran : champ → phrase. Vide = l'écran est bon. */
export function erreursEcran(b: Brouillon, ecran: CleEcran): Record<string, string> {
  const e: Record<string, string> = {};
  switch (ecran) {
    case "titre":
      verifierTexte(e, "titre", b.titre, LIMITES.titre, true, "Donne un titre à ton livre.");
      verifierTexte(e, "sousTitre", b.sousTitre, LIMITES.sousTitre, false, "");
      verifierTexte(
        e,
        "auteurNom",
        b.auteurNom,
        LIMITES.auteurNom,
        true,
        "Choisis ou écris le nom de l'auteur.",
      );
      break;
    case "sujet":
      verifierTexte(
        e,
        "sujet",
        b.sujet,
        LIMITES.sujet,
        true,
        "Dis en quelques phrases de quoi parle le livre.",
      );
      verifierTexte(e, "lecteur", b.lecteur, LIMITES.lecteur, true, "Dis qui va lire ce livre.");
      verifierTexte(e, "promesse", b.promesse, LIMITES.promesse, false, "");
      break;
    case "type":
      if (b.typeCle === null || !TYPES_LIVRE.some((t) => t.cle === b.typeCle)) {
        e.typeCle = "Choisis un type de livre.";
      }
      break;
    case "style":
      if (b.styleCle === null) {
        e.styleCle = "Choisis un style.";
      } else if (b.styleCle === CLE_STYLE_MODELE) {
        verifierTexte(
          e,
          "styleModele.titre",
          b.styleModele.titre,
          LIMITES.styleModele,
          true,
          "Écris le titre du livre qui sert de modèle.",
        );
        verifierTexte(
          e,
          "styleModele.auteur",
          b.styleModele.auteur,
          LIMITES.styleModele,
          true,
          "Écris l'auteur du livre qui sert de modèle.",
        );
      } else if (migrerCleStyle(b.styleCle).aRechoisir) {
        e.styleCle =
          "Le style que tu avais choisi n'existe plus. Choisis-en un autre dans la liste.";
      } else if (presentationStyle(migrerCleStyle(b.styleCle).cle ?? "") === undefined) {
        e.styleCle = "Ce style n'existe pas. Choisis-en un dans la liste.";
      }
      break;
    case "histoires":
      if (b.histoires.length > LIMITES.histoires) {
        e.histoires = `Il y a trop d'histoires : ${b.histoires.length}, le maximum est ${LIMITES.histoires}.`;
      }
      b.histoires.forEach((h, i) => {
        const n = h.trim().length;
        if (n > LIMITES.histoire) e[`histoires.${i}`] = messageTropLong(n, LIMITES.histoire);
      });
      break;
    case "axion":
      if (b.axion.actif && !PLACES_AXION.some((p) => p.cle === b.axion.place)) {
        e.axionPlace =
          b.axion.place === null
            ? "Choisis où parler d'Axion-IA.com."
            : "Choisis où parler d'Axion-IA.com : la place que tu avais choisie n'existe plus.";
      }
      break;
    case "longueur":
      if (
        !Number.isInteger(b.longueur) ||
        b.longueur < BORNES_LONGUEUR.min ||
        b.longueur > BORNES_LONGUEUR.max
      ) {
        e.longueur = `La longueur doit être entre ${BORNES_LONGUEUR.min} et ${BORNES_LONGUEUR.max} mots.`;
      }
      if (!FORMATS_PAPIER.some((f) => f.cle === b.formatPapier)) {
        e.formatPapier = "Choisis une taille de papier dans la liste.";
      }
      break;
    case "paiement":
      if (!Number.isInteger(b.plafondCentimes) || b.plafondCentimes < PLAFOND_MIN_CENTIMES) {
        e.plafondCentimes = "Le plafond doit être d'au moins 1 $, en centimes entiers.";
      } else if (b.plafondCentimes > LIMITES.plafondMax) {
        e.plafondCentimes = "Le plafond ne peut pas dépasser 1 000 000 $.";
      }
      break;
    case "recap":
      break;
  }
  return e;
}

/** Le premier écran qui empêche de lancer, ou nul. */
export function ecranBloquant(b: Brouillon): CleEcran | null {
  for (const { cle } of ECRANS) {
    if (Object.keys(erreursEcran(b, cle)).length > 0) return cle;
  }
  return null;
}
