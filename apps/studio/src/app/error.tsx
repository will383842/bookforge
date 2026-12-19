"use client";

import type { ReactNode } from "react";
import { ErreurReessayer } from "@/components/ui-interactif";

/**
 * Filet de Next pour une page qui lève : la coque reste, un message simple et « Réessayer ».
 * Le détail technique n'est jamais affiché (il reste dans les journaux du serveur).
 */
export default function Erreur({ reset }: { error: Error; reset: () => void }): ReactNode {
  return (
    <ErreurReessayer
      cause="Cet écran n'a pas pu s'afficher"
      detail="Un souci est survenu. Tu peux réessayer ou changer d'écran."
      onReessayer={reset}
    />
  );
}
