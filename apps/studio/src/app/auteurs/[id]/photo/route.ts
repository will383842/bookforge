import { identifiantValide } from "@/lib/depot-local";
import { lirePhoto } from "@/lib/auteurs/service";

export const dynamic = "force-dynamic";

/** Sert la photo d'un auteur (JPEG ou PNG nettoyé), jamais autre chose, jamais sniffée. */
export async function GET(
  _requete: Request,
  contexte: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await contexte.params;
  if (!identifiantValide(id)) return new Response("Introuvable", { status: 404 });
  const photo = await lirePhoto(id);
  if (photo === null) return new Response("Introuvable", { status: 404 });
  return new Response(new Uint8Array(photo.octets), {
    headers: {
      "Content-Type": photo.type === "jpeg" ? "image/jpeg" : "image/png",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-cache",
    },
  });
}
