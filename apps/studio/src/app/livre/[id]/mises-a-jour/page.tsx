import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { chargerContexteMiseAJour } from "@/lib/donnees-mises-a-jour";

export const dynamic = "force-dynamic";

/**
 * L'ONGLET « METTRE À JOUR » d'un ancien livre : lecture seule (3.8k, D-178). Aucune mise à jour
 * ne se lance d'ici ; elles passent par les nouveaux livres.
 */
export default async function OngletMisesAJour({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const contexte = await chargerContexteMiseAJour(id);
  if (contexte === null) notFound();

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="font-edition text-2xl font-semibold tracking-tight">Mettre à jour</h1>
        <p
          className="max-w-prose text-sm text-encre-douce"
          data-testid="mises-a-jour-lecture-seule"
        >
          Les anciens livres sont en lecture seule : aucune mise à jour ne se lance depuis cet
          écran. Pour fabriquer une nouvelle édition, passe par « Nouveau livre ».
        </p>
      </div>
    </div>
  );
}
