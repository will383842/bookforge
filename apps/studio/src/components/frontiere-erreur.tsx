"use client";

import type { ReactNode } from "react";
import { Component } from "react";
import { ErreurReessayer } from "./ui-interactif";

/**
 * Filet de la coque : si une page lève (typiquement parce que PostgreSQL est arrêté), la
 * coque reste affichée et on voit un message simple avec « Réessayer » — jamais une page
 * blanche. Les erreurs de contrôle de Next (redirection, 404) sont relancées telles quelles.
 */
interface Etat {
  erreur: Error | null;
}

/** Les erreurs de navigation de Next portent un `digest` qui commence par `NEXT_`. */
export function estErreurDeNavigation(erreur: unknown): boolean {
  if (typeof erreur !== "object" || erreur === null) return false;
  const digest = (erreur as { digest?: unknown }).digest;
  return typeof digest === "string" && digest.startsWith("NEXT_");
}

export class FrontiereErreur extends Component<{ children: ReactNode }, Etat> {
  override state: Etat = { erreur: null };

  static getDerivedStateFromError(erreur: Error): Etat {
    if (estErreurDeNavigation(erreur)) throw erreur;
    return { erreur };
  }

  override render(): ReactNode {
    if (this.state.erreur === null) return this.props.children;
    return (
      <ErreurReessayer
        cause="Cet écran n'a pas pu s'afficher"
        detail="Il a sans doute besoin de la base de données, qui ne répond pas. Le reste de la console marche."
        onReessayer={() => {
          this.setState({ erreur: null });
          window.location.reload();
        }}
      />
    );
  }
}
