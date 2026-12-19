import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { Inter, Source_Serif_4 } from "next/font/google";
import { BandeauSysteme, SanteCompacte } from "@/components/barre-systeme";
import { BarreLaterale } from "@/components/barre-laterale";
import { TEXTE_BANDEAU_GELE } from "@/lib/bandeau-gele";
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
 * La coque du Studio (docs/14 §1-2) : une barre latérale permanente, et la page.
 *
 * La barre latérale remplace trois liens texte serrés en haut à droite. Elle montre en
 * permanence CE QUI EXISTE et OÙ L'ON EST — les deux choses qu'une application de travail
 * ne doit jamais faire chercher. Elle porte aussi la santé du système à son pied : l'endroit
 * le plus stable de l'écran pour un témoin qu'on veut voir sans le chercher.
 *
 * Le bandeau d'alerte, lui, est EN HAUT DU CONTENU et sur tous les écrans : « vert =
 * invisible » (docs/14 §2) ne vaut que si le rouge sort à coup sûr, quelle que soit la page
 * où l'on se trouve quand le problème survient.
 *
 * `lang="fr"` : « FR impeccable — l'UI d'un outil d'édition est sa première preuve de
 * sérieux » (docs/14 §1), et un lecteur d'écran doit savoir dans quelle langue lire.
 */
export default function RootLayout({ children }: { children: ReactNode }): ReactNode {
  return (
    <html lang="fr" className={`${inter.variable} ${serif.variable}`}>
      <body className="min-h-screen">
        <Raccourcis />
        <div
          role="note"
          data-testid="bandeau-studio-gele"
          className="border-b border-bord bg-fond-carte px-6 py-2 text-center text-sm font-medium text-encre"
        >
          {TEXTE_BANDEAU_GELE}
        </div>
        {/* Lien d'évitement : première tabulation de la page (docs/14 §3.6). */}
        <a
          href="#contenu"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2 focus:text-accent-encre"
        >
          Aller au contenu
        </a>

        <div className="lg:grid lg:min-h-screen lg:grid-cols-[15.5rem_minmax(0,1fr)]">
          {/* La barre est `sticky` et non `fixed` : elle défile avec la page sur mobile, et
              reste collée en haut de la fenêtre sur grand écran, sans jamais recouvrir le
              contenu ni exiger de compenser sa largeur à la main. */}
          <aside className="sticky top-0 z-30 flex flex-col gap-3 border-b border-bord bg-fond-carte/85 py-3 backdrop-blur lg:h-screen lg:border-b-0 lg:border-r lg:py-5">
            <Link
              href="/"
              className="px-6 font-edition text-xl font-semibold tracking-tight lg:px-6"
            >
              BookForge <span className="text-encre-douce">Studio</span>
            </Link>

            <BarreLaterale />

            {/* Au PIED de la barre sur grand écran : le témoin de santé se lit toujours au
                même endroit, ce qui est la condition pour qu'un changement se remarque. */}
            <div className="lg:mt-auto">
              <SanteCompacte />
            </div>
          </aside>

          <main id="contenu" className="mx-auto w-full max-w-5xl px-6 py-10">
            <BandeauSysteme />
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
