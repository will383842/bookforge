import type { ReactNode } from "react";
import { blocsDeTexte } from "./texte";

/**
 * Un texte de livre, rendu en nœuds de texte React : jamais de HTML inséré, aucun
 * `dangerouslySetInnerHTML` (cadre commun, point 14).
 */
export function TexteLisible({ texte, testid }: { texte: string; testid?: string }): ReactNode {
  const blocs = blocsDeTexte(texte);
  if (blocs.length === 0) {
    return <p className="text-base text-encre-douce">Ce texte est vide.</p>;
  }
  return (
    <div className="space-y-4 text-lg leading-relaxed" data-testid={testid}>
      {blocs.map((b, i) =>
        b.type === "titre" ? (
          <h4 key={i} className="font-edition text-xl font-semibold">
            {b.texte}
          </h4>
        ) : b.type === "liste" ? (
          <ul key={i} className="list-disc space-y-1 pl-6">
            {b.elements.map((el, j) => (
              <li key={j}>{el}</li>
            ))}
          </ul>
        ) : (
          <p key={i} className="whitespace-pre-line">
            {b.texte}
          </p>
        ),
      )}
    </div>
  );
}
