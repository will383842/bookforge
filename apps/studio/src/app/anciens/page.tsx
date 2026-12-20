import type { ReactNode } from "react";
import type { Route } from "next";
import Link from "next/link";
import { AncienneBibliotheque } from "@/lib/livres/ancienne-bibliotheque";

export const dynamic = "force-dynamic";

/**
 * ANCIENS LIVRES (3.8k, D-178) : la base locale, en lecture seule. On y lit, on y télécharge les
 * fichiers déjà exportés (`/fichier`) ; on n'y lance rien et on n'y modifie rien. Base éteinte :
 * un message simple, le reste de la console marche. Un livre GitHub ne s'affiche jamais ici.
 */
export default async function AnciensLivresPage({
  searchParams,
}: {
  searchParams: Promise<{ langue?: string }>;
}): Promise<ReactNode> {
  const { langue } = await searchParams;
  return (
    <div className="space-y-6">
      <Link
        href={"/" as Route}
        data-testid="retour-mes-livres"
        className="text-base font-bold text-accent-fort underline underline-offset-4"
      >
        ← Mes livres
      </Link>
      <AncienneBibliotheque langue={langue} />
    </div>
  );
}
