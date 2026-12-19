"use client";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { formaterDollars } from "@/components/ui";
import { PAPIERS } from "@/lib/reglages-console/constantes";
import type { Reglages } from "@/lib/reglages-console/reglages";
import { enregistrer, type RetourEnregistrement } from "./actions";

const champ = "w-full rounded-lg border border-bord bg-fond-carte px-3 py-2 text-base";

export function FormulaireReglages({
  reglages,
  auteurs,
}: {
  reglages: Reglages;
  auteurs: { id: string; nom: string }[];
}): ReactNode {
  const [version, setVersion] = useState(reglages.version);
  const [retour, setRetour] = useState<RetourEnregistrement | null>(null);
  const [attente, demarrer] = useTransition();
  const formulaire = useRef<HTMLFormElement>(null);
  const plafondDepart = (reglages.plafondCentimes / 100).toString().replace(".", ",");

  function soumettre(e: React.FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    if (attente) return;
    const donnees = new FormData(e.currentTarget);
    donnees.set("version", String(version));
    demarrer(async () => {
      const r = await enregistrer(donnees);
      setRetour(r);
      if (r.ok) setVersion(r.version);
    });
  }

  return (
    <form
      ref={formulaire}
      onSubmit={soumettre}
      className="space-y-6"
      data-testid="formulaire-reglages"
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="font-medium">Auteur par défaut</span>
          <select name="auteurId" defaultValue={reglages.auteurId ?? ""} className={champ}>
            <option value="">Je saisis un nom ci-dessous</option>
            {auteurs.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nom}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="font-medium">Nom saisi (si aucune fiche n'est choisie)</span>
          <input
            name="auteurNom"
            defaultValue={reglages.auteurNom}
            maxLength={200}
            className={champ}
          />
        </label>
        <label className="block space-y-1">
          <span className="font-medium">Paiement</span>
          <select name="paiement" defaultValue={reglages.paiement} className={champ}>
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
          <span id="aide-plafond" className="text-sm text-encre-douce">
            Actuellement {formaterDollars(reglages.plafondCentimes)}.
          </span>
        </label>
        <label className="block space-y-1">
          <span className="font-medium">Taille du papier par défaut</span>
          <select name="papier" defaultValue={reglages.papier} className={champ}>
            {PAPIERS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="font-medium">E-mail d'alerte (facultatif)</span>
          <input
            name="emailAlerte"
            type="email"
            defaultValue={reglages.emailAlerte}
            maxLength={200}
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
    </form>
  );
}
