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

describe("câblage de la corbeille (docs/18 §4)", () => {
  it("`corbeille` est branchée, et la purge passe par `purgerLaCorbeille`", () => {
    // `deletedAt` a passé neuf lots en base, indexé, LU partout comme filtre et écrit par
    // personne : le dépôt avait l'apparence d'une suppression douce implémentée. Ce test
    // surveille l'autre moitié — celle qui efface — pour qu'elle ne redevienne pas
    // inatteignable.
    expect(CODE).toMatch(/command === "corbeille"/);
    expect(CODE).toContain("purgerLaCorbeille(");
    expect(CODE).toContain("listerLaCorbeille(");
  });

  it("la purge exige --yes, exactement comme `restore`", () => {
    // La confirmation est LUE des arguments, jamais déduite d'un contexte.
    expect(CODE).toMatch(/confirmed: values\.yes === true \|\| values\.oui === true/);
  });

  it("la sauvegarde préalable est la VRAIE, pas un doublon", () => {
    // docs/18 §4 : « fait une sauvegarde préalable ». Un second chemin de sauvegarde
    // écrit pour l'occasion aurait divergé de `bookforge backup` au premier correctif.
    expect(CODE).toMatch(/sauvegarde: \(\) =>\s*createBackup\(/);
  });

  it("`corbeille` figure dans l'aide — une commande cachée n'existe pas", () => {
    expect(COMMANDS.map((commande) => commande.name)).toContain("corbeille");
    expect(renderHelp()).toContain("--vider");
  });
});

describe("câblage de `config` — la commande que le Studio nommait sans qu'elle existe", () => {
  it("`config` est branchée et figure dans l'aide", () => {
    // L'écran Réglages du Studio renvoie vers cette commande depuis le lot 8. Elle n'a
    // existé qu'au lot 10 bis : entre les deux, l'interface envoyait chercher un outil
    // absent. Ce test surveille le lien entre les deux, pas la commande seule.
    expect(CODE).toMatch(/command === "config"/);
    expect(COMMANDS.map((c) => c.name)).toContain("config");
    expect(renderHelp()).toContain("config set");
  });

  it("`config set` écrit par `saveConfigFile`, qui revalide le fichier entier", () => {
    // Écrire le JSON à la main ici contournerait `configSchema` : la commande poserait des
    // valeurs que le prochain démarrage refuserait, et l'erreur apparaîtrait loin d'ici.
    expect(CODE).toContain("saveConfigFile(fichier");
    expect(CODE).not.toMatch(/writeFileSync\([^)]*configFile/);
  });

  it("la configuration est RELUE du disque, pas reprise de `getRuntime`", () => {
    // `getRuntime` a chargé la configuration au début de la commande. S'en servir ferait
    // écrire un fichier construit sur un état antérieur à la commande précédente.
    expect(CODE).toContain("charger: () => loadConfigFile(fichier)");
  });
});
