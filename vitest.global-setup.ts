/**
 * Purge des bases de test AVANT chaque exécution de Vitest (DT-50, et plus que DT-50).
 *
 * Chaque fichier d'intégration vide déjà sa base dans son `beforeAll` : l'état ne fuit pas
 * d'un fichier à l'autre. Il fuit d'une EXÉCUTION à l'autre — une base laissée dans un état
 * particulier par un run précédent est encore là au suivant, et tout test qui interroge la
 * base autrement que par une clé de son propre run devient dépendant de l'histoire de la
 * machine. Trois défaillances intermittentes ont été observées sur cette cause le
 * 2026-08-12, dont une qui a fait accuser à tort un correctif sans rapport : comparer deux
 * exécutions consécutives sur une base persistante ne prouve rien.
 *
 * `globalSetup` tourne UNE fois par invocation de Vitest, avant tout travailleur : c'est le
 * seul endroit d'où l'on puisse garantir que la suite démarre sur du propre.
 *
 * Une base injoignable n'est PAS une erreur ici. Les tests d'intégration se déclarent alors
 * ignorés par leur propre `beforeAll`, avec leur message ; faire échouer le démarrage
 * priverait des tests unitaires quelqu'un qui n'a pas Docker sous la main.
 */

import { purgeTestDatabases } from "@bookforge/db/testing";

export async function setup(): Promise<void> {
  const { purgees, ignorees, motif } = await purgeTestDatabases();
  if (motif !== undefined) {
    console.log(`[bookforge] purge des bases de test non effectuée — ${motif}`);
    return;
  }
  const details = ignorees.length > 0 ? ` (${ignorees.length} écartée(s))` : "";
  console.log(
    purgees.length === 0
      ? "[bookforge] aucune base de test à purger."
      : `[bookforge] bases de test purgées : ${purgees.join(", ")}${details}`,
  );
}
