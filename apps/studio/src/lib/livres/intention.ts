/**
 * Une intention = un identifiant de commande (règle 9). Pur, testé.
 *
 * - Premier envoi : l'identifiant donné par le serveur sert.
 * - Nouvel essai STRICTEMENT identique après « incertaine » : même identifiant (le moteur
 *   dédoublonne, rien n'est envoyé deux fois).
 * - Contenu changé, ou issue obtenue (envoyée, acceptée, refusée) : nouvel identifiant.
 *   Un identifiant n'est jamais partagé entre deux commandes.
 */
import type { Issue } from "../lecture/issue";
import { estEmpreintePerimee } from "../lecture/issue";
import type { EtatEnvoi } from "./envoi";

export interface Intention {
  /** A-t-on déjà envoyé une commande avec l'identifiant courant ? */
  envoye: boolean;
  /** Clé du contenu envoyé, pour reconnaître un essai identique. */
  cle: string | null;
  /** Le dernier envoi est resté incertain. */
  incertaine: boolean;
}

export const intentionInitiale = (): Intention => ({ envoye: false, cle: null, incertaine: false });

/** Contenu d'une commande sans son identifiant, champs triés : sert à comparer deux essais. */
export function cleContenu(commande: object): string {
  const trier = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(trier);
    if (typeof v === "object" && v !== null) {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .filter(([k]) => k !== "id")
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([k, x]) => [k, trier(x)]),
      );
    }
    return v;
  };
  return JSON.stringify(trier(commande));
}

export function doitChangerIdentifiant(i: Intention, cle: string): boolean {
  if (!i.envoye) return false;
  return !(i.incertaine && i.cle === cle);
}

export function intentionApresEnvoi(
  _: Intention,
  cle: string,
  statut: "envoyee" | "deja_envoyee" | "incertaine" | "refusee",
): Intention {
  return { envoye: true, cle, incertaine: statut === "incertaine" };
}

/** Suivi : première lecture après 5 s, puis toutes les 20 s au plus, 12 lectures au plus. */
export const DELAI_PREMIERE_LECTURE_MS = 5_000;
export const DELAI_SUIVI_MS = 20_000;
export const delaiSuivi = (tentativeFaite: number): number =>
  tentativeFaite === 0 ? DELAI_PREMIERE_LECTURE_MS : DELAI_SUIVI_MS;
export const TENTATIVES_SUIVI_MAX = 12;

export function etatApresIssue(e: EtatEnvoi, issue: Issue): EtatEnvoi {
  if (e.phase !== "en_attente") return e;
  if (issue.statut === "acceptee") return { phase: "acceptee", id: e.id };
  if (issue.statut === "refusee") {
    return estEmpreintePerimee(issue.raison)
      ? { phase: "refusee", raison: issue.raison, perimee: true }
      : { phase: "refusee", raison: issue.raison };
  }
  return e;
}

/** Après une lecture : issue connue, sinon on attend encore ; la borne atteinte, on s'arrête. */
export function etatApresVerification(e: EtatEnvoi, issue: Issue, tentative: number): EtatEnvoi {
  if (e.phase !== "en_attente") return e;
  const suivant = etatApresIssue(e, issue);
  if (suivant !== e) return suivant;
  return tentative >= TENTATIVES_SUIVI_MAX ? { phase: "attente_longue", id: e.id } : e;
}
