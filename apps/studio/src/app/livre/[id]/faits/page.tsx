import type { ReactNode } from "react";
import { Badge, Carte, EtatVide } from "@/components/ui";
import { chargerFaits } from "@/lib/donnees";
import { DecisionFait } from "./decision-fait";

export const dynamic = "force-dynamic";

/**
 * ONGLET FAITS (docs/14 §2) : « les faits critiques à valider — N.1 ».
 *
 * N.1 : « une source sans URL n'est pas une source ». Chaque fait affiche donc SA source
 * cliquable et sa citation exacte : c'est ce qui permet de valider en dix secondes au
 * lieu de croire sur parole.
 */
export default async function OngletFaits({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const faits = await chargerFaits(id);

  if (faits.length === 0) {
    return (
      <EtatVide
        titre="Aucun fait relevé"
        explication="La phase de recherche extrait les faits avec leur source ; les faits critiques vous seront soumis avant publication."
      />
    );
  }

  const critiques = faits.filter((fait) => fait.critical);

  return (
    <div className="space-y-6">
      <p className="text-sm text-encre-douce">
        {faits.length} fait{faits.length > 1 ? "s" : ""} sourcé{faits.length > 1 ? "s" : ""} ·{" "}
        {critiques.filter((fait) => fait.humanApproved === null).length} critique
        {critiques.filter((fait) => fait.humanApproved === null).length > 1 ? "s" : ""} encore à
        valider · {faits.filter((fait) => fait.crossChecked).length} recoupé
        {faits.filter((fait) => fait.crossChecked).length > 1 ? "s" : ""} par une seconde source
      </p>

      <ul className="space-y-3">
        {faits.map((fait) => (
          <li key={fait.id}>
            <Carte className="space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <p className="max-w-prose font-medium">{fait.claim}</p>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {fait.critical && <Badge ton="alerte">Critique</Badge>}
                  {fait.crossChecked && <Badge ton="succes">Recoupé</Badge>}
                  <Badge>Fiabilité {fait.reliability}/5</Badge>
                </div>
              </div>
              {fait.sourceQuote !== null && (
                <blockquote className="border-l-2 border-bord pl-3 text-sm italic text-encre-douce">
                  « {fait.sourceQuote} »
                </blockquote>
              )}
              <p className="text-sm">
                <a
                  href={fait.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-accent underline"
                >
                  {fait.sourceTitle}
                </a>
                {fait.sourceDate !== null && (
                  <span className="text-encre-douce"> · {fait.sourceDate}</span>
                )}
              </p>

              {/* N.1 : le fait critique attend une décision HUMAINE. L'onglet affichait
                  l'état sans offrir le geste — le fait restait éternellement non validé. */}
              {fait.critical && (
                <DecisionFait bookId={id} factId={fait.id} etat={fait.humanApproved} />
              )}
            </Carte>
          </li>
        ))}
      </ul>
    </div>
  );
}
