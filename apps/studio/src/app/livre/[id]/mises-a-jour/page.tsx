import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { chargerContexteMiseAJour } from "@/lib/donnees-mises-a-jour";

export const dynamic = "force-dynamic";

/**
 * L'ONGLET « METTRE À JOUR » (docs/15 §1 et §3).
 *
 * Le dossier fait des mises à jour un objet de première classe : « toute mise à jour est un
 * run partiel du même pipeline — même machine à états, même Tribunal, même fabrication ».
 * L'écran ne fait donc rien de spécial : il compose une commande `start-run` avec son
 * `runKind` et son `scope`, comme le wizard en compose une pour un livre neuf.
 *
 * Ce qu'il ajoute au dossier, et qui n'y est pas : le PRIX de chaque type et son REFUS.
 * docs/15 §1 donne les cas d'usage ; sans le coût affiché, sept boutons se ressemblent, et
 * l'un d'eux mange plusieurs fenêtres de quota Claude Max.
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
        <p className="max-w-prose text-sm text-encre-douce">
          Une mise à jour est un run PARTIEL du même pipeline : même machine à états, même Tribunal,
          même fabrication (docs/15). Elle crée une nouvelle édition ; l'ancienne passe « remplacée
          » et n'est jamais supprimée. Ce qui n'a pas changé est réutilisé tel quel — c'est ce qui
          fait qu'une mise à jour d'un chapitre sur douze ne coûte qu'un douzième du quota.
        </p>
      </div>
    </div>
  );
}
