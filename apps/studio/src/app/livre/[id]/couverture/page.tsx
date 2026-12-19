import type { ReactNode } from "react";
import Link from "next/link";
import { createHash } from "node:crypto";
import { BookImage } from "lucide-react";
import { chargerDemande, chargerEtat, urlCouverture } from "@/lib/couverture-console/donnees";
import { lireCotesImage } from "@/lib/couverture-console/controle-image";
import { lireImageGardee } from "@/lib/couverture-console/depot-image";
import { BandeauErreur, Bouton, EtatVide, HorsLigne } from "@/components/ui";
import { OngletCouvertureAncien } from "./page-ancienne";
import { BlocDemande } from "./demande";
import { BlocDepot } from "./depot";
import { BlocVues } from "./vues-couverture";

export const dynamic = "force-dynamic";

/**
 * ONGLET COUVERTURE. Un ancien livre (base locale) garde l'écran et l'import d'avant ;
 * un livre de la console reçoit les trois blocs : la demande à copier, le dépôt de l'image,
 * les vues face et dépliée. Les deux ne se mélangent jamais.
 */
export default async function OngletCouverture({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const lecture = await chargerEtat(id);
  if (lecture.statut === "ancien") return <OngletCouvertureAncien params={params} />;
  if (lecture.statut === "erreur") {
    return (
      <BandeauErreur
        cause={lecture.message}
        reparation="Rien n'est perdu. Réessaie dans un instant."
        action={
          <Link href={`/livre/${id}/couverture`}>
            <Bouton variante="secondaire">Réessayer</Bouton>
          </Link>
        }
      />
    );
  }
  const { etat } = lecture;
  const [demande, gardee] = await Promise.all([chargerDemande(etat), lireImageGardee(etat.id)]);
  const date =
    lecture.lueLe === null
      ? undefined
      : new Date(lecture.lueLe).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });

  return (
    <div className="space-y-6">
      <h1 className="sr-only">Couverture du livre</h1>
      {lecture.horsLigne && <HorsLigne derniereMiseAJour={date} />}
      {!lecture.horsLigne && lecture.depuisCache && date !== undefined && (
        <p className="text-sm text-encre-douce" data-testid="donnee-ancienne">
          Donnée ancienne : dernière lecture le {date}. Toute demande est vérifiée en ligne avant
          d'être envoyée.
        </p>
      )}
      {etat.demandeImage === null && etat.couverture === null && gardee === null && (
        <EtatVide
          icone={BookImage}
          titre="La couverture n'est pas encore à faire"
          explication="La demande d'image apparaît ici dès que le moteur l'a écrite."
        />
      )}
      <BlocDemande demande={demande} />
      <BlocDepot livre={etat.id} cotes={demande.statut === "ok" ? demande.cotes : null} />
      <BlocVues
        livre={etat.id}
        urlFace={etat.couverture === null ? null : urlCouverture(etat.id)}
        imageGardee={
          gardee === null
            ? null
            : {
                format: gardee.format,
                version: createHash("sha1").update(gardee.octets).digest("hex").slice(0, 12),
                largeurPx: lireCotesImage(gardee.octets)?.largeurPx ?? 0,
                hauteurPx: lireCotesImage(gardee.octets)?.hauteurPx ?? 0,
              }
        }
      />
    </div>
  );
}
