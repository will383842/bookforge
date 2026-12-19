import type { ReactNode } from "react";
import type { Route } from "next";
import Link from "next/link";
import { AppelAAgir } from "@/components/ui";
import { AncienneBibliotheque } from "@/lib/livres/ancienne-bibliotheque";
import { filtreValide } from "@/lib/livres/cartes";
import { MesLivres } from "@/lib/livres/mes-livres";
import { lireLivres } from "@/lib/livres/serveur";

export const dynamic = "force-dynamic";

/**
 * MES LIVRES (3.8e) : la liste des livres de la console, lue par la source GitHub (ou la
 * source d'exemples en test). Les anciens livres (base locale) ne se mélangent jamais aux
 * nouveaux : ils ont leur écran, joignable par « Anciens livres ».
 *
 * Tant qu'aucune clé GitHub n'est enregistrée, la console n'a pas de nouveau livre à montrer :
 * elle montre les anciens, avec la façon de se connecter, plutôt qu'un écran vide.
 */
export default async function MesLivresPage({
  searchParams,
}: {
  searchParams: Promise<{ filtre?: string; vue?: string; langue?: string }>;
}): Promise<ReactNode> {
  const { filtre, vue, langue } = await searchParams;

  // `?langue=` est le filtre de l'ancienne bibliothèque : il reste dans sa vue.
  if (vue === "anciens" || langue !== undefined) {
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

  const lecture = await lireLivres();
  if (!lecture.ok && lecture.code === "jeton_absent") {
    return (
      <div className="space-y-6">
        <AppelAAgir
          titre="La console n'est pas encore reliée à GitHub"
          ton="calme"
          testid="sans-cle"
        >
          <p>
            Tes nouveaux livres apparaîtront ici dès que la clé GitHub sera enregistrée. En
            attendant, voici tes anciens livres.
          </p>
        </AppelAAgir>
        <AncienneBibliotheque />
      </div>
    );
  }
  return <MesLivres lecture={lecture} filtre={filtreValide(filtre)} />;
}
