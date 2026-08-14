"use client";

import { useState, type ReactNode } from "react";
import { Bouton, Carte, joindre } from "@/components/ui";
import type { CouvertureLue } from "@/lib/couverture";

/**
 * LES DEUX VUES COMMUTABLES de docs/14 §2 : face avant (aperçu Amazon + vignette 80 px) et
 * full-wrap déplié (4e, zones de sécurité, emplacement du code-barres).
 *
 * Le commutateur est un vrai groupe de boutons avec `aria-pressed` : docs/14 §3.6 fait de
 * la navigation clavier une exigence contractuelle, et deux onglets faits d'`onClick` sur
 * des `div` n'existent pas pour un lecteur d'écran.
 *
 * Le full-wrap est dessiné en SVG à l'ÉCHELLE des millimètres réels. C'est ce qui permet de
 * répondre à la seule question utile devant cet écran : quelque chose d'important tombe-t-il
 * dans la rogne, ou sous le code-barres que KDP imprimera par-dessus ?
 */

export interface QuatriemeLue {
  hook: string;
  bullets: string[];
  pitch: string;
  proof: { quote: string; attribution: string } | null;
  bio: string;
  footer: string;
  motsReels: number;
}

export function VuesCouverture({
  titre,
  auteur,
  composition,
  fullWrap,
  apercuFace,
  vignette,
  quatrieme,
}: {
  titre: string;
  auteur: string;
  composition: CouvertureLue;
  /** Le RENDU réel du full-wrap (PNG exporté) — le gabarit filaire vient en dessous. */
  fullWrap: ReactNode;
  apercuFace: ReactNode;
  vignette: ReactNode;
  quatrieme: QuatriemeLue | null;
}): ReactNode {
  const [vue, setVue] = useState<"face" | "fullwrap">("face");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Vue de la couverture">
        <Bouton
          variante={vue === "face" ? "principal" : "secondaire"}
          aria-pressed={vue === "face"}
          onClick={() => setVue("face")}
          data-testid="vue-face"
        >
          Face avant
        </Bouton>
        <Bouton
          variante={vue === "fullwrap" ? "principal" : "secondaire"}
          aria-pressed={vue === "fullwrap"}
          onClick={() => setVue("fullwrap")}
          data-testid="vue-fullwrap"
        >
          Full-wrap déplié
        </Bouton>
      </div>

      {vue === "face" ? (
        <div className="grid gap-4 lg:grid-cols-[2fr_1fr]" data-testid="panneau-face">
          <Carte className="space-y-2">
            <h3 className="font-medium">Aperçu de la fiche Amazon</h3>
            <div className="mx-auto aspect-[1600/2560] w-full max-w-72">{apercuFace}</div>
          </Carte>
          <Carte className="space-y-2">
            <h3 className="font-medium">Vignette 80 px</h3>
            <p className="text-sm text-encre-douce">
              C'est à cette taille que l'acheteur décide. Le titre doit rester lisible ici, pas
              seulement en grand.
            </p>
            <div className="flex items-end gap-3">
              {vignette}
              <span className="text-xs text-encre-douce">80 px</span>
            </div>
          </Carte>
        </div>
      ) : (
        <div className="space-y-4" data-testid="panneau-fullwrap">
          {/*
            LE RENDU D'ABORD, le gabarit ensuite. Cette vue ne montrait QUE le gabarit
            filaire — suffisant pour vérifier des zones quand le texte est composé par le
            système, aveugle depuis qu'une couverture peut être importée complète (D-098) :
            l'utilisateur venait ici voir SA couverture dépliée et ne trouvait que des
            rectangles.
          */}
          <Carte className="space-y-3">
            <h3 className="font-medium">Le full-wrap rendu — 4e, dos et face</h3>
            <div data-testid="fullwrap-rendu">{fullWrap}</div>
          </Carte>
          <Carte className="space-y-3">
            <h3 className="font-medium">Gabarit réel, à l'échelle</h3>
            <GabaritFullWrap composition={composition} titre={titre} auteur={auteur} />
            <dl className="grid gap-3 text-sm sm:grid-cols-4">
              <Cote terme="Largeur" valeur={`${composition.geometrie.widthMm.toFixed(2)} mm`} />
              <Cote terme="Hauteur" valeur={`${composition.geometrie.heightMm.toFixed(2)} mm`} />
              <Cote terme="Dos" valeur={`${composition.geometrie.spineMm.toFixed(2)} mm`} />
              <Cote
                terme="Texte de dos"
                valeur={composition.geometrie.spineTextAllowed ? "autorisé" : "interdit par KDP"}
              />
            </dl>
            <p className="rounded-lg bg-fond-doux px-4 py-3 text-sm text-encre-douce">
              Composée pour <strong>{composition.pagesDeReference} pages</strong>. La fabrication
              rejette la couverture si le PDF intérieur en compte un nombre différent : le dos
              serait faux à l'impression, et cela ne se voit que sur un tirage payé.
            </p>
          </Carte>

          <Carte className="space-y-3">
            <h3 className="font-medium">La 4e de couverture</h3>
            {quatrieme === null ? (
              <p className="text-sm text-encre-douce">
                Le texte de 4e n'est pas encore composé pour ce livre.
              </p>
            ) : (
              <div className="space-y-3 text-sm" data-testid="quatrieme">
                <p className="font-edition text-lg">{quatrieme.hook}</p>
                {quatrieme.bullets.length > 0 && (
                  <ul className="list-disc space-y-1 pl-5">
                    {quatrieme.bullets.map((ligne) => (
                      <li key={ligne}>{ligne}</li>
                    ))}
                  </ul>
                )}
                <p>{quatrieme.pitch}</p>
                {quatrieme.proof !== null && (
                  <blockquote className="border-l-2 border-bord pl-3 italic text-encre-douce">
                    « {quatrieme.proof.quote} » — {quatrieme.proof.attribution}
                  </blockquote>
                )}
                <p className="text-encre-douce">{quatrieme.bio}</p>
                <p className="text-xs text-encre-douce">{quatrieme.footer}</p>
                <p className="text-xs text-encre-douce">
                  {quatrieme.motsReels} mots — le panneau arrière en accepte 150 au plus (contrainte
                  de surface, pas choix éditorial).
                </p>
              </div>
            )}
          </Carte>
        </div>
      )}
    </div>
  );
}

