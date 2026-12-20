"use client";

import type { ReactNode } from "react";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Maximize2 } from "lucide-react";
import {
  delaiSuivi,
  MAX_VERIFICATIONS,
  phaseApresEnvoi,
  phaseApresSuivi,
  type PhaseRefaire,
  type RetourSuivi,
} from "@/lib/couverture-console/suivi-refaire";
import { cleRemarque, effacerRemarque, garderRemarque, lireRemarque } from "@/lib/livres/remarque";
import type { FicheSchema } from "@/lib/couverture-console/schemas";
import { demanderRefaire, suivreCommande } from "./actions";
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
  const [illisible, setIllisible] = useState(false);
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
      {fiche.url !== null && fiche.aImage && illisible ? (
        <p
          role="alert"
          data-testid={`illisible-${fiche.id}`}
          className="rounded-lg border border-danger p-4 text-sm text-danger"
        >
          Lecture impossible : ce schéma ne s'affiche pas. Réessaie dans un instant.
        </p>
      ) : fiche.url !== null && fiche.aImage ? (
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
            onError={() => setIllisible(true)}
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

/** Une remarque écrite n'est jamais perdue : clé stable par livre et schéma (voir DECISIONS.md). */
const cleSaisie = (livre: string, schema: string): string =>
  cleRemarque(livre, `schema-${schema}`, "0");

function stockage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function FormulaireRefaire({
  livre,
  fiche,
  actif,
}: {
  livre: string;
  fiche: FicheAffichee;
  actif: boolean;
}): ReactNode {
  const router = useRouter();
  const [rechargement, demarrerRechargement] = useTransition();
  const [ouvert, setOuvert] = useState(false);
  const [remarque, setRemarque] = useState("");
  const [envoi, setEnvoi] = useState<PhaseRefaire>({ phase: "repos" });
  const [abandon, setAbandon] = useState(false);
  const idChamp = useId();
  // Un seul envoi à la fois, même sur double clic (le rendu n'a pas encore bloqué le bouton).
  const enCours = useRef(false);
  const cle = cleSaisie(livre, fiche.id);

  // Remarque gardée localement : restaurée à l'ouverture de la page (règle 8).
  useEffect(() => {
    const gardee = lireRemarque(stockage(), cle);
    if (gardee !== null && gardee !== "") {
      setRemarque(gardee);
      setOuvert(true);
    }
  }, [cle]);

  function saisir(texte: string): void {
    setRemarque(texte);
    if (texte === "") effacerRemarque(stockage(), cle);
    else garderRemarque(stockage(), cle, texte);
  }

  // Suivi jusqu'à l'issue : la commande envoyée n'est pas un résultat (règle 7).
  const idAttente = envoi.phase === "attente" ? envoi.id : null;
  useEffect(() => {
    if (idAttente === null) return;
    let annule = false;
    let essai = 0;
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    const planifier = (): void => {
      minuterie = setTimeout(() => void lire(), delaiSuivi(essai));
    };
    const lire = async (): Promise<void> => {
      if (annule) return;
      if (document.hidden) {
        planifier(); // onglet caché : on ne lit pas, on repasse plus tard
        return;
      }
      essai += 1;
      let suivi: RetourSuivi;
      try {
        suivi = await suivreCommande({ livre, id: idAttente });
      } catch {
        suivi = { statut: "inconnue" };
      }
      if (annule) return;
      const suivante = phaseApresSuivi({ phase: "attente", id: idAttente }, suivi);
      if (suivante.phase === "acceptee") {
        effacerRemarque(stockage(), cle);
        setRemarque("");
        setEnvoi(suivante);
        demarrerRechargement(() => router.refresh());
        return;
      }
      if (suivante.phase === "refusee_moteur") {
        setEnvoi(suivante);
        return;
      }
      if (essai >= MAX_VERIFICATIONS) {
        setAbandon(true);
        return;
      }
      planifier();
    };
    planifier();
    return () => {
      annule = true;
      if (minuterie !== undefined) clearTimeout(minuterie);
    };
  }, [idAttente, livre, cle, router]);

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
      // « Envoyée » n'est PAS « faite » ; « incertaine » reste incertaine.
      setEnvoi(phaseApresEnvoi(r));
    } catch {
      // Réponse perdue : on ne sait pas si la commande est partie. Même identifiant au réessai.
      setEnvoi({ phase: "incertaine", id: fiche.idCommande });
    } finally {
      enCours.current = false;
    }
  }

  if (envoi.phase === "attente") {
    return (
      <div data-testid={`attente-${fiche.id}`} className="space-y-2">
        <ReponseEnvoyee />
        {abandon && (
          <p className="text-sm text-encre-douce" data-testid={`attente-longue-${fiche.id}`}>
            Le moteur n'a pas encore répondu. Tu peux fermer la page : reviens plus tard.
          </p>
        )}
      </div>
    );
  }
  if (envoi.phase === "acceptee") {
    return (
      <p
        role="status"
        data-testid={`acceptee-${fiche.id}`}
        className="text-sm font-bold text-succes"
      >
        Le moteur a pris ta demande en compte : ce schéma va être refait.
      </p>
    );
  }
  if (envoi.phase === "refusee_moteur") {
    return (
      <div className="space-y-2" role="alert" data-testid={`refusee-${fiche.id}`}>
        <p className="text-sm text-danger">Le moteur a refusé ta demande : {envoi.raison}</p>
        <p className="text-sm text-encre-douce">Ta remarque est gardée.</p>
        <Bouton
          variante="secondaire"
          taille="petit"
          disabled={rechargement}
          data-testid={`nouvelle-demande-${fiche.id}`}
          onClick={() => {
            setEnvoi({ phase: "repos" });
            setOuvert(true);
            // Nouvelle intention : un nouvel identifiant de commande arrive avec la page relue.
            demarrerRechargement(() => router.refresh());
          }}
        >
          Faire une nouvelle demande
        </Bouton>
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
        onChange={(e) => saisir(e.target.value)}
        data-testid={`remarque-${fiche.id}`}
        className="w-full rounded-lg border-2 border-bord bg-fond-carte p-3 text-base"
      />
      {envoi.phase === "incertaine" && (
        <p role="alert" data-testid={`incertaine-${fiche.id}`} className="text-sm text-alerte">
          Je ne suis pas sûr que ta demande soit partie. Tu peux réessayer : rien ne sera envoyé
          deux fois.
        </p>
      )}
      {envoi.phase === "erreur" &&
        (envoi.perimee ? (
          <EmpreintePerimee
            action={
              <Bouton
                variante="secondaire"
                taille="petit"
                disabled={rechargement}
                data-testid={`recharger-${fiche.id}`}
                onClick={() => {
                  // La page est relue sans navigation : la remarque saisie reste à l'écran et en mémoire locale.
                  setEnvoi({ phase: "repos" });
                  demarrerRechargement(() => router.refresh());
                }}
              >
                Recharger le schéma
              </Bouton>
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
          disabled={envoi.phase === "envoi" || !actif || rechargement}
          data-testid={`envoyer-${fiche.id}`}
        >
          {envoi.phase === "envoi"
            ? "Envoi…"
            : envoi.phase === "incertaine"
              ? "Réessayer l'envoi"
              : "Envoyer la demande"}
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
  const [illisibleGrand, setIllisibleGrand] = useState(false);
  useEffect(() => setIllisibleGrand(false), [fiche]);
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
      {fiche?.url != null && illisibleGrand && (
        <p role="alert" className="mt-4 text-danger">
          Lecture impossible : ce schéma ne s'affiche pas.
        </p>
      )}
      {fiche?.url != null && !illisibleGrand && (
        <img
          src={fiche.url}
          alt={`Schéma « ${fiche.nom} », en grand`}
          onError={() => setIllisibleGrand(true)}
          className="mt-4 max-h-[75vh] w-full rounded-lg bg-white object-contain"
          style={noirBlanc ? { filter: FILTRE_NB } : undefined}
        />
      )}
    </dialog>
  );
}
