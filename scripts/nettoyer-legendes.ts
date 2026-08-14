/**
 * RETIRE LA NUMÉROTATION QUE LE MODÈLE A ÉCRITE DANS LES LÉGENDES (D-105).
 *
 * Le prompt I2 interdit désormais toute numérotation dans une légende — un modèle ne sait
 * pas combien de figures le précèdent, et se trompe : sur le livre pilote, les TROIS
 * schémas du chapitre 2 s'appelaient « Schéma 2.1 », pendant que deux autres n'avaient
 * aucun numéro. Un lecteur qui suit un renvoi ne sait plus où regarder.
 *
 * Ce script répare les livres DÉJÀ générés, dont les légendes sont en base : réécrire le
 * prompt ne corrige que les prochains. Il ne touche qu'au préfixe — la phrase descriptive,
 * qui est le vrai travail du modèle, est conservée mot pour mot.
 *
 * Usage : pnpm tsx scripts/with-env.ts tsx scripts/nettoyer-legendes.ts [bookId]
 * Sans identifiant, tous les livres sont traités.
 */

import { disconnectPrisma, getPrisma } from "@bookforge/db";

/**
 * « Schéma 1.1 — », « Figure 2 : », « Fig. 3 - »… suivis du texte utile.
 *
 * L'ancrage en début de chaîne et l'exigence d'un séparateur (tiret, deux-points) sont
 * délibérés : une légende qui PARLE d'un schéma (« Le schéma de la page suivante… ») ne
 * doit pas être amputée. On ne retire que ce qui se présente comme une étiquette.
 */
const NUMEROTATION = /^\s*(sch[ée]ma|figure|fig\.?)\s*\d+(?:[.,]\d+)*\s*[—–\-:]\s*/i;

async function principal(): Promise<void> {
  const bookId = process.argv[2];
  const prisma = getPrisma();
  try {
    const figures = await prisma.asset.findMany({
      where: {
        ...(bookId === undefined ? {} : { bookId }),
        type: { in: ["schema", "chart"] },
        caption: { not: null },
      },
      select: { id: true, figKey: true, caption: true },
    });

    let corrigees = 0;
    for (const figure of figures) {
      const avant = figure.caption ?? "";
      const apres = avant.replace(NUMEROTATION, "");
      if (apres === avant) continue;
      await prisma.asset.update({ where: { id: figure.id }, data: { caption: apres } });
      corrigees += 1;
      process.stdout.write(`${figure.figKey ?? figure.id}\n  - ${avant}\n  + ${apres}\n`);
    }
    process.stdout.write(
      `\n${corrigees} légende(s) corrigée(s) sur ${figures.length} figure(s) examinée(s).\n`,
    );
  } finally {
    await disconnectPrisma();
  }
}

await principal();
