"use client";

import { useState, type ReactNode } from "react";
import { urlDuFichier } from "@/lib/url-fichier";
import { BookOpen, ExternalLink, Maximize2, Minimize2 } from "lucide-react";
import { Bouton, Carte, cn } from "./ui";

/**
 * FEUILLETER UN PDF PRODUIT — voir le livre tel qu'il sortira de l'imprimeur.
 *
 * Demandé par l'utilisateur : « il serait bien de pouvoir voir le rendu du livre une fois
 * imprimé en le feuilletant ». Jusqu'ici, le Studio ne montrait des fichiers produits que
 * leur NOM, leur POIDS et leurs contrôles — c'est-à-dire tout sauf le livre. On peut ainsi
 * livrer un PDF de cinquante pages sans qu'aucun écran n'en ait jamais affiché une.
 *
 * POURQUOI LE LECTEUR NATIF DU NAVIGATEUR, et pas une bibliothèque de rendu. Chromium
 * embarque un lecteur PDF complet — pagination, zoom, recherche, impression — et c'est le
 * MÊME moteur que celui qui a fabriqué le fichier (docs/13 : Paged.js dans Chromium).
 * Ajouter pdf.js ferait entrer un second moteur de rendu dans la chaîne : deux rendus
 * possibles pour un seul fichier, et le jour où ils divergent, c'est celui qu'on regarde
 * qui a tort. Regarder le fichier avec le moteur qui l'a produit est la seule façon de
 * savoir ce qu'il contient vraiment.
 *
 * Le cadre respecte le RATIO RÉEL de la page (6 × 9 pouces par défaut, KDP) : un aperçu
 * dans une boîte carrée donnerait une fausse idée des marges, et les marges sont
 * exactement ce qu'on vient vérifier.
 */
export function Feuilleter({
  chemin,
  titre,
  ratio = 6 / 9,
}: {
  /** Chemin du PDF sous la racine de données — servi par la route `/fichier`. */
  chemin: string;
  titre: string;
  /** Largeur / hauteur d'une page. 6×9 pouces par défaut (format KDP courant). */
  ratio?: number;
}): ReactNode {
  const [ouvert, setOuvert] = useState(false);
  const [plein, setPlein] = useState(false);
  const url = urlDuFichier(chemin);

  return (
    <Carte className="space-y-3" data-testid="feuilleter">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-edition text-lg">
          <BookOpen aria-hidden className="size-4" />
          {titre}
        </h3>
        <div className="flex items-center gap-2">
          {ouvert && (
            <Bouton
              variante="discret"
              taille="petit"
              icone={plein ? Minimize2 : Maximize2}
              onClick={() => setPlein(!plein)}
              aria-label={plein ? "Réduire l'aperçu" : "Agrandir l'aperçu"}
            >
              {plein ? "Réduire" : "Agrandir"}
            </Bouton>
          )}
          {/*
            Le PDF n'est PAS chargé tant qu'on ne le demande pas. Un onglet Exports qui
            porte quatre livrables chargerait quatre PDF de 200 Ko à l'ouverture, pour des
            fichiers que l'on ne regarde qu'un à la fois.
          */}
          <Bouton
            variante={ouvert ? "secondaire" : "principal"}
            taille="petit"
            onClick={() => setOuvert(!ouvert)}
            data-testid="bouton-feuilleter"
          >
            {ouvert ? "Fermer l'aperçu" : "Feuilleter"}
          </Bouton>
          <a href={url} target="_blank" rel="noreferrer">
            <Bouton variante="discret" taille="petit" icone={ExternalLink}>
              Ouvrir à part
            </Bouton>
          </a>
        </div>
      </div>

      {ouvert && (
        <div
          className={cn(
            "overflow-hidden rounded-lg border border-bord bg-fond-doux",
            plein ? "h-[85vh]" : "",
          )}
          style={plein ? undefined : { aspectRatio: String(ratio) }}
          data-testid="cadre-feuilletage"
        >
          {/*
            `<iframe>` et non `<embed>` : seul l'iframe porte un `title`, donc un nom
            accessible. Un lecteur d'écran annoncerait sinon « cadre », ce qui ne dit rien
            de ce qu'on peut y faire.
          */}
          <iframe src={url} title={`Aperçu de ${titre}`} className="size-full" />
        </div>
      )}
    </Carte>
  );
}
