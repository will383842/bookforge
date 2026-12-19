import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Network } from "lucide-react";
import { identifiantCommande } from "@/lib/source";
import { chargerEtat, urlSchema } from "@/lib/couverture-console/donnees";
import { fichesSchemas } from "@/lib/couverture-console/schemas";
import { BandeauErreur, Bouton, EtatVide, HorsLigne } from "@/components/ui";
import { GrilleSchemas, type FicheAffichee } from "./grille";

export const dynamic = "force-dynamic";

/** ONGLET SCHÉMAS d'un livre de la console (tâche 3.8g). Les anciens livres gardent « Visuels ». */
export default async function OngletSchemas({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const lecture = await chargerEtat(id);
  if (lecture.statut === "ancien") redirect(`/livre/${id}/visuels`);
  if (lecture.statut === "erreur") {
    return (
      <BandeauErreur
        cause={lecture.message}
        reparation="Rien n'est perdu. Réessaie dans un instant."
        action={
          <Link href={`/livre/${id}/schemas`}>
            <Bouton variante="secondaire">Réessayer</Bouton>
          </Link>
        }
      />
    );
  }
  const { etat } = lecture;
  const fiches: FicheAffichee[] = fichesSchemas(etat).map((f) => ({
    ...f,
    url: f.aImage ? urlSchema(etat.id, f.id) : null,
    idCommande: identifiantCommande(),
  }));
  const date =
    lecture.lueLe === null
      ? undefined
      : new Date(lecture.lueLe).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });

  return (
    <div className="space-y-5">
      <h1 className="sr-only">Schémas du livre</h1>
      {lecture.horsLigne && <HorsLigne derniereMiseAJour={date} />}
      {!lecture.horsLigne && lecture.depuisCache && date !== undefined && (
        <p className="text-sm text-encre-douce" data-testid="donnee-ancienne">
          Donnée ancienne : dernière lecture le {date}. Toute demande est vérifiée en ligne avant
          d'être envoyée.
        </p>
      )}
      {fiches.length === 0 ? (
        <EtatVide
          icone={Network}
          titre="Ce livre n'a pas de schéma pour l'instant"
          explication="Les schémas apparaissent ici dès que le moteur les a dessinés."
        />
      ) : (
        <GrilleSchemas livre={etat.id} fiches={fiches} actionsActives={!lecture.horsLigne} />
      )}
    </div>
  );
}
