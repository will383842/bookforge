"use client";

import type { ReactNode } from "react";
import { useActionState } from "react";
import { Badge, Bouton, Carte } from "@/components/ui";
import { renvoyerAvecNotes, validerLivre, type ResultatDecision } from "./actions";

/**
 * LES DEUX ISSUES, côte à côte et symétriques (docs/14 §2). Aucune des deux n'est cachée
 * derrière un menu : le point de contrôle existe pour qu'une décision soit PRISE, et un
 * écran qui rend le refus plus difficile que l'acceptation fabrique des acceptations.
 *
 * `useActionState` garde l'écran utilisable pendant l'écriture : les boutons se désarment
 * et disent ce qu'ils font (exigence UX 2 — aucune opération sans indicateur honnête).
 */
export function Decision({
  bookId,
  editionId,
  cibles,
  dejaDecide,
}: {
  bookId: string;
  editionId: string;
  cibles: { valeur: string; libelle: string }[];
  dejaDecide: string | null;
}): ReactNode {
  const [etatValidation, actionValider, validationEnCours] = useActionState<
    ResultatDecision | undefined,
    FormData
  >(validerLivre, undefined);
  const [etatRenvoi, actionRenvoyer, renvoiEnCours] = useActionState<
    ResultatDecision | undefined,
    FormData
  >(renvoyerAvecNotes, undefined);

  return (
    <section aria-labelledby="titre-decision" className="space-y-4">
      <h2 id="titre-decision" className="font-edition text-2xl">
        Votre décision
      </h2>

      {dejaDecide !== null && (
        <p className="text-sm text-encre-douce" data-testid="checkpoint-deja-decide">
          Cette édition est déjà passée en « {dejaDecide} ». Une nouvelle décision reprendra
          par-dessus.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Carte className="flex flex-col gap-3">
          <h3 className="font-medium">Valider → prêt à publier</h3>
          <p className="text-sm text-encre-douce">
            Le livre est bon en l'état. L'édition passe en « prêt » et le kit de publication
            (description, mots-clés, catégories, prix, déclaration IA) s'ouvre dans l'onglet
            Éditions.
          </p>
          <form action={actionValider} className="mt-auto space-y-2">
            <input type="hidden" name="bookId" value={bookId} />
            <input type="hidden" name="editionId" value={editionId} />
            <Bouton type="submit" disabled={validationEnCours} data-testid="bouton-valider">
              {validationEnCours ? "Enregistrement…" : "Valider ce livre"}
            </Bouton>
            {etatValidation?.message !== undefined && (
              <p className="text-sm text-succes" role="status" data-testid="message-validation">
                {etatValidation.message}
              </p>
            )}
            {etatValidation?.erreur !== undefined && (
              <p className="text-sm text-danger" role="alert" data-testid="erreur-validation">
                {etatValidation.erreur}
              </p>
            )}
          </form>
        </Carte>

        <Carte className="flex flex-col gap-3">
          <h3 className="font-medium">Renvoyer avec notes</h3>
          <p className="text-sm text-encre-douce">
            Ce que vous écrivez ici devient la consigne de réécriture. Soyez précis : cochez les
            pièces concernées et dites ce qui ne va pas.
          </p>
          <form action={actionRenvoyer} className="mt-auto space-y-3">
            <input type="hidden" name="bookId" value={bookId} />
            <input type="hidden" name="editionId" value={editionId} />

            {cibles.length > 0 && (
              <fieldset className="space-y-1">
                <legend className="text-sm font-medium">Pièces à reprendre</legend>
                <div className="max-h-40 space-y-1 overflow-auto">
                  {cibles.map((cible) => (
                    <label key={cible.valeur} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        name="cibles"
                        value={cible.valeur}
                        className="size-4 accent-[var(--color-accent)]"
                      />
                      {cible.libelle}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            <label className="block space-y-1">
              <span className="text-sm font-medium">Vos notes</span>
              <textarea
                name="notes"
                rows={4}
                required
                minLength={10}
                data-testid="notes-renvoi"
                placeholder="Ex. : le chapitre 4 promet une méthode et n'en donne aucune ; l'introduction annonce trois parties, il y en a quatre."
                className="w-full rounded-lg border border-bord bg-fond-carte px-3 py-2 text-sm"
              />
            </label>

            <Bouton
              type="submit"
              variante="secondaire"
              disabled={renvoiEnCours}
              data-testid="bouton-renvoyer"
            >
              {renvoiEnCours ? "Enregistrement…" : "Renvoyer avec ces notes"}
            </Bouton>
            {etatRenvoi?.message !== undefined && (
              <p className="text-sm text-succes" role="status" data-testid="message-renvoi">
                {etatRenvoi.message}
              </p>
            )}
            {etatRenvoi?.erreur !== undefined && (
              <p className="text-sm text-danger" role="alert" data-testid="erreur-renvoi">
                {etatRenvoi.erreur}
              </p>
            )}
          </form>
        </Carte>
      </div>

      <p className="text-xs text-encre-douce">
        <Badge>Rappel</Badge> Aucune des deux issues ne publie quoi que ce soit sur Amazon :
        BookForge produit les fichiers et le kit, la mise en ligne reste votre geste.
      </p>
    </section>
  );
}
