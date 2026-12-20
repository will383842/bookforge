import type { ReactNode } from "react";
import { Badge, Carte, EtatVide } from "@/components/ui";
import { Feuilleter } from "@/components/feuilleter";
import { chargerEditions } from "@/lib/donnees";
import { libelleEdition, libelleExport } from "@/lib/libelles";
import { urlDuFichier } from "@/lib/url-fichier";

export const dynamic = "force-dynamic";

/**
 * ONGLET EXPORTS (docs/14 §2) : « les fichiers produits, leur poids, leurs contrôles ».
 *
 * Un export sans son résultat de contrôle n'est pas une information exploitable : c'est
 * `epubcheckOk` qui dit si le fichier passera KDP. Un contrôle NON EXÉCUTÉ est affiché
 * comme tel — jamais comme un succès (doctrine du projet : « un contrôle absent n'est pas
 * un contrôle vert »).
 */
export default async function OngletExports({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const editions = await chargerEditions(id);
  const avecExports = editions.filter((edition) => edition.exports.length > 0);

  if (avecExports.length === 0) {
    return (
      <EtatVide
        titre="Aucun fichier produit"
        explication="La fabrication produit l'EPUB, le PDF intérieur et les couvertures une fois le manuscrit validé."
      />
    );
  }

  return (
    <div className="space-y-6">
      {avecExports.map((edition) => (
        <Carte key={edition.id} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-edition text-xl">
              Édition {edition.language} · {edition.versionLabel}
            </h2>
            <Badge ton={edition.status === "ready" ? "succes" : "neutre"}>
              {libelleEdition(edition.status)}
            </Badge>
          </div>

          <ul className="divide-y divide-bord">
            {edition.exports.map((fichier) => (
              <li key={fichier.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <span className="min-w-56 font-medium">{libelleExport(fichier.type)}</span>
                <span className="tabular-nums text-encre-douce">{poids(fichier.sizeBytes)}</span>
                {fichier.epubcheckOk === true && <Badge ton="succes">epubcheck : 0 erreur</Badge>}
                {fichier.epubcheckOk === false && <Badge ton="danger">epubcheck : refusé</Badge>}
                {fichier.epubcheckOk === null && fichier.type === "epub" && (
                  <Badge ton="alerte">epubcheck NON EXÉCUTÉ</Badge>
                )}
                {/* Anciens livres : les fichiers déjà exportés restent téléchargeables (3.8k).
                    La route `/fichier` ne sert que PDF, EPUB et images, sous `assets/` et `exports/`. */}
                {/\.(pdf|epub)$/i.test(fichier.filePath) && (
                  <a
                    href={urlDuFichier(fichier.filePath)}
                    download
                    data-testid="telecharger-export"
                    className="text-base font-bold text-accent-fort underline underline-offset-4"
                  >
                    Télécharger
                  </a>
                )}
                <code className="w-full break-all text-xs text-encre-douce">
                  {fichier.filePath}
                </code>
              </li>
            ))}
          </ul>

          {/*
            LE FEUILLETAGE, sous la liste des fichiers de l'édition.
            Cet écran disait le nom, le poids et les contrôles d'un PDF — c'est-à-dire tout
            sauf le livre. On pouvait livrer cinquante pages sans qu'aucun écran n'en ait
            jamais affiché une, et c'est exactement ce qui est arrivé jusqu'au 2026-08-09.
          */}
          {edition.exports
            .filter((fichier) => fichier.filePath.toLowerCase().endsWith(".pdf"))
            .map((fichier) => (
              <Feuilleter
                key={`feuilleter-${fichier.id}`}
                chemin={fichier.filePath}
                titre={libelleExport(fichier.type)}
                // La couverture dépliée est un full-wrap : deux fois plus large que haute,
                // dos compris. La cadrer au ratio d'une page intérieure la comprimerait.
                ratio={fichier.type.includes("cover") ? 2 : 6 / 9}
              />
            ))}
        </Carte>
      ))}
    </div>
  );
}

function poids(octets: number): string {
  const mo = octets / (1024 * 1024);
  if (mo >= 1) return `${mo.toFixed(1)} Mo`;
  return `${Math.round(octets / 1024)} Ko`;
}
