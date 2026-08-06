import type { ReactNode } from "react";
import { promptSnapshotContentSchema } from "@bookforge/shared";
import { Badge, Carte, EtatVide } from "@/components/ui";
import { chargerPromptSet } from "@/lib/donnees";

export const dynamic = "force-dynamic";

/**
 * ONGLET PROMPTS (docs/14 §2) : « les 57 compilés, éditables, rapport de vérification ».
 *
 * Ce que cet onglet montre est le jeu GELÉ du run (docs/07 §4) — pas les gabarits du
 * dépôt. C'est la différence entre « voici ce que l'outil enverrait » et « voici ce qui a
 * réellement été envoyé pour CE livre », et c'est la seconde qui a une valeur d'audit.
 *
 * Le contenu passe par `promptSnapshotContentSchema`, son schéma miroir. La version
 * précédente le castait vers une forme inventée (`{key, chars}`, `lint.ok`) : sur un
 * snapshot réel, aucun champ ne correspondait, la liste était vide et le badge annonçait
 * « voir le rapport » quoi qu'il arrive. Un vert menteur à l'envers — l'écran alertait
 * toujours, donc son alerte ne voulait plus rien dire.
 *
 * L'ÉDITION des prompts est datée en D-032.
 */
export default async function OngletPrompts({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const snapshot = await chargerPromptSet(id);

  if (snapshot === null) {
    return (
      <EtatVide
        titre="Aucun jeu de prompts gelé"
        explication="Le jeu de prompts est figé au lancement d'un run : il devient la trace exacte de ce qui a produit ce livre."
      />
    );
  }

  const parse = promptSnapshotContentSchema.safeParse(snapshot.content);
  if (!parse.success) {
    return (
      <Carte className="border-alerte/40 bg-alerte-doux">
        <p className="text-sm text-alerte">
          Le jeu de prompts enregistré n'a pas la forme attendue (docs/07 §4) : il n'est pas affiché
          plutôt que de l'être à moitié. Détail : {parse.error.issues[0]?.message}
        </p>
      </Carte>
    );
  }

  const contenu = parse.data;
  const verification = contenu.verification;
  const edites = contenu.prompts.filter((prompt) => prompt.editedByUser);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Badge ton="accent">{contenu.prompts.length} prompts gelés</Badge>
        {verification === undefined ? (
          <Badge ton="alerte">VÉRIF-PROMPTS : NON EXÉCUTÉ</Badge>
        ) : (
          <>
            <Badge ton={verification.linterPassed ? "succes" : "danger"}>
              Linter : {verification.linterPassed ? "aucun défaut bloquant" : "refusé"}
            </Badge>
            <Badge ton={verification.judgePassed ? "succes" : "danger"}>
              Juge des prompts : {verification.judgePassed ? "accepté" : "refusé"}
            </Badge>
          </>
        )}
        {edites.length > 0 && <Badge>{edites.length} édité(s) par vous</Badge>}
        <span className="text-sm text-encre-douce">
          gelé le {new Date(contenu.frozenAt).toLocaleString("fr-FR")}
        </span>
      </div>

      {verification !== undefined && verification.corrections.length > 0 && (
        <Carte className="space-y-2">
          <h2 className="font-medium">Corrections demandées par la vérification</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm text-encre-douce">
            {verification.corrections.map((correction, rang) => (
              <li key={rang}>
                {typeof correction === "string" ? correction : JSON.stringify(correction)}
              </li>
            ))}
          </ul>
        </Carte>
      )}

      <Carte className="p-0">
        <ul className="divide-y divide-bord text-sm">
          {contenu.prompts.map((prompt) => (
            <li key={prompt.templateKey} className="space-y-1 px-5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <code className="font-medium">{prompt.templateKey}</code>
                <span className="flex flex-wrap items-center gap-2 text-encre-douce">
                  <Badge>v{prompt.templateVersion}</Badge>
                  <Badge>{prompt.model}</Badge>
                  {prompt.editedByUser && <Badge ton="accent">édité</Badge>}
                  <span className="tabular-nums">
                    {prompt.content.length.toLocaleString("fr-FR")} caractères
                  </span>
                </span>
              </div>
              <details>
                <summary className="cursor-pointer text-xs text-accent">
                  Voir le prompt exact envoyé
                </summary>
                <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-fond-doux p-3 text-xs">
                  {prompt.content}
                </pre>
              </details>
            </li>
          ))}
        </ul>
      </Carte>
    </div>
  );
}
