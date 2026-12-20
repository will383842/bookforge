/**
 * Le RELAIS (PR 48, point 8) : relancer `livre.yml` avec le passage suivant. La commande voyage par
 * l'ENTRÉE STANDARD de `gh workflow run --json` (jamais en argument, jamais dans l'environnement).
 * Trois essais ; en cas d'échec, un CODE seul : jamais le message de `gh` (il peut citer un jeton).
 */
export const ESSAIS_RELAIS = 3;
export const CODE_RELAIS_IMPOSSIBLE = "relais_impossible";
export const MESSAGE_RELAIS_IMPOSSIBLE =
  "Le relais n'a pas pu partir : le livre reste reprenable, relance « reprendre » depuis la console.";

export async function envoyerRelais(options: {
  commande: string;
  passage: number;
  /** Lance `gh workflow run livre.yml --ref … --json` avec ce JSON sur l'entrée standard. */
  executer: (stdin: string) => Promise<void>;
  attendre?: (ms: number) => Promise<void>;
}): Promise<{ ok: true } | { ok: false; code: typeof CODE_RELAIS_IMPOSSIBLE }> {
  // `gh workflow run --json` attend un objet PLAT de textes (une clé par entrée du workflow).
  const corps = JSON.stringify({ commande: options.commande, passage: String(options.passage) });
  const attendre = options.attendre ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  for (let essai = 1; essai <= ESSAIS_RELAIS; essai += 1) {
    try {
      await options.executer(corps);
      return { ok: true };
    } catch {
      if (essai < ESSAIS_RELAIS) await attendre(5_000 * essai);
    }
  }
  return { ok: false, code: CODE_RELAIS_IMPOSSIBLE };
}
