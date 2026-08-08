"use client";

import type { ReactNode } from "react";
import { useActionState, useState } from "react";
import { Bouton } from "@/components/ui";
import { enregistrerCorrection, type ResultatRegeneration } from "./actions";

/**
 * L'ÉDITEUR DE CHAPITRE (docs/14 §2, onglet Manuscrit ; docs/06 §5, ligne 5).
 *
 * « Éditeur Markdown en rendu riche, diff entre versions » : ce qui suit est la moitié
 * ÉDITABLE, sur le pivot brut. Le rendu riche viendra ensuite — corriger un texte demande de
 * voir ses balises (`{{aretenir}}`, `{{fig:…}}`), pas de les masquer : c'est le seul endroit
 * du produit où l'on écrit du pivot à la main, et un éditeur qui les cacherait ferait
 * produire du texte que le parseur refuserait ensuite.
 *
 * REPLIÉ PAR DÉFAUT, et ce n'est pas une timidité d'interface. On lit un manuscrit bien plus
 * souvent qu'on ne le corrige, et un champ de saisie ouvert sur chaque chapitre invite à
 * taper dans un texte que le pipeline va peut-être réécrire. Le geste doit être délibéré.
 *
 * Ce que cet écran ne fait PAS : juger. L'étape de Tribunal du chapitre repasse en attente et
 * repartira à la reprise du run (docs/06 §5) — c'est le pipeline qui relit, jamais l'éditeur.
 */
export function Editeur({
  bookId,
  chapterId,
  contenu,
  numeroVersion,
  producedBy,
}: {
  bookId: string;
  chapterId: string;
  contenu: string;
  numeroVersion: number;
  producedBy: string;
}): ReactNode {
  const [etat, action, enCours] = useActionState<ResultatRegeneration | undefined, FormData>(
    enregistrerCorrection,
    undefined,
  );
  const [ouvert, setOuvert] = useState(false);

  if (!ouvert) {
    return (
      <div className="flex items-center gap-3 text-sm text-encre-douce">
        <Bouton
          type="button"
          variante="discret"
          onClick={() => setOuvert(true)}
          data-testid={`editer-${chapterId}`}
        >
          Corriger ce texte
        </Bouton>
        <span>
          version {numeroVersion}
          {producedBy === "user" ? " — corrigée à la main" : ` — ${producedBy}`}
        </span>
        {etat?.message !== undefined && <span className="text-accent">{etat.message}</span>}
      </div>
    );
  }

  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="bookId" value={bookId} />
      <input type="hidden" name="chapterId" value={chapterId} />
      <label className="block text-sm font-medium" htmlFor={`contenu-${chapterId}`}>
        Texte du chapitre (Markdown pivot — les balises {"{{…}}"} sont conservées telles quelles)
      </label>
      <textarea
        id={`contenu-${chapterId}`}
        name="contenu"
        defaultValue={contenu}
        rows={20}
        spellCheck
        className="w-full rounded-lg border border-bord bg-fond-carte p-3 font-edition text-[0.95rem] leading-relaxed"
        data-testid={`champ-contenu-${chapterId}`}
      />
      <p className="text-sm text-encre-douce">
        La version précédente est conservée : rien n&apos;est écrasé. Si une fabrication est en
        pause, le chapitre repassera devant les juges à la reprise.
      </p>
      <div className="flex gap-2">
        <Bouton type="submit" disabled={enCours} data-testid={`enregistrer-${chapterId}`}>
          {enCours ? "Enregistrement…" : "Enregistrer la correction"}
        </Bouton>
        <Bouton type="button" variante="discret" onClick={() => setOuvert(false)}>
          Fermer
        </Bouton>
      </div>
      {etat?.erreur !== undefined && (
        <p className="text-sm text-alerte" data-testid={`erreur-${chapterId}`}>
          {etat.erreur}
        </p>
      )}
      {etat?.message !== undefined && <p className="text-sm">{etat.message}</p>}
    </form>
  );
}
