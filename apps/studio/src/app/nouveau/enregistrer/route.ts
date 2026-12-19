/**
 * ENREGISTREMENT AU DÉPART DE LA PAGE (tâche 3.8d, corrections PR 36 point 3).
 *
 * Une action serveur lancée pendant `pagehide` peut être annulée par le navigateur. Cette
 * route reçoit le même lot par un `fetch` « keepalive », qui survit à la fermeture. Elle ne
 * fait rien de plus que l'action : mêmes contrôles (`enregistrerReponses`), même version.
 * Elle refuse toute demande qui ne vient pas de cette console.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { demandeLocale } from "@/lib/nouveau/envoi";
import { enregistrerReponses } from "@/lib/nouveau/depot";

export const dynamic = "force-dynamic";

const corpsSchema = z
  .object({
    id: z.string().max(80),
    version: z.number().int().nonnegative(),
    reponses: z.unknown(),
  })
  .strict();

export async function POST(requete: Request): Promise<Response> {
  if (!demandeLocale(requete.headers)) {
    return NextResponse.json({ ok: false, erreur: "Demande refusée." }, { status: 403 });
  }
  let brut: unknown;
  try {
    brut = await requete.json();
  } catch {
    return NextResponse.json({ ok: false, erreur: "Demande illisible." }, { status: 400 });
  }
  const corps = corpsSchema.safeParse(brut);
  if (!corps.success) {
    return NextResponse.json({ ok: false, erreur: "Demande illisible." }, { status: 400 });
  }
  try {
    const r = await enregistrerReponses(corps.data.id, corps.data.version, corps.data.reponses);
    return NextResponse.json({ ok: r.ok });
  } catch {
    return NextResponse.json({ ok: false, erreur: "Enregistrement impossible." }, { status: 500 });
  }
}
