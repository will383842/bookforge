import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Badge, Carte, EtatVide } from "@/components/ui";
import { urlDuFichier } from "@/lib/url-fichier";
import { Apercu } from "@/components/apercu";
import { VuesCouverture } from "./vues";
import { ImporterFond } from "./importer";
import { chargerEditions, chargerQuatrieme, enteteLivre } from "@/lib/donnees";
import { lireCouverture } from "@/lib/couverture";

export const dynamic = "force-dynamic";

/**
 * ONGLET COUVERTURE (docs/14 §2, docs/11 §3-§4) : « deux vues commutables — face avant
 * avec aperçu Amazon et vignette 80 px, full-wrap déplié avec 4e éditable, zones de
 * sécurité et emplacement du code-barres matérialisés ».
 *
 * Les zones sont dessinées à l'ÉCHELLE de la géométrie réelle, pas illustrées : la seule
 * question qui compte devant cet écran est « est-ce que quelque chose d'important tombe
 * dans la rogne ou sous le code-barres ? », et une figure décorative ne permet pas d'y
 * répondre. L'ÉDITION du texte de 4e reste datée en D-032 ; sa RELECTURE est ici, parce que
 * docs/14 §2 est formel : « la 4e se relit là, pas ailleurs ».
 */
export default async function OngletCouverture({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const [livre, editions, quatrieme] = await Promise.all([
    enteteLivre(id),
    chargerEditions(id),
    chargerQuatrieme(id),
  ]);

  const couvertures = editions.flatMap((edition) =>
    edition.covers.map((cover) => ({ edition, cover, composition: lireCouverture(cover.layers) })),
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
    <div className="space-y-8">
      {couvertures.map(({ edition, cover, composition }) => (
        <section key={cover.id} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-edition text-xl">
              Édition {edition.language} · {edition.versionLabel}
            </h2>
            <Badge ton={composition === null ? "danger" : "accent"}>
              {composition === null ? "composition illisible" : composition.direction}
            </Badge>
          </div>

          {/*
            LA RÉSERVE, au-dessus de la couverture et pas en note de bas de page : elle dit
            que ce qu'on regarde n'est pas ce qui sera imprimé. La lire APRÈS avoir jugé la
            couverture serait la lire trop tard.
          */}
          {composition?.reserve !== null && composition?.reserve !== undefined && (
            <p
              role="status"
              data-testid={`reserve-couverture-${cover.id}`}
              className="flex items-start gap-2 rounded-lg border border-alerte/40 bg-alerte-doux px-4 py-3 text-sm text-alerte"
            >
              <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
              {composition.reserve}
            </p>
          )}

          {composition === null ? (
            <Carte className="border-alerte/40 bg-alerte-doux">
              <p className="text-sm text-alerte">
                La composition enregistrée pour cette édition n'a pas la forme que produit la
                fabrication : ni géométrie exploitable, ni compte de pages. Rien n'est affiché
                plutôt qu'une couverture inventée — relancez la composition de couverture.
              </p>
            </Carte>
          ) : (
            <VuesCouverture
              titre={livre?.title ?? "Sans titre"}
              auteur={livre?.auteur ?? ""}
              composition={composition}
              fullWrap={
                <Apercu
                  // Le PNG du full-wrap n'entre dans `exports` que depuis D-098 : sur une
                  // composition archivée avant, on le retrouve à côté du PDF — les deux
                  // sont écrits ensemble, par le même code.
                  chemin={
                    composition.fichiers.fullWrapPng ??
                    composition.fichiers.fullWrapPdf?.replace(/\.pdf$/, ".png") ??
                    null
                  }
                  alt={`Full-wrap déplié de « ${livre?.title ?? "ce livre"} » : 4e, dos et face`}
                  className="w-full rounded border border-bord"
                  absent="full-wrap non rendu"
                />
              }
              apercuFace={
                <Apercu
                  chemin={cover.finalAsset?.filePath ?? composition.fichiers.ebookJpg ?? null}
                  alt={`Face avant de « ${livre?.title ?? "ce livre"} »`}
                  className="h-full w-full rounded"
                  absent="face avant non rendue"
                />
              }
              vignette={
                <Apercu
                  chemin={cover.finalAsset?.filePath ?? composition.fichiers.ebookJpg ?? null}
                  alt="Vignette de recherche, 80 pixels de large"
                  className="h-32 w-20 rounded border border-bord"
                  absent={livre?.title ?? ""}
                />
              }
              quatrieme={quatrieme}
            />
          )}

          {/*
            L'IMPORT, sous les vues et non au-dessus : on ne remplace une couverture
            qu'après avoir regardé celle qu'on a. Le placer en tête inviterait à écraser
            avant d'avoir vu.
          */}
          <ImporterFond
            bookId={id}
            editionId={edition.id}
            libelleEdition={`${edition.language} · ${edition.versionLabel}`}
          />

          {composition !== null && Object.keys(composition.fichiers).length > 0 && (
            <Carte>
              <ul className="space-y-1 text-sm">
                {Object.entries(composition.fichiers).map(([nom, chemin]) => (
                  <li key={nom} className="flex flex-wrap items-baseline gap-2">
                    <span className="min-w-32 font-medium">{nom}</span>
                    <code className="break-all text-xs text-encre-douce">{chemin}</code>
                    <a
                      href={urlDuFichier(chemin)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-accent underline"
                    >
                      ouvrir
                    </a>
                  </li>
                ))}
              </ul>
            </Carte>
          )}
        </section>
      ))}
    </div>
  );
}
