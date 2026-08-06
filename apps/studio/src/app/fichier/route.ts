import { createReadStream, statSync } from "node:fs";
import { extname, isAbsolute, join, resolve } from "node:path";
import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { getPaths } from "@bookforge/shared";

/**
 * LE SERVICE DES FICHIERS PRODUITS (docs/02 §4, docs/14 §1-2).
 *
 * Sans lui, le Studio ne pouvait montrer AUCUNE image : ni la « grille de couvertures » de
 * la bibliothèque, ni la galerie de visuels, ni la couverture en situation du point de
 * contrôle. Les fichiers vivent sous `~/BookForge/` (hors du dépôt, hors de `public/`) et
 * seul le serveur peut les lire.
 *
 * Trois refus, dans cet ordre, parce que c'est la seule chose qui compte ici :
 *
 * 1. **Hors de la racine, rien.** Le chemin demandé est résolu puis comparé à la racine
 *    de données. `../../.ssh/id_rsa` ou un chemin absolu venu de la requête sont refusés —
 *    un service de fichiers naïf est une lecture arbitraire du disque de l'utilisateur.
 * 2. **Hors des sous-dossiers de travail, rien.** Même sous la racine, `secrets/` et
 *    `config.json` ne sont pas des visuels. Seuls `assets/` et `exports/` sont servis.
 * 3. **Hors des types attendus, rien.** Une extension inconnue est refusée plutôt que
 *    servie en `application/octet-stream` : le navigateur ne doit pas avoir à décider.
 */

const TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".epub": "application/epub+zip",
};

/** Les seuls sous-dossiers servis : ce que la fabrication produit, et rien d'autre. */
const DOSSIERS_SERVIS = ["assets", "exports"];

export async function GET(requete: NextRequest): Promise<Response> {
  const demande = requete.nextUrl.searchParams.get("chemin");
  if (demande === null || demande.trim() === "") {
    return new Response("Chemin manquant.", { status: 400 });
  }
  // Un chemin absolu venu de la requête ne peut jamais être légitime : tous les chemins
  // stockés en base sont relatifs à la racine de données.
  if (isAbsolute(demande) || demande.includes("\0")) {
    return new Response("Chemin refusé.", { status: 400 });
  }

  const type = TYPES[extname(demande).toLowerCase()];
  if (type === undefined) {
    return new Response("Type de fichier non servi.", { status: 415 });
  }

  let racine: string;
  try {
    racine = resolve(getPaths().root);
  } catch {
    return new Response("Racine de données introuvable.", { status: 500 });
  }

  const cible = resolve(join(racine, demande));
  // `startsWith` sur le séparateur : sans lui, `~/BookForgeAutre` passerait pour un
  // sous-dossier de `~/BookForge`.
  const prefixe = racine.endsWith("\\") || racine.endsWith("/") ? racine : `${racine}\\`;
  const prefixeUnix = racine.endsWith("/") ? racine : `${racine}/`;
  if (!cible.startsWith(prefixe) && !cible.startsWith(prefixeUnix)) {
    return new Response("Chemin hors de la racine de données.", { status: 403 });
  }
  const relatif = cible.slice(racine.length + 1).replace(/\\/g, "/");
  if (!DOSSIERS_SERVIS.some((dossier) => relatif.startsWith(`${dossier}/`))) {
    return new Response("Ce dossier n'est pas servi.", { status: 403 });
  }

  try {
    const infos = statSync(cible);
    if (!infos.isFile()) return new Response("Introuvable.", { status: 404 });
    const flux = Readable.toWeb(createReadStream(cible)) as ReadableStream;
    return new Response(flux, {
      headers: {
        "Content-Type": type,
        "Content-Length": String(infos.size),
        // Application locale, fichiers réécrits par la fabrication : on ne met rien en
        // cache longue durée, sinon une couverture régénérée continuerait de s'afficher
        // dans son ancienne version.
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new Response("Introuvable.", { status: 404 });
  }
}
