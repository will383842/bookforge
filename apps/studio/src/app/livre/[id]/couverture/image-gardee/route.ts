import { identifiantValide } from "@/lib/depot-local";
import { lireImageGardee } from "@/lib/couverture-console/depot-image";

/**
 * Sert l'image de couverture GARDÉE SUR CE PC (tâche 3.8g). Lecture seule. Le type vient du
 * format contrôlé à l'enregistrement, jamais d'un nom ou d'un en-tête du navigateur.
 */
export const dynamic = "force-dynamic";

export async function GET(
  _requete: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!identifiantValide(id)) return new Response("Introuvable.", { status: 404 });
  const image = await lireImageGardee(id);
  if (image === null) return new Response("Introuvable.", { status: 404 });
  return new Response(new Uint8Array(image.octets), {
    headers: {
      "Content-Type": image.format === "png" ? "image/png" : "image/jpeg",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}
