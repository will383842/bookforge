"use client";

import { useActionState, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, ImageUp } from "lucide-react";
import { Bouton, Carte, cn } from "@/components/ui";
import { importerFondCouverture, type ResultatImportFond } from "./import-actions";

/**
 * DÉPOSER SON PROPRE FOND DE COUVERTURE (docs/11 §3, « import manuel drag & drop »).
 *
 * L'option `coverMode: "import"` était offerte dans le wizard depuis le lot 5 et
 * n'aboutissait à aucun écran : il n'y avait littéralement aucun moyen de fournir une
 * image. C'est l'utilisateur qui l'a demandé en regardant une couverture qui ne lui
 * plaisait pas.
 *
 * CE QUE L'ÉCRAN PROMET, ET QU'IL DOIT TENIR. Deux modes aux promesses OPPOSÉES (D-098) :
 * « fond » — le titre, le sous-titre et l'auteur restent composés PAR-DESSUS l'image, en
 * texte vectoriel ; « couverture complète » — l'image porte déjà tous ses textes et rien
 * n'est composé dessus. La mauvaise surprise possible est symétrique (deux titres dans un
 * cas, aucun dans l'autre) : le mode se choisit donc AVANT le dépôt, et le texte de
 * l'écran change avec lui.
 */
export function ImporterFond({
  bookId,
  editionId,
  libelleEdition,
}: {
  bookId: string;
  editionId: string;
  libelleEdition: string;
}): ReactNode {
  const [resultat, action, enCours] = useActionState<ResultatImportFond | undefined, FormData>(
    importerFondCouverture,
    undefined,
  );
  const [survol, setSurvol] = useState(false);
  const [nom, setNom] = useState<string | null>(null);
  const [mode, setMode] = useState<"fond" | "complete">("fond");

  return (
    <Carte className="space-y-4" data-testid={`import-fond-${editionId}`}>
      <div className="space-y-1">
        <h3 className="flex items-center gap-2 font-edition text-lg">
          <ImageUp aria-hidden className="size-4" />
          Importer votre propre image — couverture {libelleEdition}
        </h3>
        <p className="max-w-prose text-sm text-encre-douce">
          {mode === "fond" ? (
            <>
              L&apos;image devient le <strong>fond</strong> de la couverture, continu sur la face,
              le dos et la 4e. Le titre, le sous-titre et le nom d&apos;auteur restent composés en
              texte par-dessus — ne déposez donc pas une couverture qui les porte déjà, vous les
              verriez en double. Format paysage recommandé, au moins 2 400 px de large pour une
              belle impression.
            </>
          ) : (
            <>
              L&apos;image <strong>est</strong> la couverture : titre, dos et 4e compris — rien ne
              sera composé par-dessus, hors le cartouche blanc du code-barres que KDP imprime sur la
              4e. Elle doit être aux proportions <strong>exactes</strong> du full-wrap déplié (les
              cotes sont vérifiées à l&apos;import) : un recadrage déplacerait le dos hors de la
              pliure.
            </>
          )}
        </p>
      </div>

      <form action={action} className="space-y-3">
        <input type="hidden" name="bookId" value={bookId} />
        <input type="hidden" name="editionId" value={editionId} />

        {/*
          LE MODE DU DÉPÔT, choisi AVANT le dépôt : les deux promesses sont opposées
          (« vos textes seront écrits par-dessus » contre « rien ne touchera votre image »),
          et découvrir la mauvaise sur le PDF fabriqué coûte une refabrication.
        */}
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Ce que votre image contient</legend>
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <input
              type="radio"
              name="mode"
              value="fond"
              checked={mode === "fond"}
              onChange={() => setMode("fond")}
              data-testid="mode-fond"
              className="mt-1"
            />
            <span>
              <strong>Un fond seul</strong> — le titre, l&apos;auteur et la 4e sont composés
              par-dessus par BookForge.
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <input
              type="radio"
              name="mode"
              value="complete"
              checked={mode === "complete"}
              onChange={() => setMode("complete")}
              data-testid="mode-complete"
              className="mt-1"
            />
            <span>
              <strong>La couverture complète</strong> — mon image porte déjà tous les textes,
              n&apos;écrivez rien dessus.
            </span>
          </label>
        </fieldset>

        {/*
          Le dépôt par glisser-déposer passe par un `<input type="file">` recouvert plutôt
          que par une zone gérée à la main : l'input natif apporte gratuitement le clavier,
          le lecteur d'écran et le sélecteur du système. Une zone « drop » maison les perd
          tous les trois, et docs/14 §3.6 fait de l'accessibilité une exigence contractuelle.
        */}
        <label
          onDragOver={(evenement) => {
            evenement.preventDefault();
            setSurvol(true);
          }}
          onDragLeave={() => setSurvol(false)}
          onDrop={() => setSurvol(false)}
          className={cn(
            "flex cursor-pointer flex-col items-center gap-2 rounded-[var(--radius-carte)]",
            "border-2 border-dashed border-bord px-6 py-10 text-center transition-colors",
            "focus-within:border-accent hover:border-accent/60",
            survol && "border-accent bg-accent-doux",
          )}
        >
          <ImageUp aria-hidden className="size-6 text-encre-douce" />
          <span className="text-sm font-medium">
            {nom ?? "Glissez une image ici, ou cliquez pour la choisir"}
          </span>
          <span className="text-xs text-encre-douce">JPEG, PNG ou WebP — 40 Mo au plus</span>
          <input
            type="file"
            name="fond"
            accept="image/jpeg,image/png,image/webp"
            required
            data-testid="champ-fond"
            className="sr-only"
            onChange={(evenement) => setNom(evenement.target.files?.[0]?.name ?? null)}
          />
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <Bouton type="submit" disabled={enCours} data-testid="bouton-importer-fond">
            {/* Exigence UX 2 : le bouton DIT qu'il travaille, il ne se contente pas d'être
                grisé — un bouton grisé ressemble à un bouton cassé. */}
            {enCours
              ? "Import et recomposition…"
              : mode === "complete"
                ? "Importer cette couverture"
                : "Importer ce fond"}
          </Bouton>
          <span className="text-xs text-encre-douce">
            La couverture est recomposée, puis les fichiers sont refabriqués.
          </span>
        </div>
      </form>

      {resultat?.erreur !== undefined && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger-doux px-4 py-3 text-sm text-danger"
          data-testid="erreur-import-fond"
        >
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
          {resultat.erreur}
        </p>
      )}
      {resultat?.message !== undefined && (
        <div
          role="status"
          className="space-y-2 rounded-lg border border-succes/40 bg-succes-doux px-4 py-3 text-sm text-succes"
          data-testid="succes-import-fond"
        >
          <p className="flex items-start gap-2">
            <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0" />
            {resultat.message}
          </p>
          {/* L'avertissement de résolution accompagne un SUCCÈS : l'image est acceptée, et
              l'utilisateur mérite de savoir ce qu'elle donnera au papier. */}
          {resultat.avertissement !== undefined && (
            <p className="pl-6 text-encre-douce">{resultat.avertissement}</p>
          )}
        </div>
      )}
    </Carte>
  );
}
