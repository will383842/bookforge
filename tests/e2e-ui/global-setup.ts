/**
 * Mise en place de la suite d'interface : la base de test `_ui`, ses référentiels, et la
 * scène (un livre complet + un livre en pause quota).
 *
 * Les identifiants de la scène sont écrits dans un fichier que chaque test relit. Un
 * `globalSetup` s'exécute dans un AUTRE processus que les tests : une variable de module
 * ne leur parviendrait pas, et une variable d'environnement posée ici n'atteindrait que
 * les processus lancés APRÈS — pas ceux que Playwright a déjà démarrés.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { CHEMIN_SCENE } from "./scene";
import { preparerBase, semerScene } from "./fixture";

export default async function globalSetup(): Promise<void> {
  const prisma = await preparerBase();
  try {
    const scene = await semerScene(prisma);
    mkdirSync(dirname(CHEMIN_SCENE), { recursive: true });
    writeFileSync(CHEMIN_SCENE, JSON.stringify(scene, null, 2), "utf8");
  } finally {
    await prisma.$disconnect();
  }
}
