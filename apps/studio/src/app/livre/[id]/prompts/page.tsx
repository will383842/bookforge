import type { ReactNode } from "react";
import { Badge, Carte, EtatVide } from "@/components/ui";
import { chargerPromptSet } from "@/lib/donnees";

export const dynamic = "force-dynamic";

/**
 * ONGLET PROMPTS (docs/14 §2) : « les 57 compilés, éditables, rapport de vérification ».
 *
 * Ce que cet onglet montre est le jeu GELÉ du run (docs/07 §4) — pas les gabarits du
 * dépôt. C'est la différence entre « voici ce que l'outil enverrait » et « voici ce qui a
 * réellement été envoyé pour CE livre », et c'est la seconde qui a une valeur d'audit.
 * L'édition des prompts est datée en D-032.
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

  const contenu = snapshot.content as {
    prompts?: { key: string; chars?: number; hash?: string }[];
    lint?: { ok?: boolean; findings?: unknown[] };
  } | null;
  const prompts = contenu?.prompts ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Badge ton="accent">{prompts.length} prompts gelés</Badge>
        <Badge ton={contenu?.lint?.ok === true ? "succes" : "alerte"}>
          {contenu?.lint?.ok === true
            ? "VÉRIF-PROMPTS : aucun défaut bloquant"
            : "VÉRIF-PROMPTS : voir le rapport"}
        </Badge>
        <span className="text-sm text-encre-douce">
          gelé le {new Date(snapshot.createdAt).toLocaleString("fr-FR")}
        </span>
      </div>

      <Carte>
        <ul className="divide-y divide-bord text-sm">
          {prompts.map((prompt) => (
            <li key={prompt.key} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <code>{prompt.key}</code>
              <span className="text-encre-douce">
                {prompt.chars !== undefined
                  ? `${prompt.chars.toLocaleString("fr-FR")} caractères`
                  : ""}
              </span>
            </li>
          ))}
        </ul>
      </Carte>
    </div>
  );
}
