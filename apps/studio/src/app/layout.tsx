import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { Inter, Source_Serif_4 } from "next/font/google";
import { BarreSysteme } from "@/components/barre-systeme";
import { Raccourcis } from "@/components/raccourcis";
import "./globals.css";

/**
 * Les deux polices de docs/14 §1 : « Inter UI + une serif d'affichage pour les titres de
 * livres ». Elles étaient NOMMÉES dans la palette et jamais chargées — la « typographie
 * éditoriale » retombait donc sur `system-ui` et `Georgia`.
 *
 * `next/font` les auto-héberge au build : aucun appel réseau à l'exécution, ce qui compte
 * pour une application locale qui doit fonctionner sans connexion.
 */
const inter = Inter({ subsets: ["latin"], variable: "--police-ui", display: "swap" });
const serif = Source_Serif_4({
  subsets: ["latin"],
  variable: "--police-edition",
  display: "swap",
});

export const metadata: Metadata = {
  title: "BookForge Studio",
  description: "L'usine à livres — je colle un titre, je clique, je reviens valider un livre fini.",
};

/**
 * La coque est DYNAMIQUE, et ce n'est pas un réglage de confort.
 *
 * Sans elle, Next prérendait la barre système au moment du build, contre la base de ce
 * moment-là : la page 404 gardait pour toujours « 0 livre », et un build fait pendant que
 * PostgreSQL était arrêté figeait « Base de données injoignable » dans du HTML statique.
 * Un état gelé qui prétend décrire l'instant est pire qu'une absence d'état.
 */
export const dynamic = "force-dynamic";

/**
 * La coque du Studio (docs/14 §1-2). Trois choses seulement : le titre qui ramène à la
 * bibliothèque, la barre système discrète, et la page.
 *
 * `lang="fr"` : « FR impeccable — l'UI d'un outil d'édition est sa première preuve de
 * sérieux » (docs/14 §1), et un lecteur d'écran doit savoir dans quelle langue lire.
 */
export default function RootLayout({ children }: { children: ReactNode }): ReactNode {
  return (
    <html lang="fr" className={`${inter.variable} ${serif.variable}`}>
      <body className="min-h-screen">
        <Raccourcis />
        {/* Lien d'évitement : première tabulation de la page (docs/14 §3.6). */}
        <a
          href="#contenu"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2 focus:text-accent-encre"
        >
          Aller au contenu
        </a>

        <header className="border-b border-bord bg-fond-carte/80 backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
            <Link href="/" className="font-edition text-xl font-semibold tracking-tight">
              BookForge <span className="text-encre-douce">Studio</span>
            </Link>
            <div className="flex flex-wrap items-center gap-4">
              <nav aria-label="Écrans transverses" className="flex items-center gap-3 text-sm">
                {/* Personas & Narrateurs (docs/14 §2, « Autres ») : un référentiel transverse,
                    au même rang que le Journal et les Réglages — il n'appartient à aucun
                    livre en particulier, et le wizard n'offre que de CHOISIR dedans. */}
                <Link
                  href="/personas"
                  data-testid="lien-personas"
                  className="text-encre-douce hover:text-encre"
                >
                  Personas
                </Link>
                <Link
                  href="/journal"
                  data-testid="lien-journal"
                  className="text-encre-douce hover:text-encre"
                >
                  Journal
                </Link>
                <Link
                  href="/reglages"
                  data-testid="lien-reglages"
                  className="text-encre-douce hover:text-encre"
                >
                  Réglages
                </Link>
              </nav>
              <BarreSysteme />
            </div>
          </div>
        </header>

        <main id="contenu" className="mx-auto max-w-6xl px-6 py-10">
          {children}
        </main>
      </body>
    </html>
  );
}
