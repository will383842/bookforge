/**
 * Les outils portables du dépôt — ce que `scripts/install-tools.mjs` dépose dans `.tools/`.
 *
 * POURQUOI CE FICHIER EXISTE. Le validateur EPUB cherchait `java` dans `.tools/jre` puis, à
 * défaut, dans le PATH. `bookforge doctor` ne regardait que le PATH. Deux règles pour un
 * même binaire — et c'est la plus sévère des deux qui portait le VERDICT : sur une machine
 * où epubcheck fonctionne parfaitement, le doctor annonçait « NON PRÊT — binaire java absent
 * du PATH » et refusait de dire prêt.
 *
 * Un faux rouge coûte aussi cher qu'un faux vert, et plus longtemps : un vert menteur se
 * découvre le jour où la chose casse, tandis qu'un rouge menteur apprend à ne plus lire le
 * diagnostic. Le doctor est le premier geste de l'utilisateur ; s'il se trompe sur ce
 * premier geste, il ne sera plus cru sur les suivants.
 *
 * La règle vit donc ICI, dans le seul paquet dont le CLI et la fabrication dépendent tous
 * les deux, et les deux l'appellent. Une règle dupliquée est une règle qui divergera.
 */

import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * La racine du dépôt : le dossier qui porte `pnpm-workspace.yaml`.
 *
 * On remonte depuis l'emplacement de CE module, jamais depuis `process.cwd()` : une commande
 * `bookforge` se lance depuis n'importe quel dossier, et le répertoire courant ne dit rien
 * de l'endroit où le dépôt est installé. Partir du module fonctionne aussi bien depuis les
 * sources que depuis `dist/`, puisque les deux vivent sous la racine cherchée.
 */
export function racineDuDepot(depuis?: string): string | undefined {
  let courant = resolve(depuis ?? dirname(fileURLToPath(import.meta.url)));
  for (let profondeur = 0; profondeur < 12; profondeur += 1) {
    if (existsSync(join(courant, "pnpm-workspace.yaml"))) return courant;
    const parent = dirname(courant);
    if (parent === courant) return undefined;
    courant = parent;
  }
  return undefined;
}

/**
 * Le binaire `java` à exécuter : le JRE portable de `.tools/jre` s'il est là, le `java` du
 * PATH sinon.
 *
 * L'ordre n'est pas indifférent. Le JRE portable est celui que le dépôt a installé et dont
 * il connaît la version ; un `java` du PATH peut être n'importe quoi, y compris un JRE 8 qui
 * fera échouer epubcheck bien plus loin. Quand le dépôt a posé son propre outil, c'est le
 * sien qui doit servir.
 */
export function javaBinary(
  racine: string | undefined = racineDuDepot(),
  plateforme: NodeJS.Platform = process.platform,
): string {
  if (racine === undefined) return "java";
  const portable = join(
    racine,
    ".tools",
    "jre",
    "bin",
    plateforme === "win32" ? "java.exe" : "java",
  );
  return existsSync(portable) ? portable : "java";
}
