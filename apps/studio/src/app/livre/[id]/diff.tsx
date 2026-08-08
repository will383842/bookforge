"use client";

import type { ReactNode } from "react";
import { useState } from "react";
import { Bouton } from "@/components/ui";
import { diffDeLignes, resumeDuDiff } from "@/lib/diff";

/**
 * LA VUE DIFF ENTRE DEUX VERSIONS (docs/14 §2, onglet Manuscrit).
 *
 * La dernière moitié de cet onglet. Elle répond à la seule question qu'on se pose devant un
 * chapitre relu par le Tribunal : « qu'est-ce que la boucle a changé ? ». Relire deux textes
 * de 3 000 mots côte à côte ne répond pas à cette question.
 *
 * Le RÉSUMÉ est visible sans ouvrir — « 12 lignes ajoutées, 9 retirées ». C'est souvent tout
 * ce dont on a besoin : savoir si la boucle a retouché trois phrases ou réécrit le chapitre.
 * Le détail est à un clic, jamais imposé.
 *
 * Le calcul est fait ICI, dans le navigateur, et non au rendu serveur : il est purement
 * textuel, il ne dépend d'aucune donnée que le client n'a pas déjà, et le faire côté serveur
 * l'aurait mis sur le chemin critique de l'affichage du manuscrit — la page la plus consultée
 * de l'atelier.
 */
export function Diff({
  avant,
  apres,
  numeroAvant,
  numeroApres,
}: {
  avant: string;
  apres: string;
  numeroAvant: number;
  numeroApres: number;
}): ReactNode {
  const [ouvert, setOuvert] = useState(false);
  const lignes = diffDeLignes(avant, apres);
  const resume = resumeDuDiff(lignes);

  if (resume.inchange) {
    // Deux versions identiques : le dire, plutôt que d'afficher un diff vide qui laisse
    // croire à un défaut d'affichage.
    return (
      <p className="text-sm text-encre-douce">
        Versions {numeroAvant} et {numeroApres} : texte identique.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3 text-sm text-encre-douce">
        <span data-testid="resume-diff">
          v{numeroAvant} → v{numeroApres} : {resume.ajouts} ligne
          {resume.ajouts > 1 ? "s" : ""} ajoutée{resume.ajouts > 1 ? "s" : ""}, {resume.retraits}{" "}
          retirée{resume.retraits > 1 ? "s" : ""}
        </span>
        <Bouton
          type="button"
          variante="discret"
          onClick={() => setOuvert(!ouvert)}
          data-testid="voir-diff"
        >
          {ouvert ? "Masquer le détail" : "Voir ce qui a changé"}
        </Bouton>
      </div>

      {ouvert && (
        <div
          className="max-h-[24rem] overflow-auto rounded-lg border border-bord bg-fond-carte p-3 font-edition text-[0.9rem] leading-relaxed"
          data-testid="detail-diff"
        >
          {lignes.map((ligne, index) => (
            <p
              // L'index suffit : la liste est recalculée en entier à chaque changement de
              // version, elle n'est jamais réordonnée en place.
              key={`${ligne.type}-${index}`}
              className={
                ligne.type === "ajout"
                  ? "bg-accent/10 text-encre"
                  : ligne.type === "retrait"
                    ? "bg-danger/10 text-encre-douce line-through"
                    : "text-encre-douce"
              }
            >
              {/* Le signe est un CARACTÈRE, pas seulement une couleur : docs/14 §3.6 fait de
                  l'accessibilité une exigence contractuelle, et un diff qui ne se lit qu'en
                  couleur est illisible pour une partie des lecteurs — et à l'impression. */}
              <span aria-hidden className="mr-2 select-none opacity-60">
                {ligne.type === "ajout" ? "+" : ligne.type === "retrait" ? "−" : " "}
              </span>
              {ligne.type !== "egal" && (
                <span className="sr-only">
                  {ligne.type === "ajout" ? "Ligne ajoutée : " : "Ligne retirée : "}
                </span>
              )}
              {ligne.texte}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
