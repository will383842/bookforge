/**
 * QUEL FICHIER LA ROUTE `/fichier` A-T-ELLE LE DROIT DE SERVIR (docs/02 §4, docs/14 §2).
 *
 * La règle vivait dans le corps de la route, donc nulle part où un test puisse l'atteindre.
 * Elle y portait une affirmation FAUSSE — « tous les chemins stockés en base sont relatifs
 * à la racine de données » — et refusait en conséquence tout chemin absolu. Or `Asset.filePath`
 * est absolu (`C:\Users\…\BookForge\assets\…`), et les écrans le passent tel quel : la
 * galerie de visuels et la couverture étaient VIDES, sur toutes les pages, depuis toujours.
 *
 * Le contrôle n'était pas trop faible, il était mal posé. Ce qui protège n'est pas la forme
 * du chemin — c'est l'endroit où il ATTERRIT. Un chemin absolu qui tombe dans `assets/` est
 * légitime ; un chemin relatif truffé de `..` qui remonte vers `secrets/` ne l'est pas, et
 * l'ancienne règle acceptait le second tout en refusant le premier.
 *
 * Les trois refus sont conservés, dans cet ordre :
 * 1. hors de la racine de données, rien ;
 * 2. même sous la racine, seuls `assets/` et `exports/` — ni `secrets/`, ni `config.json` ;
 * 3. hors des types attendus, rien : le navigateur n'a pas à deviner.
 */

import { isAbsolute, join, relative, resolve } from "node:path";

export const TYPES_SERVIS: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".epub": "application/epub+zip",
};

/** Les seuls sous-dossiers servis : ce que la fabrication produit, et rien d'autre. */
export const DOSSIERS_SERVIS = ["assets", "exports"];

export type ResolutionFichier =
  | { ok: true; cible: string; contentType: string }
  | { ok: false; status: 400 | 403 | 415; message: string };

/**
 * Résout la demande en un fichier servable, ou dit pourquoi elle est refusée.
 *
 * `racine` est injectée : la règle se teste sur une racine fictive, sans dépendre de la
 * machine qui exécute les tests.
 */
export function resoudreFichierServi(demande: string | null, racine: string): ResolutionFichier {
  if (demande === null || demande.trim() === "") {
    return { ok: false, status: 400, message: "Chemin manquant." };
  }
  if (demande.includes("\0")) {
    return { ok: false, status: 400, message: "Chemin refusé." };
  }

  const racineResolue = resolve(racine);
  // Absolu OU relatif : les deux formes existent en base et dans les écrans. C'est
  // l'atterrissage qui décide, pas la forme.
  const cible = isAbsolute(demande) ? resolve(demande) : resolve(join(racineResolue, demande));

  // `relative` plutôt qu'un `startsWith` sur des chaînes : il répond « .. » dès que la cible
  // sort de la racine, quelle que soit la casse des séparateurs, et ne confond pas
  // `BookForgeAutre` avec un sous-dossier de `BookForge`.
  const relatif = relative(racineResolue, cible).replace(/\\/g, "/");
  if (relatif === "" || relatif.startsWith("../") || relatif === ".." || isAbsolute(relatif)) {
    return { ok: false, status: 403, message: "Chemin hors de la racine de données." };
  }
  if (
    !DOSSIERS_SERVIS.some((dossier) => relatif === dossier || relatif.startsWith(`${dossier}/`))
  ) {
    return { ok: false, status: 403, message: "Ce dossier n'est pas servi." };
  }

  const point = relatif.lastIndexOf(".");
  const extension = point === -1 ? "" : relatif.slice(point).toLowerCase();
  const contentType = TYPES_SERVIS[extension];
  if (contentType === undefined) {
    return { ok: false, status: 415, message: "Type de fichier non servi." };
  }

  return { ok: true, cible, contentType };
}
