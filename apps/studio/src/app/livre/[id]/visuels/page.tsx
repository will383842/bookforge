import type { ReactNode } from "react";
import { Badge, Bouton, Carte, EtatVide } from "@/components/ui";
import { Apercu } from "@/components/apercu";
import { urlDuFichier } from "@/lib/url-fichier";
import { chargerVisuels } from "@/lib/donnees";
import { libelleVisuel } from "@/lib/libelles";

export const dynamic = "force-dynamic";

/**
 * ONGLET VISUELS (docs/14 §2) : « galerie, régénérer / remplacer / uploader ».
 *
 * Chaque visuel affiche ce que J11 en a dit et si sa variante e-ink a été vérifiée : ce
 * sont les deux informations qui décident si l'image part en fabrication (docs/11 §1.4).
 */
export default async function OngletVisuels({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const visuels = await chargerVisuels(id);

  if (visuels.length === 0) {
    return (
      <EtatVide
        titre="Aucun visuel pour l'instant"
        explication="Les schémas et graphiques sont rendus localement après l'écriture, puis contrôlés par le Juge Visuel."
      />
    );
  }

  return (
    <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      {visuels.map((visuel) => (
        <li key={visuel.id}>
          <Carte className="flex h-full flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-medium">{visuel.figKey ?? "(sans clé)"}</h2>
              <Badge ton={visuel.approved ? "succes" : "alerte"}>
                {visuel.approved ? "Approuvé" : "En attente"}
              </Badge>
            </div>

            {/* Une « galerie » sans image n'est pas une galerie : c'est un inventaire.
                docs/14 §2 demande de regarder les visuels, et le Juge Visuel juge ce qui
                est ICI — pas ce que la ligne de base en dit. */}
            <a
              href={urlDuFichier(visuel.filePath)}
              target="_blank"
              rel="noreferrer"
              className="block"
            >
              <Apercu
                chemin={visuel.filePath}
                alt={visuel.altText ?? `Visuel ${visuel.figKey ?? visuel.type}`}
                className="h-40 w-full rounded border border-bord"
                absent="fichier non rendu"
              />
            </a>
            <dl className="space-y-1 text-sm text-encre-douce">
              <div className="flex gap-2">
                <dt>Type</dt>
                <dd className="font-medium text-encre">{libelleVisuel(visuel.type)}</dd>
              </div>
              <div className="flex gap-2">
                <dt>Source</dt>
                <dd className="font-medium text-encre">{libelleVisuel(visuel.source)}</dd>
              </div>
              <div className="flex gap-2">
                <dt>e-ink</dt>
                <dd className="font-medium text-encre">
                  {visuel.einkChecked ? "lisible en niveaux de gris" : "non vérifiée"}
                </dd>
              </div>
            </dl>
            {visuel.altText !== null && (
              <p className="text-sm text-encre-douce">
                <span className="font-medium">Alt :</span> {visuel.altText}
              </p>
            )}
            <div className="mt-auto flex gap-2">
              <Bouton variante="secondaire" disabled>
                Régénérer
              </Bouton>
              <Bouton variante="discret" disabled>
                Remplacer
              </Bouton>
            </div>
          </Carte>
        </li>
      ))}
    </ul>
  );
}
