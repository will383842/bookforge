import type { ReactNode } from "react";

/**
 * L'état « chargement » des écrans qui lisent le réseau (CONSOLE.md : forme grise de même
 * taille). Le titre est celui de l'écran : la page ne saute pas quand le contenu arrive.
 */
export function FormeGrise({ titre, lignes }: { titre: string; lignes: number }): ReactNode {
  return (
    <div className="space-y-8" role="status" aria-busy="true" data-testid="chargement">
      <h1 className="font-edition text-3xl font-semibold tracking-tight">{titre}</h1>
      <p className="text-sm text-encre-douce">Chargement…</p>
      <div className="space-y-3" aria-hidden="true">
        {Array.from({ length: lignes }, (_, i) => (
          <div
            key={i}
            className="h-16 rounded-[var(--radius-carte)] bg-fond-doux motion-safe:animate-pulse"
          />
        ))}
      </div>
    </div>
  );
}
