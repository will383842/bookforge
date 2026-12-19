"use client";

import type { ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { Maximize2 } from "lucide-react";
import { estEmpreintePerimee } from "@/lib/couverture-console/refus";
import type { FicheSchema } from "@/lib/couverture-console/schemas";
import { demanderRefaire } from "./actions";
import { Badge, Bouton, Carte, EmpreintePerimee, ReponseEnvoyee } from "@/components/ui";

/** Une fiche et son adresse d'image, calculées côté serveur. */
export interface FicheAffichee extends FicheSchema {
  readonly url: string | null;
  /** Identifiant de commande créé UNE fois par le serveur pour cette intention. */
  readonly idCommande: string;
}

const FILTRE_NB = "grayscale(1) contrast(1.15)";

export function GrilleSchemas({
  livre,
  fiches,
  actionsActives,
}: {
  livre: string;
  fiches: readonly FicheAffichee[];
  /** Faux hors ligne : on lit, on ne répond pas. */
  actionsActives: boolean;
}): ReactNode {
  const [noirBlanc, setNoirBlanc] = useState(false);
  const [agrandi, setAgrandi] = useState<FicheAffichee | null>(null);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          aria-pressed={noirBlanc}
          data-testid="bascule-noir-blanc"
          onClick={() => setNoirBlanc((v) => !v)}
          className="inline-flex min-h-11 items-center rounded-full border-2 border-encre px-4 text-sm font-bold hover:bg-encre hover:text-fond-carte aria-pressed:bg-encre aria-pressed:text-fond-carte"
        >
          Vue noir et blanc
        </button>
        <p className="text-sm text-encre-douce">
          {noirBlanc
            ? "Tu vois les schémas comme à l'impression : sans couleur. Vérifie que tout reste lisible."
            : "Active la vue noir et blanc pour voir comment le livre papier les imprime."}
        </p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="grille-schemas">
        {fiches.map((f) => (
          <li key={f.id}>
            <CarteSchema
              livre={livre}
              fiche={f}
              noirBlanc={noirBlanc}
              actionsActives={actionsActives}
              onAgrandir={() => setAgrandi(f)}
            />
          </li>
        ))}
      </ul>
      <Agrandissement fiche={agrandi} noirBlanc={noirBlanc} onFermer={() => setAgrandi(null)} />
    </div>
  );
}

