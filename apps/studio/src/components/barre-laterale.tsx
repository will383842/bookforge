"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SECTIONS, sectionActive } from "@/lib/navigation";
import { cn } from "./ui";

/**
 * La navigation permanente du Studio (docs/14 §2, écrans « Autres »).
 *
 * Avant, ces écrans vivaient dans trois liens texte serrés en haut à droite : on ne savait
 * ni où on était, ni ce qui existait. Une barre latérale montre les deux en permanence —
 * c'est la différence entre un site et un poste de travail.
 *
 * Ce sont de vrais LIENS et l'actif se déduit du CHEMIN (même parti pris que les onglets de
 * l'atelier) : une URL par écran se partage, se recharge, et le retour arrière fait ce qu'on
 * attend. La règle de position vit dans `lib/navigation`, pure et testée — ici on rend.
 *
 * Sur écran étroit, la barre devient une rangée horizontale défilante : la navigation ne
 * disparaît jamais derrière un bouton hamburger, qui est exactement l'endroit où l'on cache
 * ce qu'on n'ose pas montrer.
 */
export function BarreLaterale(): ReactNode {
  const chemin = usePathname();
  const active = sectionActive(chemin);

  return (
    <nav
      aria-label="Navigation principale"
      data-testid="navigation-principale"
      className="lg:flex-1"
    >
      <ul className="flex gap-1 overflow-x-auto px-3 pb-2 lg:flex-col lg:overflow-visible lg:px-3 lg:pb-0">
        {SECTIONS.map((section) => {
          const estActive = section.cle === active;
          return (
            <li key={section.cle} className="shrink-0 lg:shrink">
              <Link
                href={section.href}
                title={section.aide}
                aria-current={estActive ? "page" : undefined}
                data-testid={`lien-${section.cle}`}
                className={cn(
                  "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                  estActive
                    ? "bg-accent-doux font-medium text-accent"
                    : "text-encre-douce hover:bg-fond-doux hover:text-encre",
                )}
              >
                <section.icone
                  aria-hidden
                  className={cn("size-4 shrink-0", estActive ? "text-accent" : "text-encre-douce")}
                />
                <span className="whitespace-nowrap">{section.libelle}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
