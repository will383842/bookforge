import type { ReactNode } from "react";
import { Badge, Carte, EtatVide } from "@/components/ui";
import { chargerQualite } from "@/lib/donnees";
import { ArbitrageDuVerdict } from "./arbitrage";

export const dynamic = "force-dynamic";

/**
 * ONGLET QUALITÉ (docs/14 §2 et §3.5) : « le rapport du Tribunal, note par juge, avec les
 * reproches cités ».
 *
 * L'exigence UX 5 est précise : « chaque note est cliquable vers le reproche cité ». Un
 * score sans citation est une opinion ; avec la citation, c'est une preuve qu'on peut
 * contester. Les charges sont donc dépliées SOUS la note, pas cachées derrière un lien.
 */
export default async function OngletQualite({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const cibles = await chargerQualite(id);

  if (cibles.length === 0) {
    return (
      <EtatVide
        titre="Le Tribunal n'a pas encore siégé"
        explication="Chaque chapitre est jugé dès qu'il est écrit ; le manuscrit entier passe ensuite devant un jury complet."
      />
    );
  }

  const recales = cibles.filter((cible) => !cible.passed);
  const moyenne = cibles.reduce((total, cible) => total + cible.score, 0) / cibles.length;

  return (
    <div className="space-y-6">
      {/* LA SYNTHÈSE — taille CONSTANTE, quel que soit le nombre de chapitres.
          L'exigence UX 5 veut un rapport « lisible en moins de deux minutes » : une page
          qui déplie tous les verdicts de douze chapitres jugés par dix-sept juges ne l'est
          pas, et le test qui la bornait ne passait que parce que la scène est minuscule.
          Le détail vit maintenant sous des replis. */}
      <Carte className="space-y-3" data-testid="synthese-qualite">
        <div className="flex flex-wrap items-baseline gap-6">
          <p className="text-sm text-encre-douce">
            Note moyenne{" "}
            <span className="font-edition text-3xl tabular-nums text-encre">
              {moyenne.toFixed(2)}
            </span>
          </p>
          <p className="text-sm text-encre-douce">
            {cibles.length} cible{cibles.length > 1 ? "s" : ""} jugée{cibles.length > 1 ? "s" : ""}
          </p>
          <p className={recales.length > 0 ? "text-sm text-alerte" : "text-sm text-succes"}>
            {/* « en attente de réécriture » affirmait un futur que cet écran ne connaît
                pas : les réécritures n'existent que pendant les boucles du run, et un
                livre au checkpoint n'attend plus personne. On dit le FAIT — sous le
                seuil — et le geste possible, rien d'autre (D-086 bis). */}
            {recales.length === 0
              ? "toutes acceptées — seuil atteint ou arbitrage humain"
              : `${recales.length} sous le seuil sans arbitrage — détail ci-dessous`}
          </p>
        </div>
        {recales.length > 0 && (
          <ul className="space-y-1 text-sm">
            {recales.map((cible) => (
              <li key={`recale-${cible.targetId}`}>
                <a href={`#cible-${cible.targetId}`} className="text-alerte underline">
                  {cible.libelle} — {cible.score.toFixed(2)}
                </a>
              </li>
            ))}
          </ul>
        )}
      </Carte>

      {cibles.map((cible) => (
        <Carte
          key={`${cible.targetType}:${cible.targetId}`}
          id={`cible-${cible.targetId}`}
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-edition text-xl">{cible.libelle}</h2>
              <p className="text-sm text-encre-douce">
                boucle {cible.boucle} · {cible.language} · {cible.verdicts.length} juge
                {cible.verdicts.length > 1 ? "s" : ""}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge ton={cible.passed ? "succes" : "alerte"}>
                {cible.aRejuger ? "À rejuger" : cible.passed ? "Accepté" : "Recalé"}
              </Badge>
              <span className="font-edition text-2xl tabular-nums">{cible.score.toFixed(2)}</span>
            </div>
          </div>

          <ul className="divide-y divide-bord">
            {cible.verdicts.map((verdict) => (
              <li key={verdict.id} className="py-3">
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-3 text-sm">
                    <code className="font-medium">{verdict.judgeKey}</code>
                    <span
                      className={
                        verdict.passed ? "tabular-nums text-succes" : "tabular-nums text-alerte"
                      }
                    >
                      {verdict.score.toFixed(1)}
                    </span>
                    {verdict.perime && <Badge ton="alerte">Ancien texte</Badge>}
                    {verdict.humanOverride && <Badge ton="accent">Arbitrage humain</Badge>}
                    <span className="text-encre-douce">
                      {verdict.charges.length === 0
                        ? "aucun reproche"
                        : `${verdict.charges.length} reproche${verdict.charges.length > 1 ? "s" : ""} cité${verdict.charges.length > 1 ? "s" : ""}`}
                    </span>
                  </summary>

                  {verdict.charges.length > 0 && (
                    <ol className="mt-3 space-y-3 pl-1">
                      {verdict.charges.map((charge, rang) => (
                        <li key={rang} className="space-y-1 border-l-2 border-bord pl-3 text-sm">
                          <p className="flex flex-wrap items-center gap-2">
                            <Badge ton={charge.gravite === "majeur" ? "danger" : "alerte"}>
                              {charge.gravite}
                            </Badge>
                            <span className="font-medium">{charge.critere}</span>
                            <span className="text-encre-douce">{charge.ou}</span>
                          </p>
                          <blockquote className="italic text-encre-douce">
                            « {charge.citation} »
                          </blockquote>
                          <p>{charge.probleme}</p>
                          {charge.correction !== null && (
                            <p className="text-encre-douce">
                              <span className="font-medium">Correction attendue :</span>{" "}
                              {charge.correction}
                            </p>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}

                  {/* Le geste que docs/08 §2.3 promet, sur les seuls verdicts où il a un
                      sens : un refus que personne n'a encore tranché. L'offrir sur un
                      verdict accepté serait une invitation à défaire ce qui va bien. */}
                  {!verdict.passed && !verdict.humanOverride && (
                    <ArbitrageDuVerdict
                      bookId={id}
                      verdictId={verdict.id}
                      judgeKey={verdict.judgeKey}
                      score={verdict.score}
                    />
                  )}
                </details>
              </li>
            ))}
          </ul>
        </Carte>
      ))}
    </div>
  );
}
