import type { ReactNode } from "react";
import { Badge, Carte, EtatVide } from "@/components/ui";
import { chargerEditions } from "@/lib/donnees";

export const dynamic = "force-dynamic";

/**
 * ONGLET COUVERTURE (docs/14 §2, docs/11 §3-§4) : « deux vues commutables — face avant
 * avec aperçu Amazon et vignette 80 px, full-wrap déplié avec 4e éditable, zones de
 * sécurité et emplacement du code-barres matérialisés ».
 *
 * L'éditeur de couverture (drag/resize, choix de fond) est daté en D-032 ; ce que cet
 * onglet tient dès maintenant, c'est la VÉRITÉ de la composition : la géométrie réelle,
 * le compte de pages qui l'a fixée, et les fichiers réellement exportés.
 */
export default async function OngletCouverture({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const editions = await chargerEditions(id);
  const couvertures = editions.flatMap((edition) =>
    edition.covers.map((cover) => ({ edition, cover })),
  );

  if (couvertures.length === 0) {
    return (
      <EtatVide
        titre="La couverture n'est pas encore composée"
        explication="Elle est composée après le manuscrit, sur le nombre de pages estimé, puis re-validée contre le PDF intérieur réel."
      />
    );
  }

  return (
    <div className="space-y-6">
      {couvertures.map(({ edition, cover }) => {
        const layers = cover.layers as {
          geometry?: {
            widthMm?: number;
            heightMm?: number;
            spineMm?: number;
            spineTextAllowed?: boolean;
          };
          pageCountReference?: number;
          direction?: string;
          exports?: Record<string, string>;
        } | null;
        return (
          <Carte key={cover.id} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-edition text-xl">
                Édition {edition.language} · {edition.versionLabel}
              </h2>
              <Badge ton="accent">{layers?.direction ?? "direction inconnue"}</Badge>
            </div>

            <dl className="grid gap-3 text-sm sm:grid-cols-4">
              <Cote terme="Largeur" valeur={format(layers?.geometry?.widthMm)} />
              <Cote terme="Hauteur" valeur={format(layers?.geometry?.heightMm)} />
              <Cote terme="Dos" valeur={format(layers?.geometry?.spineMm)} />
              <Cote
                terme="Texte de dos"
                valeur={layers?.geometry?.spineTextAllowed === true ? "autorisé" : "interdit"}
              />
            </dl>

            <p className="rounded-lg bg-fond-doux px-4 py-3 text-sm text-encre-douce">
              Composée pour <strong>{layers?.pageCountReference ?? "?"} pages</strong>. La
              fabrication rejette la couverture si le PDF intérieur en compte un nombre différent :
              le dos serait faux à l'impression.
            </p>

            {layers?.exports !== undefined && (
              <ul className="space-y-1 text-sm">
                {Object.entries(layers.exports).map(([nom, chemin]) => (
                  <li key={nom} className="flex flex-wrap gap-2">
                    <span className="font-medium">{nom}</span>
                    <code className="text-xs text-encre-douce">{chemin}</code>
                  </li>
                ))}
              </ul>
            )}
          </Carte>
        );
      })}
    </div>
  );
}

function Cote({ terme, valeur }: { terme: string; valeur: string }): ReactNode {
  return (
    <div>
      <dt className="text-encre-douce">{terme}</dt>
      <dd className="font-medium tabular-nums">{valeur}</dd>
    </div>
  );
}

function format(valeur: number | undefined): string {
  return valeur === undefined ? "—" : `${valeur.toFixed(2)} mm`;
}
