"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Carte, Bouton } from "@/components/ui";
import { construireDeclaration } from "@/lib/amazon-console/commande";
import { AIDE_LIEN } from "@/lib/amazon-console/lien";
import { phraseStatut } from "@/lib/amazon-console/vue";
import {
  ecrireEnvoi,
  lireEnvoi,
  oublierEnvoi,
  type EnvoiLocal,
} from "@/lib/amazon-console/envoi-local";
import { choisirAffichage } from "@/lib/amazon-console/intention";
import { envoyerLaCommande, verifierLaCommande } from "@/lib/livres/actions";

type Phase =
  { nom: "saisie" } | { nom: "envoi" } | { nom: "incertaine" } | { nom: "refusee"; raison: string };

const SONDAGES_MAX = 30;

function stockage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const nouvelId = (): string => `cmd-${crypto.randomUUID()}`;

function dateFr(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "date inconnue";
  return d.toLocaleString("fr-FR", {
    timeZone: "Europe/Paris",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * « C'est publié, voici le lien ». Le lien est contrôlé ici ET par le schéma de la
 * commande. L'identifiant d'une intention est créé une fois et gardé avec le lien envoyé
 * (dans le navigateur, par livre et par langue) : double clic, nouvel essai ou rechargement
 * ne créent jamais une seconde commande, et le résultat se retrouve après F5. Un nouvel
 * identifiant n'est créé qu'après un refus, explicitement.
 */
export function FormulairePublie({
  livre,
  langue,
  idCommande,
  traitees,
  desactive,
}: {
  livre: string;
  langue: string;
  /** Créé par le serveur à l'affichage ; devient l'identifiant de la première intention. */
  idCommande: string;
  /** `commandesTraitees` du dernier `etat.json` lu (liste bornée à 200 par le contrat). */
  traitees: unknown;
  /** Phrase qui dit pourquoi l'envoi est impossible (donnée du cache), sinon `null`. */
  desactive: string | null;
}): ReactNode {
  const routeur = useRouter();
  const idIntention = useRef(idCommande);
  const verrou = useRef(false);
  const [lu, setLu] = useState(false);
  const [envoi, setEnvoi] = useState<EnvoiLocal | null>(null);
  const [lien, setLien] = useState("");
  const [erreurLien, setErreurLien] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ nom: "saisie" });
  const [sondagesEpuises, setSondagesEpuises] = useState(false);

  const relire = useCallback(() => setEnvoi(lireEnvoi(stockage(), livre, langue)), [livre, langue]);
  useEffect(() => {
    relire();
    setLu(true);
    // Deux onglets sur le même livre : l'envoi de l'un apparaît dans l'autre.
    window.addEventListener("storage", relire);
    return () => window.removeEventListener("storage", relire);
  }, [relire]);

  const affichage = choisirAffichage(envoi, { commandesTraitees: traitees });
  const attendre =
    affichage.forme === "resultat" && affichage.statut.statut === "en_attente" && !sondagesEpuises;
  useEffect(() => {
    if (!attendre) return;
    // Actualisation douce : toutes les 20 s, onglet visible seulement, 30 fois au plus.
    let fois = 0;
    const minuteur = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      fois += 1;
      if (fois > SONDAGES_MAX) {
        clearInterval(minuteur);
        setSondagesEpuises(true);
      } else routeur.refresh();
    }, 20_000);
    return () => clearInterval(minuteur);
  }, [attendre, routeur]);

  async function envoyer(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (verrou.current || desactive !== null) return;
    const r = construireDeclaration({ id: idIntention.current, livre, lien, langue });
    if (!r.ok) {
      setErreurLien(r.raison);
      return;
    }
    setErreurLien(null);
    verrou.current = true;
    setPhase({ nom: "envoi" });
    const essai: EnvoiLocal = {
      id: idIntention.current,
      lien: lien.trim(),
      le: new Date().toISOString(),
    };
    // Gardé AVANT l'envoi : si la page se recharge, l'identifiant et le lien ne sont pas perdus.
    ecrireEnvoi(stockage(), livre, langue, essai);
    try {
      const rep = await envoyerLaCommande(r.commande);
      if (rep.statut === "refusee") {
        // Refus avant toute prise en compte : rien n'a été écrit, un nouvel essai a un nouvel identifiant.
        oublierEnvoi(stockage(), livre, langue);
        idIntention.current = nouvelId();
        setPhase({ nom: "refusee", raison: rep.raison });
        verrou.current = false;
      } else if (rep.statut === "incertaine") {
        setPhase({ nom: "incertaine" });
        setEnvoi(essai);
        verrou.current = false;
      } else {
        setPhase({ nom: "saisie" });
        setEnvoi(essai);
        setSondagesEpuises(false);
        verrou.current = false;
      }
    } catch {
      setPhase({ nom: "incertaine" });
      setEnvoi(essai);
      verrou.current = false;
    }
  }

  async function reverifier(): Promise<void> {
    if (envoi === null) return;
    try {
      const rep = await verifierLaCommande(envoi.id);
      if (rep.statut === "refusee") {
        oublierEnvoi(stockage(), livre, langue);
        idIntention.current = nouvelId();
        setEnvoi(null);
        setPhase({ nom: "refusee", raison: rep.raison });
      } else if (rep.statut !== "incertaine") {
        setPhase({ nom: "saisie" });
      }
    } catch {
      /* on garde « incertaine » : le texte saisi reste là */
    }
  }

  /** Après un refus du moteur : on repart avec un NOUVEL identifiant, le lien saisi est gardé. */
  function nouvelEssai(): void {
    if (envoi !== null) setLien(envoi.lien);
    oublierEnvoi(stockage(), livre, langue);
    idIntention.current = nouvelId();
    verrou.current = false;
    setEnvoi(null);
    setPhase({ nom: "saisie" });
  }

  const montrerFormulaire =
    affichage.forme === "formulaire" ||
    (affichage.forme === "resultat" && phase.nom === "incertaine");
  const bloque = !lu || phase.nom === "envoi" || desactive !== null;

  return (
    <Carte className="space-y-4" data-testid="bloc-publie">
      {desactive !== null && (
        <p role="status" className="font-medium text-alerte" data-testid="envoi-desactive">
          {desactive}
        </p>
      )}

      {affichage.forme !== "formulaire" && (
        <div className="space-y-2" data-testid="publie-dernier-envoi">
          <p>
            Dernier lien envoyé le {dateFr(affichage.envoi.le)} :{" "}
            <span className="break-all font-mono text-sm">{affichage.envoi.lien}</span>
          </p>
          <p
            role={affichage.forme === "refus" ? "alert" : "status"}
            className={affichage.forme === "refus" ? "font-medium text-danger" : undefined}
            data-testid="publie-statut"
          >
            {affichage.statut.statut === "en_attente"
              ? `Envoyé. ${phraseStatut(affichage.statut)}`
              : phraseStatut(affichage.statut)}
            {affichage.statut.statut === "acceptee" && affichage.statut.le !== ""
              ? ` (le ${dateFr(affichage.statut.le)})`
              : ""}
          </p>
          {attendre === false && sondagesEpuises && (
            <p role="status" data-testid="publie-sondage-fini">
              Toujours pas de réponse du moteur : actualise la page plus tard pour la voir.
            </p>
          )}
          {affichage.forme === "refus" && (
            <Bouton
              variante="secondaire"
              onClick={nouvelEssai}
              disabled={desactive !== null}
              data-testid="nouvel-essai"
            >
              Corriger et renvoyer
            </Bouton>
          )}
        </div>
      )}

      {montrerFormulaire && (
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
            placeholder="https://www.amazon.fr/…/dp/…"
            value={lien}
            disabled={bloque}
            aria-invalid={erreurLien !== null}
            aria-describedby="aide-lien"
            onChange={(e) => setLien(e.target.value)}
            className="min-h-12 w-full rounded-2xl border-2 border-bord-doux bg-fond-carte px-4 text-base disabled:opacity-60"
            data-testid="champ-lien"
          />
          <p id="aide-lien" className="text-sm text-encre-douce">
            {AIDE_LIEN}
          </p>
          {erreurLien !== null && (
            <p role="alert" className="font-medium text-danger" data-testid="erreur-lien">
              {erreurLien}
            </p>
          )}
          <Bouton type="submit" disabled={bloque} data-testid="envoyer-publie">
            {phase.nom === "envoi" ? "Envoi…" : "Enregistrer le lien"}
          </Bouton>
        </form>
      )}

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
    </Carte>
  );
}