function CarteSchema({
  livre,
  fiche,
  noirBlanc,
  actionsActives,
  onAgrandir,
}: {
  livre: string;
  fiche: FicheAffichee;
  noirBlanc: boolean;
  actionsActives: boolean;
  onAgrandir: () => void;
}): ReactNode {
  return (
    <Carte className="flex h-full flex-col gap-3" data-testid={`schema-${fiche.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold">{fiche.nom}</h2>
        <Badge
          ton={fiche.etat === "pret" ? "succes" : fiche.etat === "a_refaire" ? "alerte" : "neutre"}
        >
          {fiche.libelle}
        </Badge>
      </div>
      {fiche.url !== null && fiche.aImage ? (
        <button
          type="button"
          onClick={onAgrandir}
          aria-label={`Agrandir le schéma « ${fiche.nom} »`}
          data-testid={`agrandir-${fiche.id}`}
          className="group relative block overflow-hidden rounded-lg border border-bord bg-white"
        >
          {/* Le SVG est affiché par <img> : jamais inséré dans la page. */}
          <img
            src={fiche.url}
            alt={`Schéma « ${fiche.nom} »`}
            loading="lazy"
            data-testid={`image-${fiche.id}`}
            className="h-44 w-full object-contain"
            style={noirBlanc ? { filter: FILTRE_NB } : undefined}
          />
          <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-fond-carte/90 px-2 py-1 text-sm font-bold">
            <Maximize2 aria-hidden className="size-4" /> Agrandir
          </span>
        </button>
      ) : (
        <p className="rounded-lg border border-dashed border-bord p-4 text-sm text-encre-douce">
          Ce schéma est encore en préparation : il n'y a rien à voir pour l'instant.
        </p>
      )}
      {fiche.demandeEnCours && (
        <p role="status" className="text-sm text-alerte">
          Une nouvelle version est demandée. Le moteur la prépare.
        </p>
      )}
      {fiche.peutRefaire && (
        <FormulaireRefaire livre={livre} fiche={fiche} actif={actionsActives} />
      )}
    </Carte>
  );
}

type Envoi =
  | { phase: "repos" }
  | { phase: "envoi" }
  | { phase: "attente"; id: string }
  | { phase: "erreur"; raison: string; perimee: boolean };

function FormulaireRefaire({
  livre,
  fiche,
  actif,
}: {
  livre: string;
  fiche: FicheAffichee;
  actif: boolean;
}): ReactNode {
  const [ouvert, setOuvert] = useState(false);
  const [remarque, setRemarque] = useState("");
  const [envoi, setEnvoi] = useState<Envoi>({ phase: "repos" });
  const idChamp = useId();
  // Un seul envoi à la fois, même sur double clic (le rendu n'a pas encore bloqué le bouton).
  const enCours = useRef(false);

  async function envoyer(): Promise<void> {
    if (enCours.current) return;
    if (remarque.trim() === "") {
      setEnvoi({
        phase: "erreur",
        raison: "Écris une remarque : dis ce qui ne va pas dans ce schéma.",
        perimee: false,
      });
      return;
    }
    if (fiche.empreinte === null) return;
    enCours.current = true;
    setEnvoi({ phase: "envoi" });
    try {
      const r = await demanderRefaire({
        livre,
        schema: fiche.id,
        remarque,
        idCommande: fiche.idCommande,
        empreinte: fiche.empreinte,
      });
      if (r.statut === "refusee") {
        setEnvoi({ phase: "erreur", raison: r.raison, perimee: estEmpreintePerimee(r.raison) });
      } else {
        // « Envoyée » n'est PAS « faite » : on attend que le moteur la prenne en compte.
        setEnvoi({ phase: "attente", id: r.id });
      }
    } catch {
      setEnvoi({
        phase: "erreur",
        raison: "L'envoi n'a pas abouti. Ta remarque est gardée : réessaie dans un instant.",
        perimee: false,
      });
    } finally {
      enCours.current = false;
    }
  }

  if (envoi.phase === "attente") {
    return (
      <div data-testid={`attente-${fiche.id}`}>
        <ReponseEnvoyee />
      </div>
    );
  }
  if (!ouvert) {
    return (
      <Bouton
        variante="secondaire"
        taille="petit"
        disabled={!actif}
        title={actif ? undefined : "Pas d'internet : tu peux lire, pas répondre."}
        data-testid={`refaire-${fiche.id}`}
        onClick={() => setOuvert(true)}
      >
        À refaire
      </Bouton>
    );
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void envoyer();
      }}
    >
      <label htmlFor={idChamp} className="block text-sm font-bold">
        Dis ce qui ne va pas dans ce schéma
      </label>
      <textarea
        id={idChamp}
        required
        rows={4}
        value={remarque}
        onChange={(e) => setRemarque(e.target.value)}
        data-testid={`remarque-${fiche.id}`}
        className="w-full rounded-lg border-2 border-bord bg-fond-carte p-3 text-base"
      />
      {envoi.phase === "erreur" &&
        (envoi.perimee ? (
          <EmpreintePerimee
            action={
              <a href="" className="font-bold underline">
                Recharger le schéma
              </a>
            }
          />
        ) : (
          <p role="alert" data-testid={`erreur-${fiche.id}`} className="text-sm text-danger">
            {envoi.raison}
          </p>
        ))}
      <div className="flex flex-wrap gap-2">
        <Bouton
          type="submit"
          taille="petit"
          disabled={envoi.phase === "envoi" || !actif}
          data-testid={`envoyer-${fiche.id}`}
        >
          {envoi.phase === "envoi" ? "Envoi…" : "Envoyer la demande"}
        </Bouton>
        <Bouton variante="discret" taille="petit" onClick={() => setOuvert(false)}>
          Annuler
        </Bouton>
      </div>
    </form>
  );
}

function Agrandissement({
  fiche,
  noirBlanc,
  onFermer,
}: {
  fiche: FicheAffichee | null;
  noirBlanc: boolean;
  onFermer: () => void;
}): ReactNode {
  const dialogue = useRef<HTMLDialogElement>(null);
  const idTitre = useId();
  useEffect(() => {
    const element = dialogue.current;
    if (element === null) return;
    if (fiche !== null && !element.open) element.showModal();
    if (fiche === null && element.open) element.close();
  }, [fiche]);
  return (
    <dialog
      ref={dialogue}
      aria-labelledby={idTitre}
      data-testid="schema-agrandi"
      onCancel={(e) => {
        e.preventDefault();
        onFermer();
      }}
      className="m-auto w-[min(60rem,calc(100vw-1.5rem))] rounded-3xl border-0 bg-fond p-5 text-encre backdrop:bg-black/60"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id={idTitre} className="text-xl font-bold">
          {fiche?.nom ?? ""}
        </h2>
        <Bouton autoFocus variante="secondaire" taille="petit" onClick={onFermer}>
          Fermer
        </Bouton>
      </div>
      {fiche?.url != null && (
        <img
          src={fiche.url}
          alt={`Schéma « ${fiche.nom} », en grand`}
          className="mt-4 max-h-[75vh] w-full rounded-lg bg-white object-contain"
          style={noirBlanc ? { filter: FILTRE_NB } : undefined}
        />
      )}
    </dialog>
  );
}
