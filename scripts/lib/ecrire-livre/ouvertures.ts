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
 * illisible (UNE provision par archive présente et marquée). Une ouverture sur une sauvegarde plus
 * ancienne n'ajoute rien : son travail est dans celle qu'on restaure. `sauvegardes` : la plus récente d'abord (ordre de `lister`).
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
  // PR 63 (2e passage), point 3 : UNE provision par archive PRÉSENTE dans le dépôt, marquée ouverte,
  // de l'archive restaurée (comprise) à la plus récente. Retour de S2 illisible à S1 = deux
  // provisions (S1 et S2). Une même marque (archive + passage) n'est jamais comptée deux fois. Une
  // marque sur une archive absente du dépôt est ignorée. Ordre : la plus récente d'abord.
  // Repli (rang > 0 : une archive plus récente existe mais n'est pas lisible) : la fin propre qui
  // fermait les marques s'appuyait sur ELLE. Une marque fermée ne prouve plus rien : elle compte
  // comme ouverte (borne : une provision par marque, au plus une par archive gardée).
  const repli = rang > 0;
  const vues = new Set<string>();
  const retenues: Ouverture[] = [];
  for (const o of options.ouvertures) {
    if ((o.fermee && !repli) || !concernees.has(o.sauvegarde)) continue;
    const cle = `${o.passage}|${o.sauvegarde}`;
    if (vues.has(cle)) continue;
    vues.add(cle);
    retenues.push(o);
  }
  const rangDe = (nom: string): number => options.sauvegardes.findIndex((s) => s.nom === nom);
  return retenues.sort((x, y) => rangDe(x.sauvegarde) - rangDe(y.sauvegarde));
}
