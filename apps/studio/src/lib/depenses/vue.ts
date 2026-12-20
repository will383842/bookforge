/** Ce que l'écran « Dépenses » montre : pur, donc testé sans navigateur. */
import { calculerDepenses, type ResumeDepenses } from "./agregat";
import { quand } from "./format";
import type { ChargementLivres } from "./livres";

type Charge = Extract<ChargementLivres, { ok: true }>;

export interface VueDepenses {
  resume: ResumeDepenses;
  /** Raison de chaque livre non lu, par identifiant. */
  raisons: Map<string, string>;
  /** Vrai seulement si AUCUN livre n'existe : un livre illisible n'est pas « aucune dépense ». */
  vide: boolean;
}

export function preparerVue(c: Charge): VueDepenses {
  const resume = calculerDepenses(
    c.livres,
    c.nonLus.map((x) => x.livre),
  );
  return {
    resume,
    raisons: new Map(c.nonLus.map((x) => [x.livre, x.raison])),
    vide: resume.parLivre.length === 0 && resume.complet,
  };
}

/** La phrase « donnée ancienne » ; nulle si tout est frais. Coupure et limite sont distinguées. */
export function phraseDonneeAncienne(c: Charge): string | null {
  if (!c.depuisCache && !c.horsLigne && !c.limiteAtteinte) return null;
  const debut = c.horsLigne
    ? "Pas d'internet. "
    : c.limiteAtteinte
      ? "GitHub demande de ralentir (limite atteinte). "
      : "";
  return `${debut}Ces chiffres viennent de la dernière lecture, ${quand(c.lueLe)}.`;
}
