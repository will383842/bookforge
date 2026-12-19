import type { ReactNode } from "react";
import { joindre } from "./ui";
import { urlDuFichier } from "@/lib/url-fichier";

/**
 * L'APERÇU d'un fichier produit (docs/14 §1 : « cartes “couverture” partout où on parle
 * d'un livre »).
 *
 * Les fichiers vivent sous `~/BookForge/`, hors du dépôt : ils passent par la route
 * `/fichier`, qui refuse tout ce qui sort de la racine de données. Un chemin absent rend un
 * cadre vide LÉGENDÉ plutôt qu'une image cassée — on ne peut rien conclure d'une image
 * cassée, alors qu'« aucun fichier » est une information.
 *
 * `<img>` et non `next/image` : l'optimiseur de Next voudrait traiter une image locale
 * servie par une route dynamique, ce qui ajoute un cache et une conversion là où le fichier
 * est déjà exactement celui qui partira chez KDP. Regarder une couverture recompressée par
 * autre chose que la fabrication n'aurait aucun intérêt.
 */
export function Apercu({
  chemin,
  alt,
  className,
  absent = "aucun fichier",
}: {
  chemin: string | null;
  alt: string;
  className?: string;
  absent?: string;
}): ReactNode {
  if (chemin === null || chemin.trim() === "") {
    return (
      <div
        className={joindre(
          "flex items-center justify-center rounded border border-dashed border-bord bg-fond-doux p-2 text-center text-[0.875rem] leading-tight text-encre-douce",
          className,
        )}
      >
        {absent}
      </div>
    );
  }
  return (
    <img
      src={urlDuFichier(chemin)}
      alt={alt}
      loading="lazy"
      className={joindre("bg-fond-doux object-contain", className)}
    />
  );
}
