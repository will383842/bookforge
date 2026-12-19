"use client";
import { useState, useTransition, type ReactNode } from "react";
import { formaterDollars } from "@/components/ui";
import { LIBELLES_PAPIER, PAPIERS } from "@/lib/reglages-console/constantes";
import type { Reglages } from "@/lib/reglages-console/reglages";
import { enregistrer, type RetourEnregistrement } from "./actions";

const champ = "w-full rounded-lg border border-bord bg-fond-carte px-3 py-2 text-base";
const bouton = "rounded-lg border border-bord bg-fond-carte px-4 py-2 text-sm font-medium";

const MESSAGE_PANNE = "Pas enregistré. Ton texte est toujours là : réessaie.";

export function FormulaireReglages({
  reglages,
  auteurs,
  avertissementAuteur,
}: {
  reglages: Reglages;
  auteurs: { id: string; nom: string }[];
  avertissementAuteur: string | null;
}): ReactNode {
  /** Ce que les champs affichent au départ ; « Voir l'autre version » le remplace et remonte le formulaire. */
  const [affiche, setAffiche] = useState<Reglages>(reglages);
  const [remontage, setRemontage] = useState(0);
  const [version, setVersion] = useState(reglages.version);
  /** La dernière valeur ENREGISTRÉE, rendue par l'action (jamais celle du chargement de la page). */
  const [enregistre, setEnregistre] = useState<Reglages>(reglages);
  const [retour, setRetour] = useState<RetourEnregistrement | null>(null);
  const [attente, demarrer] = useTransition();
  const plafondDepart = (affiche.plafondCentimes / 100).toString().replace(".", ",");

  function soumettre(e: React.FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    if (attente) return;
    const donnees = new FormData(e.currentTarget);
    donnees.set("version", String(version));
    demarrer(async () => {
      try {
        const r = await enregistrer(donnees);
        setRetour(r);
        if (r.ok) {
          setVersion(r.valeur.version);
          setEnregistre(r.valeur);
        }
      } catch {
        // Console arrêtée ou réseau coupé : le formulaire reste, la saisie aussi.
        setRetour({ ok: false, code: "erreur", message: MESSAGE_PANNE });
      }
    });
  }

  function garderMaSaisie(): void {
    if (retour === null || retour.ok || retour.code !== "conflit") return;
    setVersion(retour.actuel.version);
    setEnregistre(retour.actuel);
    setRetour(null);
  }

  function voirLAutre(): void {
    if (retour === null || retour.ok || retour.code !== "conflit") return;
    setAffiche(retour.actuel);
    setVersion(retour.actuel.version);
    setEnregistre(retour.actuel);
    setRemontage((n) => n + 1);
    setRetour(null);
  }

  const conflit = retour !== null && !retour.ok && retour.code === "conflit";

  return (
    <form
      key={remontage}
      onSubmit={soumettre}
      className="space-y-6"
      data-testid="formulaire-reglages"
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="font-medium">Auteur par défaut</span>
          <select name="auteurId" defaultValue={affiche.auteurId ?? ""} className={champ}>
            <option value="">Je saisis un nom ci-dessous</option>
            {auteurs.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nom}
              </option>
            ))}
          </select>
          {avertissementAuteur !== null && (
            <span className="block text-sm text-alerte" data-testid="avertissement-auteur">
              {avertissementAuteur}
            </span>
          )}
        </label>
        <label className="block space-y-1">
          <span className="font-medium">Nom saisi (si aucune fiche n'est choisie)</span>
          <input name="auteurNom" defaultValue={affiche.auteurNom} className={champ} />
        </label>
        <label className="block space-y-1">
          <span className="font-medium">Paiement</span>
          <select name="paiement" defaultValue={affiche.paiement} className={champ}>
            <option value="credits_api">Crédits API</option>
            <option value="forfait_max">Forfait Max</option>
          </select>
        </label>
        <label className="block space-y-1">
          <span className="font-medium">Plafond par défaut (en dollars)</span>
          <input
            name="plafond"
            inputMode="decimal"
            defaultValue={plafondDepart}
            className={champ}
            aria-describedby="aide-plafond"
          />
          <span id="aide-plafond" className="text-sm text-encre-douce" data-testid="plafond-actuel">
            Actuellement {formaterDollars(enregistre.plafondCentimes)}.
          </span>
        </label>
        <label className="block space-y-1">
          <span className="font-medium">Taille du papier par défaut</span>
          <select name="papier" defaultValue={affiche.papier} className={champ}>
            {PAPIERS.map((p) => (
              <option key={p} value={p}>
                {LIBELLES_PAPIER[p]}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="font-medium">E-mail d'alerte (facultatif)</span>
          <input
            name="emailAlerte"
            type="email"
            defaultValue={affiche.emailAlerte}
            className={champ}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="submit"
          disabled={attente}
          className="rounded-lg bg-accent px-5 py-2 font-medium text-accent-encre disabled:opacity-60"
        >
          {attente ? "Enregistrement…" : "Enregistrer"}
        </button>
        <p role="status" data-testid="retour-reglages" className="text-sm">
          {retour === null ? "" : retour.ok ? "Réglages enregistrés sur ce PC." : retour.message}
        </p>
      </div>
      {conflit && (
        <div className="flex flex-wrap gap-3" data-testid="choix-conflit">
          <button type="button" className={bouton} onClick={garderMaSaisie}>
            Garder ma saisie
          </button>
          <button type="button" className={bouton} onClick={voirLAutre}>
            Voir l'autre version
          </button>
        </div>
      )}
    </form>
  );
}
