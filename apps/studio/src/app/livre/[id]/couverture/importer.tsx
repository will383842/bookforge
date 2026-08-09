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
 * CE QUE L'ÉCRAN PROMET, ET QU'IL DOIT TENIR. Il dit « fond », pas « couverture », et le
 * dit avant le dépôt : le titre, le sous-titre et l'auteur restent composés PAR-DESSUS
 * l'image, en texte vectoriel. Quelqu'un qui déposerait une couverture déjà titrée
 * obtiendrait deux titres — c'est la seule mauvaise surprise possible ici, donc c'est la
 * seule chose que ce texte doit empêcher.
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

  return (
    <Carte className="space-y-4" data-testid={`import-fond-${editionId}`}>
      <div className="space-y-1">
        <h3 className="flex items-center gap-2 font-edition text-lg">
          <ImageUp aria-hidden className="size-4" />
          Importer votre propre fond — {libelleEdition}
        </h3>
        <p className="max-w-prose text-sm text-encre-douce">
          L&apos;image devient le <strong>fond</strong> de la couverture, continu sur la face, le
          dos et la 4e. Le titre, le sous-titre et le nom d&apos;auteur restent composés en texte
          par-dessus — ne déposez donc pas une couverture qui les porte déjà, vous les verriez en
          double. Format paysage recommandé, au moins 2 400 px de large pour une belle impression.
        </p>
      </div>

      <form action={action} className="space-y-3">
        <input type="hidden" name="bookId" value={bookId} />
        <input type="hidden" name="editionId" value={editionId} />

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
            {enCours ? "Import et recomposition…" : "Importer ce fond"}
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
