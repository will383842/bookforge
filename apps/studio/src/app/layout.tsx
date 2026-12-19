import type { Metadata } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import { BandeauSysteme, SanteCompacte } from "@/components/barre-systeme";
import { CoqueMenu } from "@/components/coque-menu";
import { FrontiereErreur } from "@/components/frontiere-erreur";
import { TemoinHorsLigne } from "@/components/ui";
import { Raccourcis } from "@/components/raccourcis";
import "./globals.css";

/**
 * Les polices de la charte, SERVIES PAR L'APPLICATION (copiées dans `components/polices`) :
 * aucun appel à un service externe, ni à l'ouverture ni au build. Manrope pour l'interface,
 * Fraunces italique pour l'accent.
 */
const manrope = localFont({
  src: [
    { path: "../components/polices/Manrope-Regular.ttf", weight: "400", style: "normal" },
    { path: "../components/polices/Manrope-Bold.ttf", weight: "600 800", style: "normal" },
  ],
  variable: "--police-ui",
  display: "swap",
});
const fraunces = localFont({
  src: [{ path: "../components/polices/Fraunces-Italic.ttf", weight: "400", style: "italic" }],
  variable: "--police-accent",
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
 * La coque de la console : le menu à gauche (ouvrable par un bouton sur téléphone) et la page.
 *
 * Elle s'affiche MÊME quand PostgreSQL et Redis sont arrêtés : le témoin de santé ne lève
 * jamais (il devient un message simple), et `FrontiereErreur` rattrape une page qui, elle,
 * a besoin de la base — message en français et « Réessayer », jamais une page blanche.
 *
 * `lang="fr"` : un lecteur d'écran doit savoir dans quelle langue lire.
 */
export default function RootLayout({ children }: { children: ReactNode }): ReactNode {
  return (
    <html lang="fr" className={`${manrope.variable} ${fraunces.variable}`}>
      <body className="min-h-screen">
        <Raccourcis />
        {/* Lien d'évitement : première tabulation de la page. */}
        <a
          id="lien-evitement"
          href="#contenu"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-fond-carte focus:px-4 focus:py-2 focus:text-encre"
        >
          Aller au contenu
        </a>

        <div className="lg:grid lg:min-h-screen lg:grid-cols-[16.5rem_minmax(0,1fr)]">
          <CoqueMenu pied={<SanteCompacte />} />

          <main
            id="contenu"
            tabIndex={-1}
            className="mx-auto w-full min-w-0 max-w-[90rem] px-4 py-8 sm:px-8 lg:px-12 lg:py-10"
          >
            <TemoinHorsLigne />
            <BandeauSysteme />
            <FrontiereErreur>{children}</FrontiereErreur>
          </main>
        </div>
      </body>
    </html>
  );
}
