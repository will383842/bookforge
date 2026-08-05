/**
 * La garde des faits (docs/11 §1.3) : « Les données viennent EXCLUSIVEMENT de `Fact`
 * (id de faits référencés dans la spec — vérifié mécaniquement). »
 *
 * Un graphique est la forme la plus crédible que peut prendre un chiffre inventé : la
 * vérification est MÉCANIQUE, avant tout rendu, et une violation interdit le rendu — pas
 * un avertissement, pas un jugement délégué à J11.
 */

import type { ChartSpec } from "@bookforge/shared";

/**
 * Recoupe chaque point du graphique avec la FactBase réelle du livre. Rend la liste des
 * violations — vide si tout est sourcé. C'est l'appelant (le worker) qui décide de lever :
 * la mécanique constate, elle ne décide pas du sort du run.
 */
export function verifyChartFacts(
  spec: ChartSpec,
  knownFactIds: ReadonlySet<string>,
): string[] {
  const violations: string[] = [];
  for (const dataset of spec.datasets) {
    for (const point of dataset.points) {
      if (!knownFactIds.has(point.factId)) {
        violations.push(
          `Le point « ${point.label} » (${point.value} ${dataset.unit}) cite le fait « ${point.factId} » — absent de la FactBase.`,
        );
      }
    }
  }
  // Le récapitulatif aussi : un id fantôme dans `factIds` signale une spec composée de
  // mémoire, même si tous les points sont couverts par ailleurs.
  for (const id of spec.factIds) {
    if (!knownFactIds.has(id)) {
      violations.push(`factIds cite « ${id} » — absent de la FactBase.`);
    }
  }
  return violations;
}
