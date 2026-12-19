import type { ReactNode } from "react";

/** Règle 11 : un état « chargement » pendant la lecture du livre sur GitHub. */
export default function ChargementLangues(): ReactNode {
  return (
    <p role="status" className="text-base text-encre-douce" data-testid="langues-chargement">
      Chargement des langues…
    </p>
  );
}
