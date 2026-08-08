"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookImage,
  FileText,
  Gavel,
  History,
  Images,
  Languages,
  Package,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { joindre } from "./ui";

/**
 * Les onglets de l'atelier (docs/14 §2). Ce sont de vrais LIENS, pas un état local : une
 * URL par onglet se partage, se met en favori, se recharge — et le retour arrière du
 * navigateur fait ce qu'on attend de lui.
 *
 * L'onglet actif se déduit du CHEMIN, jamais d'une valeur passée depuis la couche de
 * données : celle-ci n'a pas à connaître l'existence d'onglets.
 */

/**
 * Chaque onglet porte SON constructeur d'URL plutôt qu'une clé concaténée à l'exécution.
 * `typedRoutes` vérifie les liens à la compilation : une route assemblée par bout de
 * chaîne redevient un `string` quelconque, et le contrôle disparaît — précisément le
 * contrôle qui empêche de livrer un onglet pointant vers une page qui n'existe pas.
 */
export const ONGLETS = [
  {
    cle: "",
    libelle: "Manuscrit",
    icone: FileText,
    href: (b: string): `/livre/${string}` => `/livre/${b}`,
  },
  {
    cle: "visuels",
    libelle: "Visuels",
    icone: Images,
    href: (b: string): `/livre/${string}/visuels` => `/livre/${b}/visuels`,
  },
  {
    cle: "couverture",
    libelle: "Couverture",
    icone: BookImage,
    href: (b: string): `/livre/${string}/couverture` => `/livre/${b}/couverture`,
  },
  {
    cle: "faits",
    libelle: "Faits",
    icone: ShieldCheck,
    href: (b: string): `/livre/${string}/faits` => `/livre/${b}/faits`,
  },
  {
    cle: "prompts",
    libelle: "Prompts",
    icone: Terminal,
    href: (b: string): `/livre/${string}/prompts` => `/livre/${b}/prompts`,
  },
  {
    cle: "qualite",
    libelle: "Qualité",
    icone: Gavel,
    href: (b: string): `/livre/${string}/qualite` => `/livre/${b}/qualite`,
  },
  {
    cle: "traduction",
    libelle: "Traduction EN",
    icone: Languages,
    href: (b: string): `/livre/${string}/traduction` => `/livre/${b}/traduction`,
  },
  {
    cle: "exports",
    libelle: "Exports",
    icone: Package,
    href: (b: string): `/livre/${string}/exports` => `/livre/${b}/exports`,
  },
  {
    cle: "editions",
    libelle: "Éditions",
    icone: History,
    href: (b: string): `/livre/${string}/editions` => `/livre/${b}/editions`,
  },
  /**
   * Le menu « Mettre à jour » de docs/15 §1. Il est à côté d'Éditions, et non dedans, parce
   * qu'une mise à jour n'est pas une lecture d'historique : c'est une DÉPENSE de quota, et
   * le geste qui la déclenche mérite son propre écran plutôt qu'un repli dans une carte.
   */
  {
    cle: "mises-a-jour",
    libelle: "Mettre à jour",
    icone: RefreshCw,
    href: (b: string): `/livre/${string}/mises-a-jour` => `/livre/${b}/mises-a-jour`,
  },
] as const;

export function Onglets({ bookId }: { bookId: string }): ReactNode {
  const chemin = usePathname();
  const base = `/livre/${bookId}`;
  const suffixe = chemin.startsWith(base) ? chemin.slice(base.length).replace(/^\//, "") : "";

  return (
    <nav aria-label="Sections du livre" className="border-b border-bord">
      <ul className="-mb-px flex flex-wrap gap-1">
        {ONGLETS.map((onglet) => {
          const estActif = onglet.cle === suffixe;
          return (
            <li key={onglet.cle}>
              <Link
                href={onglet.href(bookId)}
                aria-current={estActif ? "page" : undefined}
                data-testid={`onglet-${onglet.cle === "" ? "manuscrit" : onglet.cle}`}
                className={joindre(
                  "inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm transition-colors",
                  estActif
                    ? "border-accent font-medium text-accent"
                    : "border-transparent text-encre-douce hover:border-bord hover:text-encre",
                )}
              >
                <onglet.icone aria-hidden className="size-4" />
                {onglet.libelle}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
