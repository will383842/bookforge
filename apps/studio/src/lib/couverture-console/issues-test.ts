/**
 * Issues de commandes POSÉES PAR LES TESTS DE BOUT EN BOUT (mode exemples seulement).
 * La source factice reçoit les commandes mais n'a pas de moteur pour les traiter : le test
 * pose ici ce que le moteur aurait écrit dans `commandesTraitees`, pour prouver que l'écran
 * suit la commande jusqu'à son issue. Aucune route ne l'expose hors du mode exemples.
 */
import type { EtatLivre } from "@bookforge/shared";

type Traitee = EtatLivre["commandesTraitees"][number];
type Global = typeof globalThis & { __bookforgeIssuesTest?: Map<string, Traitee[]> };

function magasin(): Map<string, Traitee[]> {
  const g = globalThis as Global;
  g.__bookforgeIssuesTest ??= new Map();
  return g.__bookforgeIssuesTest;
}

export function poserIssueDeTest(livre: string, issue: Traitee): void {
  const liste = (magasin().get(livre) ?? []).filter((t) => t.id !== issue.id);
  magasin().set(livre, [...liste, issue]);
}

export function oublierIssuesDeTest(): void {
  magasin().clear();
}

/** L'état avec les issues posées ; le MÊME objet s'il n'y en a aucune pour ce livre. */
export function fusionnerIssuesDeTest(etat: EtatLivre): EtatLivre {
  const posees = magasin().get(etat.id);
  if (posees === undefined || posees.length === 0) return etat;
  const ids = new Set(posees.map((t) => t.id));
  return {
    ...etat,
    commandesTraitees: [...etat.commandesTraitees.filter((t) => !ids.has(t.id)), ...posees],
  };
}
