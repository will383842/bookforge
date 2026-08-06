import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { chargerContexteMiseAJour } from "@/lib/donnees-mises-a-jour";
import { TYPES_DE_MISE_A_JOUR, typeDeMiseAJour } from "@/lib/mises-a-jour";
import { phraseDuRappel } from "@/lib/rappels";
import { MenuMisesAJour } from "./menu";
import { ReglageRappel } from "./rappel";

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
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactNode> {
  const { id } = await params;
  const contexte = await chargerContexteMiseAJour(id);
  if (contexte === null) notFound();

  // `?kind=` vient du bouton « mise à jour disponible » de la bibliothèque (docs/15 §3) :
  // la carte du run adapté s'ouvre directement. Une clé inconnue n'ouvre rien plutôt que
  // d'ouvrir la première au hasard.
  const demande = (await searchParams).kind;
  const kindDemande = typeof demande === "string" ? demande : null;
  const kindOuvert =
    kindDemande !== null && typeDeMiseAJour(kindDemande) !== undefined
      ? kindDemande
      : // Repli : un rappel échu ouvre le run ADAPTÉ même sans paramètre d'URL. L'écran reste
        // donc utile si le lien est recopié sans sa query, et le parcours de docs/15 §3 ne
        // dépend pas d'une chaîne de caractères qui traverse deux écrans.
        contexte.rappel.echu
        ? contexte.rappel.kindPropose
        : null;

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

      <ReglageRappel
        bookId={id}
        mois={contexte.rappel.mois}
        phrase={phraseDuRappel(contexte.rappel)}
      />

      <MenuMisesAJour
        bookId={id}
        types={TYPES_DE_MISE_A_JOUR}
        disponible={contexte.disponible}
        kindOuvert={kindOuvert}
      />
    </div>
  );
}
