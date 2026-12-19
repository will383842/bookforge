import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BandeauErreur } from "@/components/ui";
import { identifiantValide } from "@/lib/depot-local";
import { lireAuteur } from "@/lib/auteurs/service";
import { Editeur } from "./editeur";

export const dynamic = "force-dynamic";

export default async function FicheAuteurPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  if (!identifiantValide(id)) notFound();
  const fiche = await lireAuteur(id);
  if (fiche === "absent") notFound();
  if (fiche === "illisible") {
    return (
      <BandeauErreur
        cause="Cette fiche ne peut pas être lue pour le moment."
        reparation="Rien n'a été déplacé ni effacé. Recharge la page dans un instant."
        action={
          <Link
            href={`/auteurs/${id}` as never}
            className="rounded-lg border border-bord bg-fond-carte px-4 py-2 text-sm font-medium"
          >
            Réessayer
          </Link>
        }
      />
    );
  }
  if (fiche === "abime") {
    return (
      <BandeauErreur
        cause="Cette fiche était illisible."
        reparation="Elle a été mise de côté sans être effacée (le fichier garde « abime » dans son nom). Retourne à la liste : les autres fiches sont intactes."
        action={
          <Link
            href="/auteurs"
            className="rounded-lg border border-bord bg-fond-carte px-4 py-2 text-sm font-medium"
          >
            ← Auteurs
          </Link>
        }
      />
    );
  }
  return <Editeur initiale={fiche} />;
}
