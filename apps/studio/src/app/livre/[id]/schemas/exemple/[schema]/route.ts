import { modeExemples } from "@/lib/couverture-console/mode-exemples";
import { svgExemple } from "@/lib/couverture-console/exemples-ecran";

/** Images FICTIVES pour les tests (mode exemples) : 404 partout ailleurs. */
export async function GET(
  _requete: Request,
  { params }: { params: Promise<{ id: string; schema: string }> },
): Promise<Response> {
  if (!modeExemples()) return new Response("Introuvable.", { status: 404 });
  const { schema } = await params;
  const titre = schema === "couverture" ? "Couverture d'exemple" : `Schéma ${schema}`;
  return new Response(svgExemple(titre.slice(0, 40)), {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}
