"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import { ANCIENS_ECRANS, sectionActive, sectionsVisibles } from "@/lib/navigation";
import { cn } from "./ui";

/**
 * Le menu de la console, à gauche (CONSOLE.md § 2) : Mes livres, Nouveau livre, Styles,
 * Auteurs, Dépenses, Réglages — seulement ceux dont la page existe (`disponible`).
 *
 * De vrais LIENS : une adresse par écran, le retour arrière fait ce qu'on attend. L'entrée
 * active se déduit du CHEMIN, par la fonction pure `sectionActive` (testée). Sous Réglages,
 * quand cette section est active, les anciens écrans restent joignables.
 */
export function BarreLaterale({ onNavigate }: { onNavigate?: () => void }): ReactNode {
  const chemin = usePathname();
  const active = sectionActive(chemin);

  return (
    <nav
      aria-label="Navigation principale"
      data-testid="navigation-principale"
      className="lg:flex-1"
    >
      <ul className="grid gap-1">
        {sectionsVisibles().map((section) => {
          const estActive = section.cle === active;
          const neuf = section.cle === "nouveau";
          return (
            <li key={section.cle}>
              <Link
                href={section.href as Route}
                title={section.aide}
                onClick={onNavigate}
                aria-current={estActive ? "page" : undefined}
                data-testid={`lien-${section.cle}`}
                className={cn(
                  "flex min-h-12 items-center gap-3.5 rounded-xl px-3.5 text-base font-semibold transition-colors",
                  neuf &&
                    !estActive &&
                    "justify-center bg-accent font-extrabold text-white hover:bg-accent-fort",
                  !neuf && !estActive && "text-menu-encre hover:bg-menu-survol",
                  estActive && "bg-menu-encre font-extrabold text-accent-fort",
                )}
              >
                <section.icone aria-hidden className="size-5 shrink-0" />
                <span>{section.libelle}</span>
              </Link>
              {section.cle === "reglages" && estActive && (
                <ul
                  aria-label="Anciens écrans"
                  data-testid="anciens-ecrans"
                  className="mt-1 grid gap-1 pl-6"
                >
                  {ANCIENS_ECRANS.map((ecran) => (
                    <li key={ecran.cle}>
                      <Link
                        href={ecran.href as Route}
                        onClick={onNavigate}
                        aria-current={
                          chemin.replace(/\/+$/, "") === ecran.href ? "page" : undefined
                        }
                        data-testid={`lien-ancien-${ecran.cle}`}
                        className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-menu-doux hover:bg-menu-survol hover:text-menu-encre aria-[current=page]:text-menu-encre aria-[current=page]:underline"
                      >
                        {ecran.libelle}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
