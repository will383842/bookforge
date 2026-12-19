"use client";
import type { ReactNode } from "react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ongletsVisibles } from "@/lib/navigation";

/** Les onglets d'un livre GitHub : seulement ceux de la console dont la page existe. */
export function OngletsConsole({ bookId }: { bookId: string }): ReactNode {
  const chemin = usePathname();
  const base = `/livre/${bookId}`;
  const suffixe = chemin.startsWith(base) ? chemin.slice(base.length).replace(/^\//, "") : "";
  const { nouveaux } = ongletsVisibles([]);
  return (
    <nav aria-label="Sections du livre" data-testid="onglets-livre">
      <ul className="flex flex-wrap gap-1.5 border-b border-bord-doux pb-4">
        {nouveaux.map((onglet) => {
          const actif =
            suffixe === onglet.segment || (onglet.segment === "suivi" && suffixe === "accord");
          return (
            <li key={onglet.cle}>
              <Link
                href={`${base}/${onglet.segment}` as Route}
                aria-current={actif ? "page" : undefined}
                data-testid={`onglet-${onglet.cle}`}
                className={
                  "inline-flex min-h-11 items-center rounded-full border px-4 py-2 text-base font-bold transition-colors " +
                  (actif
                    ? "border-menu bg-menu text-menu-encre"
                    : "border-bord-doux bg-fond-carte text-encre hover:border-encre")
                }
              >
                {onglet.libelle}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