/**
 * Le full-wrap en SVG, aux millimètres réels : panneau arrière, dos, face avant, fond perdu,
 * zone de sécurité et gabarit du code-barres. Le `viewBox` EST la géométrie — aucun facteur
 * d'échelle inventé, donc aucune zone qui paraîtrait plus large qu'elle ne l'est.
 */
function GabaritFullWrap({
  composition,
  titre,
  auteur,
}: {
  composition: CouvertureLue;
  titre: string;
  auteur: string;
}): ReactNode {
  const { widthMm, heightMm, spineMm, bleedMm, safetyMm } = composition.geometrie;
  const rogne = bleedMm ?? 0;
  const marge = safetyMm ?? 0;
  const pageWidth = composition.geometrie.pageWidthMm ?? (widthMm - spineMm) / 2;
  const debutDos = rogne + pageWidth;

  return (
    <svg
      viewBox={`0 0 ${widthMm} ${heightMm}`}
      role="img"
      aria-label={`Gabarit full-wrap : ${widthMm.toFixed(1)} sur ${heightMm.toFixed(1)} millimètres, dos de ${spineMm.toFixed(2)} millimètres`}
      data-testid="gabarit-fullwrap"
      className="w-full rounded border border-bord bg-fond-carte"
    >
      {/* La rogne : tout ce qui s'y trouve DISPARAÎT à la découpe. */}
      <rect x={0} y={0} width={widthMm} height={heightMm} fill="var(--color-fond-doux)" />
      <rect
        x={rogne}
        y={rogne}
        width={widthMm - 2 * rogne}
        height={heightMm - 2 * rogne}
        fill="var(--color-fond-carte)"
        stroke="var(--color-bord)"
        strokeWidth={0.4}
      />
      {/* Zone de sécurité : rien d'important ne doit en sortir. */}
      <rect
        x={rogne + marge}
        y={rogne + marge}
        width={widthMm - 2 * (rogne + marge)}
        height={heightMm - 2 * (rogne + marge)}
        fill="none"
        stroke="var(--color-accent)"
        strokeWidth={0.4}
        strokeDasharray="3 2"
      />
      {/* Les deux pliures du dos. */}
      <rect
        x={debutDos}
        y={rogne}
        width={spineMm}
        height={heightMm - 2 * rogne}
        fill="var(--color-accent-doux)"
        stroke="var(--color-accent)"
        strokeWidth={0.3}
      />

      {composition.zoneCodeBarres !== null && (
        <>
          <rect
            x={composition.zoneCodeBarres.xMm}
            y={composition.zoneCodeBarres.yMm}
            width={composition.zoneCodeBarres.widthMm}
            height={composition.zoneCodeBarres.heightMm}
            fill="var(--color-danger-doux)"
            stroke="var(--color-danger)"
            strokeWidth={0.4}
          />
          <text
            x={composition.zoneCodeBarres.xMm + composition.zoneCodeBarres.widthMm / 2}
            y={composition.zoneCodeBarres.yMm + composition.zoneCodeBarres.heightMm / 2}
            textAnchor="middle"
            fontSize={4}
            fill="var(--color-danger)"
          >
            code-barres KDP
          </text>
        </>
      )}

      <text
        x={rogne + marge + 4}
        y={rogne + marge + 10}
        fontSize={5}
        fill="var(--color-encre-douce)"
      >
        4e de couverture
      </text>
      <text
        x={debutDos + spineMm + marge + 4}
        y={rogne + marge + 12}
        fontSize={7}
        fill="var(--color-encre)"
      >
        {titre.length > 34 ? `${titre.slice(0, 34)}…` : titre}
      </text>
      <text
        x={debutDos + spineMm + marge + 4}
        y={heightMm - rogne - marge - 6}
        fontSize={5}
        fill="var(--color-encre-douce)"
      >
        {auteur}
      </text>
    </svg>
  );
}

function Cote({ terme, valeur }: { terme: string; valeur: string }): ReactNode {
  return (
    <div>
      <dt className="text-encre-douce">{terme}</dt>
      <dd className={joindre("font-medium tabular-nums")}>{valeur}</dd>
    </div>
  );
}
