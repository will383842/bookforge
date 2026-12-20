/**
 * Les OUVERTURES d'un passage (tâche 3.2-b, D-194). À chaque démarrage, AVANT le premier appel
 * payant, le passage note qu'il s'ouvre au-dessus d'une sauvegarde. Un passage qui finit
 * proprement ferme son ouverture. Si la machine est perdue, la sauvegarde restaurée ne dit pas
 * ce que le passage a dépensé depuis : chaque ouverture non fermée vaut alors une PROVISION.
 */
import type { Ouverture } from "@bookforge/db";

/** L'enveloppe : au plus 6 $ dépensés ou réservés depuis la dernière sauvegarde vérifiée. */
export { ENVELOPPE_SAUVEGARDE_NANO } from "../../../apps/worker/src/garde-depense";

/**
 * Les ouvertures non fermées posées sur la sauvegarde RESTAURÉE, ou sur une plus récente devenue
 * illisible. Une ouverture sur une sauvegarde plus ancienne n'ajoute rien : son travail est dans
 * celle qu'on restaure. `sauvegardes` : la plus récente d'abord (ordre de `lister`).
 */
export function ouverturesAProvisionner(options: {
  ouvertures: Ouverture[];
  restauree: string | null;
  sauvegardes: { nom: string }[];
}): Ouverture[] {
  if (options.restauree === null) return [];
  const rang = options.sauvegardes.findIndex((s) => s.nom === options.restauree);
  if (rang < 0) return [];
  const concernees = new Set(options.sauvegardes.slice(0, rang + 1).map((s) => s.nom));
  // Chaque sauvegarde d'un passage porte sa marque (PR 63) : une coupure ne compte qu'UNE provision
  // par passage (la marque la plus récente), jamais une par marque.
  const parPassage = new Map<number, Ouverture>();
  for (const o of options.ouvertures) {
    if (o.fermee || !concernees.has(o.sauvegarde)) continue;
    const vue = parPassage.get(o.passage);
    const rangO = options.sauvegardes.findIndex((s) => s.nom === o.sauvegarde);
    const rangVue =
      vue === undefined ? Infinity : options.sauvegardes.findIndex((s) => s.nom === vue.sauvegarde);
    if (rangO < rangVue) parPassage.set(o.passage, o);
  }
  return [...parPassage.values()];
}
