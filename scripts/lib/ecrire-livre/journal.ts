/**
 * JOURNAUX PAR LISTE BLANCHE (PR 48, point 9). Le journal d'un passage est lisible par quiconque
 * peut lire le run GitHub : seuls passent les identifiants, clés d'étape, statuts, compteurs et
 * codes. JAMAIS un message d'erreur brut (Prisma, zod, modèle) ni `pausedReason`.
 */
import type { createLogger } from "@bookforge/shared";

type Logger = ReturnType<typeof createLogger>;

const CLES_AUTORISEES = new Set([
  "runId",
  "bookId",
  "livre",
  "commandId",
  "stepKey",
  "step",
  "status",
  "statut",
  "tour",
  "attempt",
  "attempts",
  "executed",
  "reused",
  "retried",
  "count",
  "reprises",
  "motif",
  "motifGarde",
  "code",
  "component",
]);
const VALEUR_SURE = /^[A-Za-z0-9_:.[\]-]{1,120}$/;

/** Ne garde que les clés autorisées, et des valeurs inoffensives (nombre, booléen, jeton court). */
export function filtrerObjet(objet: unknown): Record<string, string | number | boolean> {
  const sortie: Record<string, string | number | boolean> = {};
  if (objet === null || typeof objet !== "object") return sortie;
  if (objet instanceof Error) {
    const code = (objet as { code?: unknown }).code;
    if (typeof code === "string" && VALEUR_SURE.test(code)) sortie["code"] = code;
    return sortie;
  }
  for (const [cle, valeur] of Object.entries(objet as Record<string, unknown>)) {
    if (!CLES_AUTORISEES.has(cle)) continue;
    if (typeof valeur === "number" || typeof valeur === "boolean") sortie[cle] = valeur;
    else if (typeof valeur === "string" && VALEUR_SURE.test(valeur)) sortie[cle] = valeur;
  }
  return sortie;
}

type Methode = "trace" | "debug" | "info" | "warn" | "error" | "fatal";

/**
 * Un journal qui n'écrit que la liste blanche. Le texte du message est celui du code appelant :
 * seul un objet de contexte peut porter une erreur, et il est filtré ici.
 */
export function journalFiltre(base: Pick<Logger, Methode>): Logger {
  const methode =
    (nom: Methode) =>
    (premier?: unknown, ...reste: unknown[]): void => {
      const texte =
        typeof premier === "string" ? premier : reste.find((r) => typeof r === "string");
      const contexte = typeof premier === "string" ? {} : filtrerObjet(premier);
      (base[nom] as (o: object, m?: string) => void)(contexte, texte as string | undefined);
    };
  const filtre: Record<string, unknown> = {};
  for (const nom of ["trace", "debug", "info", "warn", "error", "fatal"] as Methode[]) {
    filtre[nom] = methode(nom);
  }
  filtre["child"] = () => filtre;
  // L'interface `Logger` de pino est vaste ; le pilote n'en appelle que ces méthodes (vérifié par
  // le test de ce module et par `tsc` sur les appelants).
  return filtre as unknown as Logger;
}
