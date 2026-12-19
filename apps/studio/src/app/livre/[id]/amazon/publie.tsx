"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Carte, Bouton } from "@/components/ui";
import { construireDeclaration } from "@/lib/amazon-console/commande";
import { phraseStatut } from "@/lib/amazon-console/vue";
import { statutCommande } from "@/lib/amazon-console/etat-commande";
import { envoyerCommande, verifierEnvoi } from "@/lib/source/actions";

type Phase =
  | { nom: "saisie" }
  | { nom: "envoi" }
  | { nom: "envoyee" }
  | { nom: "incertaine" }
  | { nom: "refusee"; raison: string };

/**
 * « C'est publié, voici le lien ». Le lien est contrôlé ici ET par le schéma de la
 * commande. L'identifiant vient du serveur et est gardé tel quel : double clic, nouvel
 * essai ou rechargement de la page ne créent jamais une seconde commande.
 */
export function FormulairePublie({
  livre,
  langue,
  idCommande,
  traitees,
}: {
  livre: string;
  langue: string;
  /** Créé par le serveur à l'affichage, gardé pour toute l'intention. */
  idCommande: string;
  /** `commandesTraitees` du dernier `etat.json` lu (liste bornée à 200 par le contrat). */
  traitees: unknown;
}): ReactNode {
  const routeur = useRouter();
  const id = useRef(idCommande);
  const verrou = useRef(false);
  const [lien, setLien] = useState("");
  const [erreurLien, setErreurLien] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ nom: "saisie" });

  const traitee = statutCommande({ commandesTraitees: traitees }, id.current);

  const attendre = phase.nom === "envoyee" && traitee.statut === "en_attente";
  useEffect(() => {
    if (!attendre) return;
    // Actualisation douce : toutes les 20 s, onglet visible seulement, 30 fois au plus.
    let fois = 0;
    const minuteur = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      fois += 1;
      if (fois > 30) clearInterval(minuteur);
      else routeur.refresh();
    }, 20_000);
    return () => clearInterval(minuteur);
  }, [attendre, routeur]);

  async function envoyer(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (verrou.current) return;
    const r = construireDeclaration({ id: id.current, livre, lien, langue });
    if (!r.ok) {
      setErreurLien(r.raison);
      return;
    }
    setErreurLien(null);
    verrou.current = true;
    setPhase({ nom: "envoi" });
    try {
      const rep = await envoyerCommande(r.commande);
      if (rep.statut === "refusee") {
        setPhase({ nom: "refusee", raison: rep.raison });
        verrou.current = false;
      } else if (rep.statut === "incertaine") {
        setPhase({ nom: "incertaine" });
        verrou.current = false;
      } else {
        setPhase({ nom: "envoyee" });
      }
    } catch {
      setPhase({ nom: "incertaine" });
      verrou.current = false;
    }
  }

  async function reverifier(): Promise<void> {
    try {
      const rep = await verifierEnvoi(id.current);
      if (rep.statut === "refusee") setPhase({ nom: "refusee", raison: rep.raison });
      else if (rep.statut !== "incertaine") setPhase({ nom: "envoyee" });
    } catch {
      /* on garde « incertaine » : le texte saisi reste là */
    }
  }

  const envoyee = phase.nom === "envoyee";
  return (
    <Carte className="space-y-4" data-testid="bloc-publie">
      <form onSubmit={(e) => void envoyer(e)} className="space-y-3" noValidate>
        <label className="flex flex-col gap-1 font-medium" htmlFor="lien-amazon">
          Ton livre est en vente ? Colle ici son lien Amazon
        </label>
        <input
          id="lien-amazon"
          name="lien"
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://www.amazon.fr/…"
          value={lien}
          disabled={envoyee}
          aria-invalid={erreurLien !== null}
          aria-describedby="aide-lien"
          onChange={(e) => setLien(e.target.value)}
          className="min-h-12 w-full rounded-2xl border-2 border-bord-doux bg-fond-carte px-4 text-base"
          data-testid="champ-lien"
        />
        <p id="aide-lien" className="text-sm text-encre-douce">
          Seuls les liens https:// d'un site Amazon sont acceptés.
        </p>
        {erreurLien !== null && (
          <p role="alert" className="font-medium text-danger" data-testid="erreur-lien">
            {erreurLien}
          </p>
        )}
        <Bouton
          type="submit"
          disabled={phase.nom === "envoi" || envoyee}
          data-testid="envoyer-publie"
        >
          {phase.nom === "envoi" ? "Envoi…" : "Enregistrer le lien"}
        </Bouton>
      </form>

      {phase.nom === "refusee" && (
        <p role="alert" className="font-medium text-danger" data-testid="publie-refuse">
          Non envoyé : {phase.raison}
        </p>
      )}
      {phase.nom === "incertaine" && (
        <div role="status" className="space-y-2" data-testid="publie-incertain">
          <p>
            On ne sait pas si l'envoi est arrivé. Ton lien est gardé : vérifie avant de renvoyer.
          </p>
          <Bouton variante="secondaire" taille="petit" onClick={() => void reverifier()}>
            Vérifier l'envoi
          </Bouton>
        </div>
      )}
      {(envoyee || traitee.statut !== "en_attente") && (
        <p role="status" data-testid="publie-statut">
          {traitee.statut === "en_attente"
            ? `Envoyé. ${phraseStatut(traitee)}`
            : phraseStatut(traitee)}
        </p>
      )}
    </Carte>
  );
}
