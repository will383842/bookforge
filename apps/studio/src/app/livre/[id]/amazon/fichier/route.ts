import type { NextRequest } from "next/server";
import { sourceConsole } from "@/lib/livres/serveur";
import { enteteSecuriteFichier } from "@/lib/source/fichier-entetes";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  epub: "application/epub+zip",
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  zip: "application/zip",
  md: "text/markdown; charset=utf-8",
  txt: "text/plain; charset=utf-8",
};

/**
 * Téléchargement d'un fichier à déposer chez Amazon. Seuls les fichiers PUBLIÉS du livre
 * sont servis, par leur nom exact ; jamais un chemin. Toujours en pièce jointe : le
 * navigateur n'ouvre rien dans la page de la console.
 */
export async function GET(
  requete: NextRequest,
  contexte: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await contexte.params;
  const nom = requete.nextUrl.searchParams.get("nom");
  if (nom === null || nom === "" || nom.length > 200) {
    return new Response("Fichier introuvable.", { status: 404 });
  }
  const r = await sourceConsole().ouvrirFichier(id, { nature: "publie", cle: nom });
  if (!r.ok) {
    const statut = r.code === "introuvable" ? 404 : 502;
    return new Response(r.message, { status: statut });
  }
  const ext = r.valeur.nom.split(".").pop()?.toLowerCase() ?? "";
  const type = TYPES[ext] ?? "application/octet-stream";
  const nomSur = r.valeur.nom.replace(/[^\p{L}\p{N}._ -]/gu, "_");
  return new Response(r.valeur.flux, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(nomSur)}`,
      "Cache-Control": "no-store",
      ...enteteSecuriteFichier(type),
    },
  });
}
