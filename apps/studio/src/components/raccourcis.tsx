"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Carte } from "./ui";

/**
 * LES RACCOURCIS CLAVIER de docs/14 §1 : « Cmd+N nouveau livre, Cmd+K palette de
 * commandes ».
 *
 * La palette est volontairement RÉDUITE à ce que le lot 8 sait faire : naviguer. Une
 * palette qui proposerait des actions inexistantes serait pire que pas de palette — c'est
 * le défaut que la relecture a trouvé partout ailleurs dans cet écran (des boutons qui
 * portent le nom d'une action sans la faire).
 *
 * `Ctrl` autant que `Cmd` : le dossier écrit « Cmd » parce qu'il pense au Mac, mais
 * l'application tourne sur la machine de son auteur, qui est sous Windows.
 */

// Les chemins sont des LITTÉRAUX : `typedRoutes` vérifie ainsi que chaque destination
// de la palette existe réellement. Une palette qui mène à une page absente est pire
// qu'une palette absente.
const DESTINATIONS = [
  { libelle: "Bibliothèque", chemin: "/" },
  { libelle: "Nouveau livre", chemin: "/nouveau" },
  { libelle: "Journal", chemin: "/journal" },
  { libelle: "Réglages", chemin: "/reglages" },
] as const;

export function Raccourcis(): ReactNode {
  const router = useRouter();
  const [ouverte, setOuverte] = useState(false);
  const [filtre, setFiltre] = useState("");

  useEffect(() => {
    function surTouche(evenement: KeyboardEvent): void {
      const modificateur = evenement.metaKey || evenement.ctrlKey;
      if (modificateur && evenement.key.toLowerCase() === "k") {
        evenement.preventDefault();
        setFiltre("");
        setOuverte((precedent) => !precedent);
      }
      if (modificateur && evenement.key.toLowerCase() === "n") {
        evenement.preventDefault();
        router.push("/nouveau");
      }
      if (evenement.key === "Escape") setOuverte(false);
    }
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [router]);

  if (!ouverte) return null;

  const resultats = DESTINATIONS.filter((destination) =>
    destination.libelle.toLowerCase().includes(filtre.trim().toLowerCase()),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-encre/30 p-4 pt-24"
      role="dialog"
      aria-modal="true"
      aria-label="Palette de commandes"
      onClick={() => setOuverte(false)}
    >
      <Carte
        className="w-full max-w-md space-y-3"
        onClick={(evenement) => evenement.stopPropagation()}
      >
        <input
          autoFocus
          value={filtre}
          onChange={(evenement) => setFiltre(evenement.target.value)}
          placeholder="Aller à…"
          aria-label="Filtrer les destinations"
          data-testid="palette-filtre"
          className="w-full rounded-lg border border-bord bg-fond px-3 py-2 text-sm"
        />
        <ul className="space-y-1">
          {resultats.length === 0 ? (
            <li className="px-3 py-2 text-sm text-encre-douce">Aucune destination.</li>
          ) : (
            resultats.map((destination) => (
              <li key={destination.chemin}>
                <button
                  type="button"
                  onClick={() => {
                    setOuverte(false);
                    router.push(destination.chemin);
                  }}
                  className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-fond-doux"
                >
                  {destination.libelle}
                </button>
              </li>
            ))
          )}
        </ul>
        <p className="text-xs text-encre-douce">
          Ctrl/Cmd + K ouvre cette palette · Ctrl/Cmd + N crée un livre · Échap ferme
        </p>
      </Carte>
    </div>
  );
}
