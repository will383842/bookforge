import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { EtiquetteEtat } from "@/components/ui";
import { OngletsConsole } from "./onglets-console";
import { lireUnLivre } from "./serveur";

/** Le haut de la page d'un livre GitHub : titre, état, onglets. Sans base locale. */
export async function EnteteLivreConsole({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}): Promise<ReactNode> {
  const lecture = await lireUnLivre(id);
  if (!lecture.ok && lecture.code === "introuvable") notFound();
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link href="/" className="text-base text-encre-douce underline">
          ← Mes livres
        </Link>
        <h1
          className="font-edition text-3xl font-semibold tracking-tight"
          data-testid="titre-livre"
        >
          {lecture.ok ? lecture.etat.titre : "Livre"}
        </h1>
        {lecture.ok && lecture.etat.sousTitre !== null && (
          <p className="text-encre-douce">{lecture.etat.sousTitre}</p>
        )}
        {lecture.ok && <EtiquetteEtat etat={lecture.etat.etat} />}
      </div>
      <OngletsConsole bookId={id} />
      <div className="pt-2">{children}</div>
    </div>
  );
}
