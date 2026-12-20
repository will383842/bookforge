import type { ReactNode } from "react";
import Link from "next/link";
import { Badge, BandeauErreur } from "@/components/ui";
import { listerAuteurs } from "@/lib/auteurs/service";
import { optionsAuteurs } from "@/lib/reglages-console/auteurs";
import { lireReglages } from "@/lib/reglages-console/reglages";
import { FormulaireReglages } from "./formulaire";
import { CarteConnexion } from "./connexion";

export const dynamic = "force-dynamic";

/** RÉGLAGES de la console : gardés sur ce PC. Aucun champ pour coller une clé. */
export default async function Reglages(): Promise<ReactNode> {
  let lecture;
  let auteurs;
  try {
    [lecture, auteurs] = await Promise.all([lireReglages(), listerAuteurs()]);
  } catch {
    return (
      <BandeauErreur
        cause="Les réglages ne peuvent pas être lus."
        reparation="Le dossier de la console n'est pas accessible. Vérifie qu'il existe et que tu peux y écrire, puis réessaie."
        action={
          <a
            href="/reglages"
            className="rounded-lg border border-bord bg-fond-carte px-4 py-2 text-sm font-medium"
          >
            Réessayer
          </a>
        }
      />
    );
  }
  const choix = optionsAuteurs(auteurs.fiches, lecture.valeur.auteurId);
  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="font-edition text-3xl font-semibold tracking-tight">Réglages</h1>
        <p className="max-w-prose text-encre-douce">
          Ce qui doit servir de départ à chaque nouveau livre. Tout est gardé sur ce PC.
        </p>
        <p
          className="max-w-prose rounded-[var(--radius-carte)] border border-bord bg-fond-doux px-4 py-2 text-sm"
          data-testid="pas-branche"
        >
          Le nouveau livre part de ces réglages (auteur, paiement, plafond, papier). Un brouillon
          déjà commencé ne change jamais. <Badge ton="neutre">pas encore branché</Badge> L'e-mail
          d'alerte : aucun message n'est encore envoyé.
        </p>
      </div>
      {lecture.etat === "abime" && (
        <div
          role="alert"
          className="rounded-[var(--radius-carte)] border-2 border-alerte bg-fond-doux px-5 py-4"
        >
          Le fichier de réglages était illisible : il a été mis de côté et les valeurs de départ
          sont affichées.
        </div>
      )}
      <FormulaireReglages
        reglages={lecture.valeur}
        auteurs={choix.options}
        avertissementAuteur={choix.avertissement}
      />
      <CarteConnexion />
      <p className="text-sm text-encre-douce">
        <Badge ton="neutre">avancé</Badge>{" "}
        <Link href="/reglages/avances" className="underline">
          Réglages du moteur (dossiers, sauvegardes)
        </Link>
      </p>
    </div>
  );
}
