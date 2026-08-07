/**
 * LE CÂBLAGE DE `index.ts` — ce que les tests de comportement ne peuvent pas voir.
 *
 * Ce fichier lit le SOURCE plutôt que d'exécuter `main()` : celui-ci résout la racine de
 * données RÉELLE (`~/BookForge`), charge le client Prisma et écrit sur la sortie standard.
 * L'exécuter dans la suite unitaire toucherait aux fichiers de l'utilisateur — faute
 * capitale sur ce chantier (docs/18 §2).
 *
 * Le dépôt a déjà ce réflexe : `apps/worker/src/main-cablage.test.ts` existe parce que
 * `rearmerLesPausesQuota` a passé six lots écrit, testé, et appelé par personne. Les
 * branchements surveillés ici sont exactement de cette famille : `config.backups` était
 * lu par personne, et la sauvegarde quotidienne n'avait aucun déclencheur.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { COMMANDS, renderHelp } from "./index";

const SOURCE = readFileSync(fileURLToPath(new URL("./index.ts", import.meta.url)), "utf8");

/** Le source sans ses commentaires : un mot cité dans une explication n'est pas un appel. */
const CODE = SOURCE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const UP = readFileSync(
  fileURLToPath(new URL("./commands/up.ts", import.meta.url)),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

describe("câblage du CLI — les branchements que rien d'autre ne vérifie", () => {
  it("la configuration de l'utilisateur atteint les sauvegardes", () => {
    // Sans ce `config`, `backups.autoDaily` et la conservation `keepDaily`/`keepWeekly`/
    // `keepMonthly` restaient des réglages décoratifs : réglables, jamais lus (docs/18 §2).
    expect(CODE).toMatch(/const deps: BackupDeps = \{[^}]*config[^}]*\}/);
  });

  it("`bookforge up` reçoit la configuration et branche la sauvegarde quotidienne", () => {
    expect(CODE).toMatch(/realUpDeps\(root, paths, config\)/);
    // Le déclencheur du « premier démarrage du jour » : sans cette ligne, aucune
    // sauvegarde automatique n'existe nulle part dans le produit.
    expect(UP).toContain("runDailyBackup(");
    expect(UP).toMatch(/steps\.push\(await runDailyBackupStep\(deps, compose\.ok\)\)/);
  });

  it("`backup --auto` passe par la MÊME fonction que le démarrage", () => {
    // Deux implémentations de « la sauvegarde du jour » auraient divergé, et l'une des
    // deux serait devenue celle que personne ne teste.
    expect(CODE).toContain("runBackupAuto(deps)");
  });

  it("`secrets set` lit la valeur sur l'entrée standard, jamais en argument", () => {
    // Une valeur passée en argument reste dans l'historique du shell et dans la liste des
    // processus, en clair (docs/18 §1).
    expect(CODE).toContain("runSecretsSet(");
    expect(CODE).toMatch(/const value = await readStdin\(\)/);
    expect(CODE).not.toMatch(/values\.value/);
  });

  it("`bookforge help` annonce les commandes réellement branchées", () => {
    const aide = renderHelp();
    for (const name of ["backup", "restore", "secrets"]) {
      expect(COMMANDS.map((c) => c.name)).toContain(name);
      expect(aide).toContain(name);
    }
    // Aucune commande n'est annoncée comme « à venir » au dernier lot.
    expect(COMMANDS.every((c) => c.arrivesInLot === undefined)).toBe(true);
    expect(aide).toMatch(/--auto/);
  });
});
