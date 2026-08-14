import type { ReactNode } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui";
import { nomDeLangue } from "@/lib/libelles";

/**
 * LE FILTRE DE LANGUE DE LA BIBLIOTHÈQUE (D-100).
 *
 * Un livre traduit porte DEUX éditions, et la bibliothèque n'en disait rien : la grille
 * montrait une carte identique pour un livre français seul et pour un livre bilingue, et
 * rien ne permettait de ne voir que les uns ou que les autres. Sur un atelier qui produit
 * en deux langues, c'est la question qu'on se pose en arrivant.
 *
 * DES LIENS, PAS DES BOUTONS. Le filtre vit dans l'URL (`?langue=en`), donc : il survit au
 * rechargement, se partage, revient avec le bouton « précédent », et la page reste un
 * composant serveur — aucun JavaScript à charger pour filtrer une grille. Un `<select>`
 * client aurait coûté de l'hydratation et perdu les trois autres propriétés.
 *
 * Le filtre ne s'affiche QUE si le choix existe : sur un atelier monolingue, un sélecteur
 * à une seule valeur est un meuble inutile qui suggère un manque.
 */
export function FiltreLangue({
  langues,
  actif,
  comptes,
}: {
  /** Toutes les langues présentes dans l'atelier, source en tête. */
  langues: string[];
  /** La langue filtrée, ou `null` pour « toutes ». */
  actif: string | null;
  /** Nombre de livres par langue, plus `toutes`. */
  comptes: Map<string, number>;
}): ReactNode {
  if (langues.length < 2) return null;

  const onglets: { cle: string | null; libelle: string; compte: number }[] = [
    { cle: null, libelle: "Toutes les langues", compte: comptes.get("toutes") ?? 0 },
    ...langues.map((langue) => ({
      cle: langue,
      libelle: nomDeLangue(langue),
      compte: comptes.get(langue) ?? 0,
    })),
  ];

  return (
    <nav aria-label="Filtrer par langue" data-testid="filtre-langue">
      <ul className="flex flex-wrap gap-2">
        {onglets.map((onglet) => {
          const choisi = onglet.cle === actif;
          return (
            <li key={onglet.cle ?? "toutes"}>
              <Link
                href={onglet.cle === null ? "/" : { pathname: "/", query: { langue: onglet.cle } }}
                aria-current={choisi ? "page" : undefined}
                data-testid={`filtre-langue-${onglet.cle ?? "toutes"}`}
                className={
                  choisi
                    ? "inline-flex items-center gap-2 rounded-full border border-accent bg-accent-doux px-4 py-1.5 text-sm font-medium text-accent"
                    : "inline-flex items-center gap-2 rounded-full border border-bord px-4 py-1.5 text-sm text-encre-douce transition-colors hover:border-accent/60 hover:text-encre"
                }
              >
                {onglet.libelle}
                <span className="tabular-nums opacity-70">{onglet.compte}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Les pastilles de langue posées sur une carte de la grille. */
export function LanguesDuLivre({ langues }: { langues: string[] }): ReactNode {
  if (langues.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1" data-testid="langues-du-livre">
      {langues.map((langue) => (
        <Badge key={langue} ton="neutre" data-testid={`langue-${langue}`}>
          {langue.toUpperCase()}
        </Badge>
      ))}
    </div>
  );
}
