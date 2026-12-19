"use client";

import type { ReactNode } from "react";
import { Component } from "react";
import { ErreurReessayer } from "./ui-interactif";

/**
 * Filet de la coque : si une page lève (souvent un service qui ne répond pas), la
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
        detail="Un souci est survenu sur cet écran. Le reste de la console marche : tu peux réessayer ou changer d'écran."
        onReessayer={() => {
          this.setState({ erreur: null });
          window.location.reload();
        }}
      />
    );
  }
}
