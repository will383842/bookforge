/**
 * LOGIQUE PURE du suivi d'une demande de langue (tâche 3.8j, règles 7, 9 et 11).
 *
 * - Un identifiant par intention, oublié quand l'issue est connue (règle 9).
 * - L'issue d'une commande se lit dans `commandesTraitees` avec la logique de 8f
 *   (`lib/lecture/issue.ts`), jamais une seconde logique (règle 7).
 * - Une donnée ancienne s'affiche avec sa date complète (règle 11).
 */

import { issueCommande } from "../lecture/issue";

/** Où en est un envoi, du point de vue de l'écran. */
export type EnvoiLangue =
  | { etat: "repos" }
  | { etat: "envoi" }
  | { etat: "attente"; id: string; incertaine: boolean }
  | { etat: "acceptee" }
  | { etat: "refuse"; raison: string };

/** Un identifiant `cmd-<uuid>` par intention ; le double clic et le nouvel essai le réutilisent. */
export class Intentions {
  private readonly ids = new Map<string, string>();
  constructor(private readonly fabrique: () => string = () => `cmd-${crypto.randomUUID()}`) {}

  idPour(cle: string): string {
    let id = this.ids.get(cle);
    if (id === undefined) {
      id = this.fabrique();
      this.ids.set(cle, id);
    }
    return id;
  }

  /** À appeler quand l'issue est définitive (acceptée ou refusée) : la prochaine demande aura son propre identifiant. */
  oublier(cle: string): void {
    this.ids.delete(cle);
  }
}

/** Relit l'issue d'une commande en attente dans l'état publié du livre. */
export function resoudreEnvoi(
  envoi: EnvoiLangue,
  etat: object,
): { envoi: EnvoiLangue; definitive: boolean } {
  if (envoi.etat !== "attente") return { envoi, definitive: false };
  const issue = issueCommande(etat, envoi.id);
  if (issue.statut === "acceptee") return { envoi: { etat: "acceptee" }, definitive: true };
  if (issue.statut === "refusee")
    return { envoi: { etat: "refuse", raison: issue.raison }, definitive: true };
  return { envoi, definitive: false };
}

/** « 1 décembre 2026 à 14:05 », jamais l'heure seule. */
export function datePourEcran(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "date inconnue";
  const d = new Date(t);
  const jour = d.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Paris",
  });
  const heure = d.toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Paris",
  });
  return `${jour} à ${heure}`;
}

/** Libellé d'une donnée ancienne : GitHub injoignable (cache) ou réseau de l'utilisateur coupé. */
export function messageDonneeAncienne(
  lueLe: string,
  cause: { depuisCache: boolean; horsLigne: boolean },
): { titre: string; derniere: string } {
  return {
    titre: cause.horsLigne ? "Pas d'internet" : "GitHub injoignable",
    derniere: `le ${datePourEcran(lueLe)}`,
  };
}
