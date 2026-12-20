"use client";
import type { ReactNode } from "react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

/** « Réessayer » : relit la liste côté serveur. Pas de double envoi pendant la relecture. */
export function BoutonReessayer(): ReactNode {
  const routeur = useRouter();
  const [attente, setAttente] = useState(false);
  return (
    <button
      type="button"
      disabled={attente}
      onClick={() => {
        setAttente(true);
        routeur.refresh();
        setTimeout(() => setAttente(false), 3000);
      }}
      className="inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-encre px-4 text-base font-bold text-encre hover:bg-encre hover:text-fond-carte focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
    >
      <RefreshCw aria-hidden className="size-4" />
      Réessayer
    </button>
  );
}
