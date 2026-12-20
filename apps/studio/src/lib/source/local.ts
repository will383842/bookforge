/**
 * Anciens livres : la base locale en LECTURE SEULE (tâche 3.8k, D-178).
 *
 * Rien dans ce fichier n'écrit. Il fait deux choses : lire sans jamais laisser fuir une erreur
 * technique (base éteinte = un message simple, le reste de la console marche), et fournir le
 * refus unique que rendent toutes les anciennes actions d'écriture. Pas de `server-only` ici :
 * la logique est pure et testée par vitest ; l'appelant fournit la lecture.
 */

export const MESSAGE_LECTURE_SEULE =
  "Les anciens livres sont en lecture seule : rien n'est lancé ni modifié depuis cet écran. Pour fabriquer un livre, utilise « Nouveau livre ».";

export const MESSAGE_BASE_ETEINTE =
  "La base des anciens livres ne répond pas. Le reste de la console fonctionne ; tes anciens livres reviendront dès que la base sera rallumée.";

/** Le refus rendu par chaque ancienne action d'écriture. Il ne touche ni base ni file. */
export function refuserEcritureAncienne(): { erreur: string } {
  return { erreur: MESSAGE_LECTURE_SEULE };
}

export type LectureLocale<T> =
  { ok: true; valeur: T; vide: boolean } | { ok: false; code: "base_eteinte"; message: string };

const DELAI_PAR_DEFAUT_MS = 5_000;

/** Lit, ou dit « base éteinte » (échec ou silence au-delà du délai). Jamais l'erreur d'origine. */
export async function lireBaseLocale<T>(
  lire: () => Promise<T>,
  delaiMs: number = DELAI_PAR_DEFAUT_MS,
): Promise<LectureLocale<T>> {
  const eteinte: LectureLocale<T> = {
    ok: false,
    code: "base_eteinte",
    message: MESSAGE_BASE_ETEINTE,
  };
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  try {
    const valeur = await Promise.race([
      lire(),
      new Promise<never>((_, rejeter) => {
        minuteur = setTimeout(() => rejeter(new Error("delai")), delaiMs);
      }),
    ]);
    return { ok: true, valeur, vide: Array.isArray(valeur) && valeur.length === 0 };
  } catch {
    return eteinte;
  } finally {
    if (minuteur !== undefined) clearTimeout(minuteur);
  }
}
