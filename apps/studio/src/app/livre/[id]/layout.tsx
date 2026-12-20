import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Badge, Bouton } from "@/components/ui";
import { Onglets } from "@/components/onglets";
import { enteteLivre } from "@/lib/donnees";
import { libelleLivre } from "@/lib/libelles";
import { EnteteLivreConsole } from "@/lib/livres/entete-livre";
import { origineEffective } from "@/lib/livres/serveur";

export const dynamic = "force-dynamic";

/**
 * La coque de l'atelier : l'identité du livre et ses onglets, une seule fois pour les
 * neuf sections (docs/14 §2). Chaque onglet rend SON contenu ; l'en-tête ne se recharge
 * pas d'un onglet à l'autre.
 */
export default async function LayoutLivre({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  // Un livre GitHub et un ancien livre ne se mélangent jamais : on choisit d'après l'origine.
  const origine = await origineEffective(id);
  if (origine === "invalide") notFound();
  if (origine === "github") return <EnteteLivreConsole id={id}>{children}</EnteteLivreConsole>;
  const livre = await enteteLivre(id);
  if (livre === null) notFound();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <Link href="/" className="text-sm text-encre-douce underline">
            ← Bibliothèque
          </Link>
          <h1 className="font-edition text-3xl font-semibold tracking-tight">{livre.title}</h1>
          {livre.subtitle !== null && <p className="text-encre-douce">{livre.subtitle}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Badge>{livre.moule}</Badge>
            <Badge>{livre.auteur}</Badge>
            <Badge ton={livre.statut === "published" ? "succes" : "neutre"}>
              {libelleLivre(livre.statut)}
            </Badge>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {livre.runEnCours !== null && (
            <Link href={`/run/${livre.runEnCours}`} data-testid="lien-generation">
              <Bouton variante="secondaire">Suivre la génération</Bouton>
            </Link>
          )}
          <Link href={`/livre/${id}/checkpoint`} data-testid="lien-checkpoint">
            <Bouton>Checkpoint final</Bouton>
          </Link>
        </div>
      </div>

      <Onglets bookId={id} />

      <div className="pt-2">{children}</div>
    </div>
  );
}
