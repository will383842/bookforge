import type { ReactNode } from "react";
import Link from "next/link";
import type { Route } from "next";
import { EtatVide } from "@/components/ui";
import { listerAuteurs } from "@/lib/auteurs/service";
import { identifiantValide } from "@/lib/depot-local";
import { AVIS_REGLAGES_ILLISIBLES, lireBrouillon } from "@/lib/nouveau/depot";
import { Assistant } from "./assistant";

export const dynamic = "force-dynamic";

const lien =
  "inline-flex min-h-11 items-center rounded-full border-2 border-encre px-4 font-bold hover:bg-encre hover:text-fond-carte";

export default async function EcranBrouillon({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ reglages?: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const { reglages } = await searchParams;
  const brouillon = identifiantValide(id)
    ? await lireBrouillon(id).catch(() => "indisponible" as const)
    : "absent";

  if (brouillon === "indisponible") {
    return (
      <EtatVide
        titre="Ton brouillon n'est pas lisible pour l'instant."
        explication="Il n'est pas perdu : le disque n'a pas répondu. Réessaie dans un instant."
        action={
          <Link href={`/nouveau/${id}` as Route} className={lien}>
            Réessayer
          </Link>
        }
      />
    );
  }

  if (brouillon === "absent" || brouillon === "abime") {
    return (
      <EtatVide
        titre={
          brouillon === "abime"
            ? "Ce brouillon est illisible."
            : "Ce brouillon n'existe pas ou n'existe plus."
        }
        explication={
          brouillon === "abime"
            ? "Il a été mis de côté sans être effacé. Tu peux commencer un nouveau livre."
            : "Il a peut-être été supprimé. Tes autres brouillons sont gardés."
        }
        action={
          <Link href="/nouveau" className={lien}>
            Voir mes brouillons
          </Link>
        }
      />
    );
  }

  // Les fiches auteur : si la lecture échoue, l'auteur se saisit à la main, rien ne bloque.
  const auteurs = await listerAuteurs()
    .then((l) => l.fiches.filter((f) => !f.archive).map((f) => ({ id: f.id, nom: f.nom })))
    .catch(() => []);

  return (
    <>
      {reglages === "illisibles" && (
        <p role="status" data-testid="avis-reglages" className="mb-4 font-medium text-danger">
          {AVIS_REGLAGES_ILLISIBLES}
        </p>
      )}
      <Assistant brouillonInitial={brouillon} auteurs={auteurs} />
    </>
  );
}
