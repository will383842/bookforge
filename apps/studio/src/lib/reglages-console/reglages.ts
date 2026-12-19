/**
 * LES RÉGLAGES DE LA CONSOLE, gardés sur ce PC par `depot-local` (tâche 3.8i, point 2).
 * Serveur seulement. AUCUN champ pour une clé ou un jeton : le schéma est strict.
 * Contrôle de version : un enregistrement fondé sur une version périmée est refusé.
 */
import { z } from "zod";
import { ecrireJson, lireJson, sousVerrou } from "../depot-local";

export const PAPIERS = [
  "12,7 x 20,32 cm",
  "13,34 x 20,32 cm",
  "13,97 x 21,59 cm",
  "15,24 x 22,86 cm",
] as const;

export const PAIEMENTS = ["credits_api", "forfait_max"] as const;

export const reglagesSchema = z
  .object({
    version: z.number().int().nonnegative(),
    auteurId: z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)
      .nullable(),
    auteurNom: z.string().trim().max(200),
    paiement: z.enum(PAIEMENTS),
    plafondCentimes: z.number().int().min(100).max(100_000_000),
    papier: z.enum(PAPIERS),
    emailAlerte: z.string().trim().max(200).email().or(z.literal("")),
  })
  .strict();

export type Reglages = z.infer<typeof reglagesSchema>;

export const REGLAGES_PAR_DEFAUT: Reglages = {
  version: 0,
  auteurId: null,
  auteurNom: "",
  paiement: "credits_api",
  plafondCentimes: 6000,
  papier: "13,34 x 20,32 cm",
  emailAlerte: "",
};

const DOSSIER = "reglages";
const ID = "console";

export type LectureReglages =
  | { etat: "defaut"; valeur: Reglages }
  | { etat: "ok"; valeur: Reglages }
  | { etat: "abime"; valeur: Reglages };

export async function lireReglages(): Promise<LectureReglages> {
  const r = await lireJson(DOSSIER, ID, reglagesSchema);
  if (r.etat === "ok") return { etat: "ok", valeur: r.valeur };
  if (r.etat === "abime") return { etat: "abime", valeur: REGLAGES_PAR_DEFAUT };
  return { etat: "defaut", valeur: REGLAGES_PAR_DEFAUT };
}

export type ResultatEnregistrement =
  { ok: true; valeur: Reglages } | { ok: false; code: "conflit" | "invalide"; message: string };

function phrase(issue: z.ZodIssue | undefined): string {
  const champ = issue?.path[0];
  if (champ === "plafondCentimes")
    return "Le plafond doit être un montant entre 1 $ et 1 000 000 $.";
  if (champ === "emailAlerte") return "Cette adresse e-mail n'a pas la bonne forme.";
  if (champ === "papier") return "Choisis un format de papier de la liste.";
  if (champ === "paiement") return "Choisis un mode de paiement de la liste.";
  return "Un des réglages n'est pas valide.";
}

/** `versionConnue` : la version que l'écran a lue. Périmée = refus, texte saisi gardé par l'écran. */
export async function enregistrerReglages(
  saisie: Omit<Reglages, "version"> | Reglages,
  versionConnue: number,
): Promise<ResultatEnregistrement> {
  const { version: _ignoree, ...reste } = saisie as Reglages;
  void _ignoree;
  return sousVerrou(`${DOSSIER}/${ID}`, async () => {
    const actuel = await lireReglages();
    if (actuel.valeur.version !== versionConnue) {
      return {
        ok: false as const,
        code: "conflit" as const,
        message:
          "Les réglages ont changé ailleurs. Recharge la page ; ce que tu as saisi est gardé.",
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
    await ecrireJson(DOSSIER, ID, reglagesSchema, analyse.data);
    return { ok: true as const, valeur: analyse.data };
  });
}
