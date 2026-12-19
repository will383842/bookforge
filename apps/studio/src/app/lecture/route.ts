import type { NextRequest } from "next/server";
import { NATURES, livreValide } from "../../lib/source/chemins";
import { source } from "../../lib/source/index";
import { CSP_SVG } from "../../lib/source/requete";
import type { RefContenu } from "../../lib/source/types";
import { MESSAGE_TYPE_INCONNU } from "../../lib/source/types-fichier";

/**
 * `/lecture` (3.8b, règle 22) : sert un fichier d'un livre lu sur GitHub. Le navigateur
 * envoie `livre`, `nature`, `cle` — JAMAIS un chemin. Aucune écriture, aucune commande.
 * PNG, JPEG, WebP et SVG s'affichent (le SVG sous CSP sans script) ; PDF et EPUB sont
 * téléchargés ; le reste est refusé en 415. `nosniff` et `no-store` toujours.
 */
const ENTETES = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
} as const;

const texte = (message: string, status: number) =>
  new Response(message, {
    status,
    headers: { ...ENTETES, "Content-Type": "text/plain; charset=utf-8" },
  });

export async function GET(requete: NextRequest): Promise<Response> {
  const p = requete.nextUrl.searchParams;
  const livre = p.get("livre");
  const nature = p.get("nature");
  const cle = p.get("cle");
  if (
    !livreValide(livre) ||
    nature === null ||
    !(NATURES as readonly string[]).includes(nature) ||
    cle === null ||
    cle.length === 0 ||
    cle.length > 100
  ) {
    return texte("Demande invalide.", 400);
  }
  const ref: RefContenu = { nature: nature as RefContenu["nature"], cle };
  const r = await source().ouvrirFichier(livre, ref);
  if (!r.ok) {
    if (r.message === MESSAGE_TYPE_INCONNU) return texte(r.message, 415);
    const status =
      r.code === "introuvable"
        ? 404
        : r.code === "limite_atteinte"
          ? 429
          : r.code === "trop_gros"
            ? 413
            : 502;
    return texte(r.message, status);
  }
  const { flux, type, nom } = r.valeur;
  const entetes: Record<string, string> = { ...ENTETES, "Content-Type": type };
  if (type === "application/pdf" || type === "application/epub+zip") {
    entetes["Content-Disposition"] = `attachment; filename="${nom}"`;
    entetes["Content-Security-Policy"] = "default-src 'none'; sandbox";
  } else {
    entetes["Content-Security-Policy"] = CSP_SVG;
  }
  return new Response(flux, { headers: entetes });
}
