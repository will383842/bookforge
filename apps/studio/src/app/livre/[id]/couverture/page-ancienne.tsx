import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Badge, Carte, EtatVide } from "@/components/ui";
import { urlDuFichier } from "@/lib/url-fichier";
import { Apercu } from "@/components/apercu";
import { VuesCouverture } from "./vues";
import { ImporterFond } from "./importer";
import { chargerEditions, chargerQuatrieme, enteteLivre } from "@/lib/donnees";
import { lireCouverture } from "@/lib/couverture";
import { nomDeLangue } from "@/lib/libelles";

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
export async function OngletCouvertureAncien({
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

  /**
   * UNE SECTION PAR ÉDITION — y compris celles qui n'ont PAS encore de couverture (D-100).
   *
   * L'écran parcourait les COUVERTURES : une édition sans couverture composée n'existait
   * donc pas sur cette page, et avec elle disparaissait son formulaire d'import. Sur un
   * livre traduit, l'édition anglaise n'a pas de `CoverDesign` tant que rien ne l'a
   * composée — il était par conséquent IMPOSSIBLE de lui importer une couverture, alors
   * que c'est exactement le geste qui lui en donnerait une. Le vide est un état à montrer,
   * pas une raison de masquer l'édition.
   *
   * On garde la couverture la plus récente de chaque édition ; les versions antérieures
   * ne sont pas des couvertures « en plus », ce sont d'anciennes compositions de la même.
   */
  const sections = editions.map((edition) => {
    const cover = edition.covers[0];
    return {
      edition,
      cover: cover ?? null,
      composition: cover === undefined ? null : lireCouverture(cover.layers),
    };
  });

  if (sections.length === 0) {
    return (
      <EtatVide
        titre="La couverture n'est pas encore composée"
        explication="Elle est composée après le manuscrit, sur le nombre de pages estimé, puis re-validée contre le PDF intérieur réel."
      />
    );
  }

  return (
    <div className="space-y-8">
      {sections.map(({ edition, cover, composition }) => (
        <section key={edition.id} className="space-y-4">
          {/*
            LA LANGUE EN TOUTES LETTRES, et en tête (D-100). Le titre disait « Édition en ·
            1.2 » : sur un livre traduit, deux couvertures se suivaient sur la page sans
            que rien ne dise laquelle est laquelle — un code de deux lettres au milieu
            d'une ligne ne se lit pas comme une identité. La langue est ce qui distingue
            ces blocs ; elle passe donc devant, en mot, dans un badge.
          */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex flex-wrap items-center gap-2 font-edition text-xl">
              <Badge ton="accent" data-testid={`langue-couverture-${edition.id}`}>
                {nomDeLangue(edition.language)}
              </Badge>
              <span>Couverture — version {edition.versionLabel}</span>
            </h2>
            <Badge ton={cover === null ? "neutre" : composition === null ? "danger" : "neutre"}>
              {cover === null
                ? "aucune couverture"
                : composition === null
                  ? "composition illisible"
                  : composition.direction}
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
              data-testid={`reserve-couverture-${edition.id}`}
              className="flex items-start gap-2 rounded-lg border border-alerte/40 bg-alerte-doux px-4 py-3 text-sm text-alerte"
            >
              <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
              {composition.reserve}
            </p>
          )}

          {cover === null ? (
            <Carte className="space-y-2">
              <p className="text-sm text-encre-douce">
                Cette édition n'a pas encore de couverture composée. Elle en recevra une à la
                prochaine fabrication — ou tout de suite, si vous en importez une ci-dessous :
                l'import déclenche la composition et la refabrication de ses fichiers.
              </p>
            </Carte>
          ) : composition === null ? (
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
                  chemin={cover?.finalAsset?.filePath ?? composition.fichiers.ebookJpg ?? null}
                  alt={`Face avant de « ${livre?.title ?? "ce livre"} »`}
                  className="h-full w-full rounded"
                  absent="face avant non rendue"
                />
              }
              vignette={
                <Apercu
                  chemin={cover?.finalAsset?.filePath ?? composition.fichiers.ebookJpg ?? null}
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
          {livre?.archive === true ? (
            <p className="text-sm text-encre-douce" data-testid="couverture-archivee">
              Ce livre est archivé. Restaure-le pour changer sa couverture.
            </p>
          ) : (
            <ImporterFond
              bookId={id}
              editionId={edition.id}
              libelleEdition={`${nomDeLangue(edition.language).toLowerCase()} · ${edition.versionLabel}`}
            />
          )}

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
