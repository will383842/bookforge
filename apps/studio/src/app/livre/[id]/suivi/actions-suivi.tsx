"use client";
import type { ReactNode } from "react";
import { useState } from "react";
import { FenetreConfirmation } from "@/components/ui-interactif";
import { formaterDollars } from "@/components/etats";
import { libelleEnvoi, peutAgir, type EtatEnvoi } from "@/lib/livres/envoi";
import { dollarsVersCentimes } from "@/lib/livres/montants";
import { useEnvoi } from "@/lib/livres/utiliser-envoi";

/**
 * Arrêter proprement, Reprendre, changer le plafond (cadre 3.8e, point 3). Chaque geste
 * demande une confirmation, a son propre identifiant de commande (créé par le serveur) et
 * montre « en attente de prise en compte » : une commande envoyée n'est pas un résultat.
 */

const BOUTON =
  "inline-flex min-h-12 items-center justify-center rounded-full px-5 font-bold disabled:cursor-not-allowed disabled:opacity-60";

function Retour({ e, arret = false }: { e: EtatEnvoi; arret?: boolean }): ReactNode {
  if (e.phase === "repos") return null;
  const texte =
    arret && e.phase === "en_attente"
      ? "Arrêt demandé, en attente de prise en compte. L'étape en cours se termine d'abord : rien n'est coupé en plein travail."
      : libelleEnvoi(e);
  return (
    <p
      role={e.phase === "refusee" ? "alert" : "status"}
      data-testid={`retour-${e.phase}`}
      className="text-base"
    >
      {texte}
    </p>
  );
}

export function ActionsSuivi({
  livre,
  peutArreter,
  peutReprendre,
  peutPlafond,
  totalCentimes,
  plafondCentimes,
  depuisCache = false,
  ids,
}: {
  livre: string;
  peutArreter: boolean;
  peutReprendre: boolean;
  peutPlafond: boolean;
  totalCentimes: number;
  plafondCentimes: number;
  /** Donnée venue du cache : les gestes sont désactivés, la raison écrite. */
  depuisCache?: boolean;
  ids: { arreter: string; reprendre: string; plafond: string };
}): ReactNode {
  const arret = useEnvoi(ids.arreter);
  const reprise = useEnvoi(ids.reprendre);
  const plafond = useEnvoi(ids.plafond);
  const [confirme, setConfirme] = useState<"arreter" | "reprendre" | "plafond" | null>(null);
  const [saisie, setSaisie] = useState("");
  const centimes = dollarsVersCentimes(saisie);
  const erreurPlafond =
    saisie.trim() === ""
      ? null
      : centimes === null
        ? "Écris un montant en dollars, par exemple 60 ou 12,50."
        : centimes < totalCentimes
          ? `Le plafond doit couvrir au moins ce qui est déjà dépensé (${formaterDollars(totalCentimes)}).`
          : null;

  if (!peutArreter && !peutReprendre && !peutPlafond) return null;

  return (
    <section aria-label="Actions sur le livre" className="space-y-5" data-testid="actions-suivi">
      {depuisCache && (
        <p role="status" data-testid="actions-gelees" className="text-base text-encre-douce">
          Ces gestes sont désactivés : l'écran montre la dernière lecture gardée, pas l'état actuel
          du livre. Reviens en ligne puis actualise.
        </p>
      )}
      {peutArreter && (
        <div className="space-y-2">
          <button
            type="button"
            data-testid="bouton-arreter"
            disabled={!peutAgir(arret.etat, depuisCache)}
            onClick={() => setConfirme("arreter")}
            className={`${BOUTON} border-2 border-danger bg-danger-doux text-danger hover:bg-danger hover:text-white`}
          >
            Arrêter proprement
          </button>
          <Retour e={arret.etat} arret />
        </div>
      )}
      {peutReprendre && (
        <div className="space-y-2">
          <button
            type="button"
            data-testid="bouton-reprendre"
            disabled={!peutAgir(reprise.etat, depuisCache)}
            onClick={() => setConfirme("reprendre")}
            className={`${BOUTON} bg-accent text-white hover:bg-accent-fort`}
          >
            Reprendre
          </button>
          <Retour e={reprise.etat} />
        </div>
      )}
      {peutPlafond && (
        <form
          className="space-y-2"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (centimes !== null && erreurPlafond === null) setConfirme("plafond");
          }}
        >
          <label htmlFor="champ-plafond" className="block text-base font-bold">
            Changer le plafond (en dollars)
          </label>
          <p className="text-base text-encre-douce">
            Plafond actuel : {formaterDollars(plafondCentimes)}.
          </p>
          <div className="flex flex-wrap items-start gap-3">
            <input
              id="champ-plafond"
              data-testid="champ-plafond"
              inputMode="decimal"
              autoComplete="off"
              value={saisie}
              onChange={(ev) => setSaisie(ev.target.value)}
              aria-invalid={erreurPlafond !== null}
              aria-describedby="aide-plafond"
              className="min-h-12 w-40 rounded-xl border-2 border-bord bg-fond-carte px-3 text-base"
            />
            <button
              type="submit"
              data-testid="bouton-changer-plafond"
              disabled={
                centimes === null || erreurPlafond !== null || !peutAgir(plafond.etat, depuisCache)
              }
              className={`${BOUTON} border-2 border-encre bg-fond-carte text-encre hover:bg-encre hover:text-fond-carte`}
            >
              Changer le plafond
            </button>
          </div>
          <p id="aide-plafond" className="text-base text-danger" aria-live="polite">
            {erreurPlafond ?? ""}
          </p>
          <Retour e={plafond.etat} />
        </form>
      )}

      <FenetreConfirmation
        ouverte={confirme === "arreter"}
        titre="Arrêter le livre ?"
        libelleConfirmer="Oui, arrêter"
        onAnnuler={() => setConfirme(null)}
        onConfirmer={() => {
          setConfirme(null);
          void arret.envoyer((id) => ({ version: 1, id, livre, type: "arreter" }));
        }}
      >
        <p>L'étape en cours se termine d'abord, puis le livre s'arrête. Rien n'est perdu.</p>
      </FenetreConfirmation>
      <FenetreConfirmation
        ouverte={confirme === "reprendre"}
        titre="Reprendre le livre ?"
        libelleConfirmer="Oui, reprendre"
        onAnnuler={() => setConfirme(null)}
        onConfirmer={() => {
          setConfirme(null);
          void reprise.envoyer((id) => ({ version: 1, id, livre, type: "reprendre" }));
        }}
      >
        <p>Le livre repart là où il s'était arrêté. Cela peut coûter des crédits.</p>
      </FenetreConfirmation>
      <FenetreConfirmation
        ouverte={confirme === "plafond"}
        titre="Changer le plafond ?"
        libelleConfirmer="Oui, changer"
        onAnnuler={() => setConfirme(null)}
        onConfirmer={() => {
          setConfirme(null);
          if (centimes === null) return;
          void plafond.envoyer((id) => ({
            version: 1,
            id,
            livre,
            type: "changer_plafond",
            plafondCentimes: centimes,
          }));
        }}
      >
        <p>
          Le plafond passe de {formaterDollars(plafondCentimes)} à{" "}
          {centimes === null ? "—" : formaterDollars(centimes)}.
        </p>
      </FenetreConfirmation>
    </section>
  );
}
