import type { ReactNode } from "react";
import { Badge, Carte, EtatVide } from "@/components/ui";
import { chargerEditions } from "@/lib/donnees";
import { libelleEdition } from "@/lib/libelles";
import { Publication } from "./publication";

export const dynamic = "force-dynamic";

/**
 * ONGLET ÉDITIONS (docs/14 §2, docs/15) : « l'historique des versions, le changelog, le
 * retour de publication ».
 *
 * Ce que cet onglet rend visible et qu'aucun autre ne montre : le CODE DE CAMPAGNE. Il est
 * imprimé dans des exemplaires papier (docs/15 §2 bis) — donc irrévocable. L'afficher ici
 * est la seule façon de rattacher un QR trouvé dans un livre à l'édition qui l'a produit.
 */
export default async function OngletEditions({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const editions = await chargerEditions(id);

  if (editions.length === 0) {
    return (
      <EtatVide
        titre="Aucune édition"
        explication="Une édition naît quand la fabrication démarre : elle porte une langue, un numéro de version et son propre lot de fichiers."
      />
    );
  }

  return (
    <ul className="space-y-4">
      {editions.map((edition) => (
        <li key={edition.id}>
          <Carte className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-edition text-xl">
                {edition.language} · version {edition.versionLabel}
              </h2>
              <div className="flex flex-wrap gap-2">
                <Badge ton={edition.status === "published" ? "succes" : "neutre"}>
                  {libelleEdition(edition.status)}
                </Badge>
                {edition.publishedAt !== null && (
                  <Badge ton="accent">
                    publiée le {new Date(edition.publishedAt).toLocaleDateString("fr-FR")}
                  </Badge>
                )}
              </div>
            </div>

            {edition.changelog !== null && (
              <p className="max-w-prose text-sm text-encre-douce">{edition.changelog}</p>
            )}

            <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <Champ terme="Code de campagne" valeur={edition.campaignCode} mono />
              <Champ
                terme="Page du site"
                valeur={
                  edition.webPublishedAt === null
                    ? null
                    : `en ligne depuis le ${new Date(edition.webPublishedAt).toLocaleDateString("fr-FR")}`
                }
              />
              <Champ
                terme="Fiche Amazon"
                valeur={edition.amazonUrl}
                lien={edition.amazonUrl ?? undefined}
              />
              <Champ terme="ASIN" valeur={edition.asin} mono />
            </dl>

            {/* L'ÉCRAN « PUBLICATION » de docs/15 §2 bis, par édition : ce sont les seules
                données du livre qui ne peuvent pas être fabriquées — Amazon les attribue
                après coup — et le code de campagne, lui, n'est PAS modifiable : des
                exemplaires papier circulent avec ce QR imprimé. */}
            <details className="rounded-lg border border-bord p-4">
              <summary className="cursor-pointer text-sm font-medium text-accent">
                Publication — saisir le retour d'Amazon et du site
              </summary>
              <div className="mt-4">
                <Publication
                  bookId={id}
                  editionId={edition.id}
                  asin={edition.asin}
                  amazonUrl={edition.amazonUrl}
                  printIsbn={edition.printIsbn}
                  webEnLigne={edition.webPublishedAt !== null}
                />
              </div>
            </details>

            <p className="text-xs text-encre-douce">
              {edition.exports.length} fichier{edition.exports.length > 1 ? "s" : ""} ·{" "}
              {edition.covers.length} couverture{edition.covers.length > 1 ? "s" : ""} · créée le{" "}
              {new Date(edition.createdAt).toLocaleString("fr-FR")}
            </p>
          </Carte>
        </li>
      ))}
    </ul>
  );
}

function Champ({
  terme,
  valeur,
  mono,
  lien,
}: {
  terme: string;
  valeur: string | null;
  mono?: boolean;
  lien?: string;
}): ReactNode {
  return (
    <div>
      <dt className="text-encre-douce">{terme}</dt>
      <dd className={mono === true ? "break-all font-mono text-xs" : "break-all"}>
        {valeur === null ? (
          <span className="text-encre-douce">— pas encore attribué —</span>
        ) : lien !== undefined ? (
          <a href={lien} target="_blank" rel="noreferrer" className="text-accent underline">
            {valeur}
          </a>
        ) : (
          valeur
        )}
      </dd>
    </div>
  );
}
