import { modeExemples } from "@/lib/couverture-console/mode-exemples";
import { poserIssueDeTest } from "@/lib/couverture-console/issues-test";
import { sourceConsole } from "@/lib/livres/serveur";

/**
 * Pour les tests de bout en bout SEULEMENT (mode exemples) : 404 partout ailleurs.
 * GET : les commandes reçues par la source factice. POST : pose l'issue qu'aurait écrite le
 * moteur (acceptée ou refusée) dans l'état du livre, pour prouver que l'écran suit la commande.
 */
export const dynamic = "force-dynamic";

const absent = (): Response => new Response("Introuvable.", { status: 404 });

export async function GET(): Promise<Response> {
  if (!modeExemples()) return absent();
  const source = sourceConsole() as { commandesRecues?: () => unknown };
  return Response.json({ commandes: source.commandesRecues?.() ?? [] });
}

export async function POST(
  requete: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (!modeExemples()) return absent();
  const { id } = await params;
  const corps = (await requete.json()) as {
    id?: unknown;
    resultat?: unknown;
    raison?: unknown;
  };
  if (
    typeof corps.id !== "string" ||
    (corps.resultat !== "acceptee" && corps.resultat !== "refusee")
  ) {
    return new Response("Demande invalide.", { status: 400 });
  }
  poserIssueDeTest(id, {
    id: corps.id,
    resultat: corps.resultat,
    raison: typeof corps.raison === "string" ? corps.raison : null,
    le: new Date().toISOString(),
  });
  return Response.json({ ok: true });
}
