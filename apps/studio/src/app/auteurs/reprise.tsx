"use client";

import type { ReactNode } from "react";
import { useState, useTransition } from "react";
import { Bouton } from "@/components/ui";
import { reprendreFiches } from "./actions";

/** « Reprendre mes anciennes fiches » : lit l'ancienne base, n'y écrit jamais. */
export function Reprise(): ReactNode {
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  return (
    <div className="space-y-2">
      <Bouton
        variante="secondaire"
        disabled={enCours}
        onClick={() =>
          demarrer(async () => {
            setMessage((await reprendreFiches()).message);
          })
        }
      >
        {enCours ? "Lecture en cours…" : "Reprendre mes anciennes fiches"}
      </Bouton>
      <p role="status" aria-live="polite" className="max-w-prose text-sm text-encre-douce">
        {message}
      </p>
    </div>
  );
}
