"use client";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { delaiActualisation } from "./actualisation";
import { formaterDateHeure } from "./dates";

/**
 * Actualisation douce : une lecture au plus toutes les 60 s, seulement si l'onglet est visible
 * et si un livre tourne ; arrêt dès que l'onglet se cache. Bouton « Actualiser » à la main.
 * Dit la date de la dernière lecture (donnée ancienne = date visible).
 */
export function ActualisationDoucePage({
  lueLe,
  livreEnCours,
  depuisCache,
}: {
  /** Date de la dernière lecture RÉUSSIE ; `null` si aucune (jamais la date du jour). */
  lueLe: string | null;
  livreEnCours: boolean;
  depuisCache: boolean;
}): ReactNode {
  const routeur = useRouter();
  const [enLigne, setEnLigne] = useState(true);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [rafraichit, setRafraichit] = useState(false);

  useEffect(() => {
    const enL = (): void => setEnLigne(navigator.onLine);
    enL();
    window.addEventListener("online", enL);
    window.addEventListener("offline", enL);
    return () => {
      window.removeEventListener("online", enL);
      window.removeEventListener("offline", enL);
    };
  }, []);

  useEffect(() => {
    const arreter = (): void => {
      if (minuteur.current !== null) clearTimeout(minuteur.current);
      minuteur.current = null;
    };
    const planifier = (): void => {
      arreter();
      const delai = delaiActualisation({
        visible: document.visibilityState === "visible",
        livreEnCours,
        enLigne,
      });
      if (delai === null) return;
      minuteur.current = setTimeout(() => {
        routeur.refresh();
        planifier();
      }, delai);
    };
    planifier();
    document.addEventListener("visibilitychange", planifier);
    return () => {
      arreter();
      document.removeEventListener("visibilitychange", planifier);
    };
  }, [routeur, livreEnCours, enLigne]);

  useEffect(() => setRafraichit(false), [lueLe]);

  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-encre-douce">
      <span data-testid="derniere-lecture">
        {lueLe === null
          ? "Aucune lecture réussie pour le moment."
          : `${depuisCache ? "Donnée ancienne : dernière lecture " : "Dernière lecture "}${formaterDateHeure(lueLe)}`}
      </span>
      <button
        type="button"
        data-testid="actualiser"
        disabled={rafraichit}
        onClick={() => {
          setRafraichit(true);
          routeur.refresh();
          setTimeout(() => setRafraichit(false), 3000);
        }}
        className="inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-encre px-4 font-bold text-encre hover:bg-encre hover:text-fond-carte disabled:cursor-not-allowed disabled:opacity-60"
      >
        <RefreshCw aria-hidden className="size-4" />
        Actualiser
      </button>
    </div>
  );
}
