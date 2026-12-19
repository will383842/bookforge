import { createReadStream, statSync } from "node:fs";
import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { getPaths } from "@bookforge/shared";
import { resoudreFichierServi } from "@/lib/fichier-servi";
import { enteteSecuriteFichier } from "@/lib/source/fichier-entetes";

/**
 * LE SERVICE DES FICHIERS PRODUITS (docs/02 §4, docs/14 §1-2).
 *
 * Sans lui, le Studio ne peut montrer AUCUNE image : ni la « grille de couvertures » de la
 * bibliothèque, ni la galerie de visuels, ni la couverture en situation du point de contrôle.
 * Les fichiers vivent sous `~/BookForge/` (hors du dépôt, hors de `public/`) et seul le
 * serveur peut les lire.
 *
 * La règle de ce qui est servable vit dans `lib/fichier-servi`, pure et testée. Elle y a été
 * sortie parce qu'ici, dans le corps de la route, elle était inatteignable par un test — et
 * elle y portait une affirmation fausse (« les chemins en base sont relatifs ») qui vidait
 * silencieusement toutes les galeries du Studio.
 */
export async function GET(requete: NextRequest): Promise<Response> {
  let racine: string;
  try {
    racine = getPaths().root;
  } catch {
    return new Response("Racine de données introuvable.", { status: 500 });
  }

  const resolution = resoudreFichierServi(requete.nextUrl.searchParams.get("chemin"), racine);
  if (!resolution.ok) {
    return new Response(resolution.message, { status: resolution.status });
  }

  try {
    const infos = statSync(resolution.cible);
    if (!infos.isFile()) return new Response("Introuvable.", { status: 404 });
    const flux = Readable.toWeb(createReadStream(resolution.cible)) as ReadableStream;
    return new Response(flux, {
      headers: {
        "Content-Type": resolution.contentType,
        "Content-Length": String(infos.size),
        // Application locale, fichiers réécrits par la fabrication : on ne met rien en
        // cache longue durée, sinon une couverture régénérée continuerait de s'afficher
        // dans son ancienne version.
        "Cache-Control": "no-store",
        // 3.8b, règle 23 : `nosniff`, et pour un SVG une CSP sans script ni ressource.
        ...enteteSecuriteFichier(resolution.contentType),
      },
    });
  } catch {
    return new Response("Introuvable.", { status: 404 });
  }
}
