/**
 * LES RÉGLAGES DE LA CONSOLE, gardés sur ce PC par `depot-local` (tâche 3.8i, point 2).
 * Serveur seulement. AUCUN champ pour une clé ou un jeton : le schéma est strict.
 * Contrôle de version : un enregistrement fondé sur une version périmée est refusé.
 */
import { z } from "zod";
import { ecrireJson, lireJson, sousVerrou } from "../depot-local";

import { ANCIEN_PAPIER, MAX_AUTEUR_NOM, MAX_EMAIL, PAIEMENTS, PAPIERS } from "./constantes";

export { PAIEMENTS, PAPIERS };

export const reglagesSchema = z
  .object({
    version: z.number().int().nonnegative(),
    auteurId: z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)
      .nullable(),
    auteurNom: z.string().trim().max(MAX_AUTEUR_NOM),
    paiement: z.enum(PAIEMENTS),
    plafondCentimes: z.number().int().min(100).max(100_000_000),
    papier: z
      .string()
      .transform((v) => ANCIEN_PAPIER[v] ?? v)
      .pipe(z.enum(PAPIERS)),
    emailAlerte: z.string().trim().max(MAX_EMAIL).email().or(z.literal("")),
  })
  .strict();

export type Reglages = z.infer<typeof reglagesSchema>;

/** Le dépôt veut un schéma dont l'entrée égale la sortie ; la relecture d'un ancien papier a une entrée plus large. */
const schemaDepot = reglagesSchema as unknown as z.ZodType<Reglages>;

export const REGLAGES_PAR_DEFAUT: Reglages = {
  version: 0,
  auteurId: null,
  auteurNom: "",
  paiement: "credits_api",
  plafondCentimes: 6000,
  papier: "5.5x8.5",
  emailAlerte: "",
};

const DOSSIER = "reglages";
const ID = "console";

export type LectureReglages =
  | { etat: "defaut"; valeur: Reglages }
  | { etat: "ok"; valeur: Reglages }
  | { etat: "abime"; valeur: Reglages };

export async function lireReglages(): Promise<LectureReglages> {
  const r = await lireJson(DOSSIER, ID, schemaDepot);
  if (r.etat === "ok") return { etat: "ok", valeur: r.valeur };
  if (r.etat === "abime") return { etat: "abime", valeur: REGLAGES_PAR_DEFAUT };
  // Fichier présent mais illisible pour le moment : rendre les valeurs de départ ferait
  // écraser les vrais réglages au prochain enregistrement. L'écran dit la panne.
  if (r.etat === "illisible") throw new Error(r.raison);
  return { etat: "defaut", valeur: REGLAGES_PAR_DEFAUT };
}

export type ResultatEnregistrement =
  | { ok: true; valeur: Reglages }
  | { ok: false; code: "conflit"; message: string; actuel: Reglages }
  | { ok: false; code: "invalide"; message: string };

function phrase(issue: z.ZodIssue | undefined): string {
  const champ = issue?.path[0];
  if (champ === "plafondCentimes")
    return "Le plafond doit être un montant entre 1 $ et 1 000 000 $.";
  if (champ === "emailAlerte") return "Cette adresse e-mail n'a pas la bonne forme.";
  if (champ === "papier") return "Choisis un format de papier de la liste.";
  if (champ === "paiement") return "Choisis un mode de paiement de la liste.";
  return "Un des réglages n'est pas valide.";
}

/** Un champ trop long est NOMMÉ, avec son dépassement : jamais le message générique. */
function phraseTropLong(saisie: Omit<Reglages, "version">): string | null {
  const cas: [string, string, number, number][] = [
    ["Le nom saisi", saisie.auteurNom.trim(), 0, MAX_AUTEUR_NOM],
    ["L'adresse e-mail", saisie.emailAlerte.trim(), 0, MAX_EMAIL],
  ];
  for (const [nom, valeur, , max] of cas) {
    if (valeur.length > max)
      return `${nom} fait ${valeur.length} caractères, ${max} au maximum (${valeur.length - max} de trop).`;
  }
  return null;
}

/** `versionConnue` : la version que l'écran a lue. Périmée = refus, texte saisi gardé par l'écran. */
export async function enregistrerReglages(
  saisie: Omit<Reglages, "version"> | Reglages,
  versionConnue: number,
): Promise<ResultatEnregistrement> {
  const { version: _ignoree, ...reste } = saisie as Reglages;
  void _ignoree;
  const trop = phraseTropLong(reste);
  if (trop !== null) return { ok: false, code: "invalide", message: trop };
  return sousVerrou(`${DOSSIER}/${ID}`, async () => {
    const actuel = await lireReglages();
    if (actuel.valeur.version !== versionConnue) {
      return {
        ok: false as const,
        code: "conflit" as const,
        actuel: actuel.valeur,
        message:
          "Les réglages ont changé ailleurs (un autre onglet, peut-être). Ce que tu as saisi est encore à l'écran : choisis de le garder ou de voir l'autre version.",
      };
    }
    const analyse = reglagesSchema.safeParse({ ...reste, version: versionConnue + 1 });
    if (!analyse.success) {
      return {
        ok: false as const,
        code: "invalide" as const,
        message: phrase(analyse.error.issues[0]),
      };
    }
    await ecrireJson(DOSSIER, ID, schemaDepot, analyse.data);
    return { ok: true as const, valeur: analyse.data };
  });
}
