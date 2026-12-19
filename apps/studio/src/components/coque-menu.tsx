"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { BarreLaterale } from "./barre-laterale";

/**
 * La coque du menu : permanent à gauche sur grand écran, ouvrable par un bouton sur
 * téléphone. Fermé par Échap, par un clic à côté ou en suivant un lien ; le focus revient
 * alors au bouton qui l'a ouvert (sinon un utilisateur clavier se retrouve en haut de page).
 *
 * Fermé sur téléphone, le menu est `display: none` : ses liens ne sont ni visibles ni
 * atteignables à la tabulation.
 */
export function CoqueMenu({ pied }: { pied: ReactNode }): ReactNode {
  const [ouvert, setOuvert] = useState(false);
  const bouton = useRef<HTMLButtonElement>(null);
  const chemin = usePathname();

  const fermer = useCallback((rendreLeFocus: boolean) => {
    setOuvert(false);
    if (rendreLeFocus) bouton.current?.focus();
  }, []);

  // Une navigation referme le menu (le clic sur un lien suffit déjà ; ceci couvre le
  // retour arrière du navigateur).
  useEffect(() => {
    setOuvert(false);
  }, [chemin]);

  useEffect(() => {
    if (!ouvert) return;
    const surTouche = (evenement: KeyboardEvent): void => {
      if (evenement.key === "Escape") fermer(true);
    };
    document.addEventListener("keydown", surTouche);
    return () => document.removeEventListener("keydown", surTouche);
  }, [ouvert, fermer]);

  return (
    <>
      {/* Barre du haut : téléphone seulement. */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 bg-menu px-4 py-2 text-menu-encre lg:hidden">
        <Link href="/" className="text-lg font-extrabold tracking-tight">
          BookForge
        </Link>
        <button
          ref={bouton}
          type="button"
          aria-expanded={ouvert}
          aria-controls="menu-principal"
          data-testid="bouton-menu"
          onClick={() => setOuvert((v) => !v)}
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-menu-doux px-4 font-bold"
        >
          {ouvert ? <X aria-hidden className="size-5" /> : <Menu aria-hidden className="size-5" />}
          Menu
        </button>
      </header>

      {ouvert && (
        <div
          aria-hidden
          data-testid="voile-menu"
          onClick={() => fermer(true)}
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
        />
      )}

      <aside
        id="menu-principal"
        data-menu
        data-testid="menu"
        data-ouvert={ouvert}
        className={
          (ouvert ? "fixed inset-y-0 left-0 z-40 flex w-72 max-w-[85vw]" : "hidden") +
          " flex-col gap-2 overflow-y-auto bg-menu px-4 pb-5 pt-6 text-menu-encre lg:sticky lg:top-0 lg:z-auto lg:flex lg:h-screen lg:w-auto lg:max-w-none"
        }
      >
        <Link
          href="/"
          className="flex items-center gap-3 px-2 pb-5 text-xl font-extrabold tracking-tight"
        >
          <span
            aria-hidden
            className="grid size-10 place-items-center rounded-xl bg-accent text-white"
          >
            B
          </span>
          BookForge
        </Link>
        <BarreLaterale onNavigate={() => setOuvert(false)} />
        <div className="mt-auto border-t border-menu-filet pt-3">{pied}</div>
      </aside>
    </>
  );
}
