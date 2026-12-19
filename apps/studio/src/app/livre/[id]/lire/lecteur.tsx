"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Bloc } from "@/lib/lecture/blocs";
import { evaluerSelection, MAX_PASSAGE } from "@/lib/lecture/passage";
import { estEmpreintePerimee } from "@/lib/lecture/issue";
import { raisonSelection } from "@/lib/lecture/commandes";
import type { Analyse } from "@/lib/lecture/passage";
import { actionsPossibles, toucheChoisitBloc } from "@/lib/lecture/actions-possibles";
import { suivreSondage } from "@/lib/lecture/sondage";
import { Bouton, EmpreintePerimee, ReponseEnvoyee } from "@/components/ui";
import { FenetreConfirmation } from "@/components/ui-interactif";
import { verifierEnvoi } from "@/lib/source/actions";
import type { Demande } from "@/lib/lecture/soumission";
import { lireIssue, nouvelleIntention, soumettre } from "./actions";
import { TexteLivre, type SchemaConnu } from "./texte-livre";

type Mode = "commenter" | "remplacer" | "refaire";

type Envoi =
  | { phase: "libre" }
  | { phase: "envoi" }
  | { phase: "attente"; id: string }
  | { phase: "acceptee" }
  | { phase: "refusee"; raison: string }
  | { phase: "perimee" };

const CHAMP =
  "w-full rounded-[var(--radius-carte)] border-2 border-bord-doux bg-fond-carte p-3 text-base text-encre focus-visible:outline-2";

/** Relecture douce : une lecture toutes les 30 s au plus, seulement si l'onglet est visible. */
const INTERVALLE_ISSUE_MS = 30_000;

export function Lecteur({
  livre,
  numero,
  empreinte,
  texte,
  analyse,
  blocs,
  schemas,
  depuisCache,
}: {
  livre: string;
  numero: number;
  empreinte: string;
  /** Texte SOURCE du chapitre. */
  texte: string;
  analyse: Analyse;
  blocs: Bloc[];
  schemas: SchemaConnu[];
  /** Copie ancienne : on peut lire, pas répondre. */
  depuisCache: boolean;
}): ReactNode {
  const router = useRouter();
  const article = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState("");
  const [mode, setMode] = useState<Mode | null>(null);
  const [commentaire, setCommentaire] = useState("");
  const [apres, setApres] = useState("");
  const [remarque, setRemarque] = useState("");
  const [envoi, setEnvoi] = useState<Envoi>({ phase: "libre" });
  const [confirmer, setConfirmer] = useState(false);
  const [message, setMessage] = useState("");
  const [enLigne, setEnLigne] = useState(true);
  const [sondage, setSondage] = useState<string | null>(null);
  const derniereLecture = useRef<string | null>(null);
  // Une intention = un identifiant, gardé jusqu'à la fin de l'intention (double clic, nouvel essai).
  const ids = useRef<Partial<Record<Mode, Promise<string>>>>({});
  const verrou = useRef(false);

  // Le chapitre change : on repart de zéro (le texte saisi n'appartient qu'à ce chapitre).
  useEffect(() => {
    setSelection("");
    setMode(null);
    setCommentaire("");
    setApres("");
    setRemarque("");
    setEnvoi({ phase: "libre" });
    setMessage("");
    setSondage(null);
    ids.current = {};
  }, [livre, numero]);

  useEffect(() => {
    setEnLigne(navigator.onLine);
    const hors = (): void => setEnLigne(false);
    const en = (): void => setEnLigne(true);
    window.addEventListener("offline", hors);
    window.addEventListener("online", en);
    return () => {
      window.removeEventListener("offline", hors);
      window.removeEventListener("online", en);
    };
  }, []);

  // Sélection à la souris, au toucher ou au clavier (Maj + flèches avec la navigation au curseur).
  useEffect(() => {
    const lire = (): void => {
      const s = window.getSelection();
      const zone = article.current;
      if (s === null || zone === null || s.isCollapsed || s.rangeCount === 0) return;
      const range = s.getRangeAt(0);
      if (!zone.contains(range.commonAncestorContainer)) return;
      setSelection(s.toString());
    };
    document.addEventListener("selectionchange", lire);
    return () => document.removeEventListener("selectionchange", lire);
  }, []);

  // « En attente de prise en compte » puis lecture de l'état : acceptée, ou refusée avec sa raison.
  const id = envoi.phase === "attente" ? envoi.id : null;
  useEffect(() => {
    if (id === null) return;
    let arret = false;
    const demander = async (): Promise<void> => {
      if (document.visibilityState === "hidden") return;
      const r = await lireIssue(livre, id).catch(() => null);
      if (arret) return;
      if (r === null) {
        const s = suivreSondage({ statut: "illisible", message: "" }, derniereLecture.current);
        setSondage(s.message);
        return;
      }
      const suivi = suivreSondage(r, derniereLecture.current);
      derniereLecture.current = suivi.derniere;
      setSondage(suivi.message);
      if (r.statut === "acceptee") setEnvoi({ phase: "acceptee" });
      else if (r.statut === "refusee") {
        setEnvoi(
          estEmpreintePerimee(r.raison)
            ? { phase: "perimee" }
            : { phase: "refusee", raison: r.raison },
        );
      }
    };
    const t = window.setInterval(() => void demander(), INTERVALLE_ISSUE_MS);
    void demander();
    return () => {
      arret = true;
      window.clearInterval(t);
    };
  }, [id, livre]);

  const evaluation = evaluerSelection(texte, selection, analyse);

  const choisirBloc = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    const element = e.target as HTMLElement;
    if (!toucheChoisitBloc(e.key, element.closest("a") !== null)) return;
    const cible = element.closest("[data-passage]");
    if (cible === null) return;
    e.preventDefault();
    const s = window.getSelection();
    if (s === null) return;
    const r = document.createRange();
    r.selectNodeContents(cible);
    s.removeAllRanges();
    s.addRange(r);
    setSelection(s.toString());
  }, []);

  function ouvrir(m: Mode): void {
    setMode(m);
    setEnvoi({ phase: "libre" });
    setMessage("");
    ids.current[m] ??= nouvelleIntention();
  }

  function oublierIntention(m: Mode): void {
    delete ids.current[m];
  }

  async function lancer(m: Mode): Promise<void> {
    if (verrou.current) return; // double clic : une seule commande
    const promesseId = (ids.current[m] ??= nouvelleIntention());
    verrou.current = true;
    setEnvoi({ phase: "envoi" });
    try {
      const cmdId = await promesseId;
      const entree = { id: cmdId, livre, numero, empreinte };
      const demande: Demande =
        m === "commenter"
          ? { ...entree, mode: m, selection, commentaire }
          : m === "remplacer"
            ? { ...entree, mode: m, avant: selection, apres }
            : { ...entree, mode: m, remarque };
      const s = await soumettre(demande).catch(() => null);
      if (s !== null && s.etape === "invalide") {
        if (estEmpreintePerimee(s.raison)) setEnvoi({ phase: "perimee" });
        else {
          setEnvoi({ phase: "libre" });
          setMessage(s.raison);
        }
        return;
      }
      setMessage("");
      // Réponse perdue : on demande à la source ce qu'il en est de CET identifiant, sans renvoyer.
      const r = s !== null ? s.resultat : await verifierEnvoi(cmdId).catch(() => null);
      if (r === null) {
        setEnvoi({
          phase: "refusee",
          raison: "L'envoi n'a pas pu partir. Ton texte est gardé : réessaie.",
        });
        return;
      }
      if (r.statut === "refusee") {
        oublierIntention(m);
        setEnvoi(
          estEmpreintePerimee(r.raison)
            ? { phase: "perimee" }
            : { phase: "refusee", raison: r.raison },
        );
        return;
      }
      // « envoyée », « déjà envoyée » ou « incertaine » : jamais un résultat, seulement une attente.
      setEnvoi({ phase: "attente", id: r.id });
      if (r.statut !== "incertaine") {
        // La demande est partie : on vide les champs, l'identifiant ne servira plus.
        setCommentaire("");
        setApres("");
        setRemarque("");
        oublierIntention(m);
      }
    } finally {
      verrou.current = false;
    }
  }

  const possibilite = actionsPossibles({ enLigne, depuisCache, phase: envoi.phase });
  const permis = possibilite.possible;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div
        ref={article}
        onKeyDown={choisirBloc}
        data-testid="texte-chapitre"
        className="mx-auto w-full max-w-[42rem] space-y-5 text-encre"
      >
        <TexteLivre blocs={blocs} livre={livre} schemas={schemas} />
      </div>

      <aside aria-label="Commentaires" className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        {possibilite.raison !== null && (
          <p role="status" data-testid="lecture-sans-reponse" className="font-bold">
            {possibilite.raison}
          </p>
        )}
        <p className="text-sm text-encre-douce">
          Sélectionne un passage avec la souris. Au clavier : va sur un paragraphe avec Tab, puis
          appuie sur Entrée.
        </p>

        <section aria-label="Passage choisi" data-testid="passage-choisi" className="space-y-2">
          {evaluation.statut === "vide" ? (
            <p className="text-sm text-encre-douce">Aucun passage choisi.</p>
          ) : (
            <>
              <p className="text-sm font-bold">Passage choisi</p>
              <blockquote className="max-h-40 overflow-auto border-l-4 border-or pl-3 text-sm">
                {selection.length > MAX_PASSAGE ? `${selection.slice(0, 200)}…` : selection}
              </blockquote>
              {evaluation.statut === "repete" && (
                <p
                  role="alert"
                  data-testid="passage-repete"
                  className="text-sm font-bold text-alerte"
                >
                  Ce passage apparaît {evaluation.nombre} fois dans le chapitre. Élargis ta
                  sélection pour qu&apos;il soit unique.
                </p>
              )}
              {evaluation.statut === "trop_long" && (
                <p role="alert" className="text-sm font-bold text-alerte">
                  Le passage est trop long : {evaluation.depasse} caractère
                  {evaluation.depasse > 1 ? "s" : ""} de trop.
                </p>
              )}
              {evaluation.statut === "balisage" && (
                <p
                  role="alert"
                  data-testid="passage-balisage"
                  className="text-sm font-bold text-alerte"
                >
                  {raisonSelection(evaluation, "un passage")}
                </p>
              )}
              {evaluation.statut === "absent" && (
                <p role="alert" className="text-sm font-bold text-alerte">
                  Ce passage n&apos;est pas dans le chapitre affiché. Sélectionne-le à nouveau.
                </p>
              )}
              <button type="button" onClick={() => setSelection("")} className="text-sm underline">
                Effacer la sélection
              </button>
            </>
          )}
        </section>

        <div className="flex flex-wrap gap-2">
          <Bouton
            taille="petit"
            disabled={evaluation.statut !== "ok" || !permis}
            onClick={() => ouvrir("commenter")}
            data-testid="commenter-passage"
          >
            Commenter ce passage
          </Bouton>
          <Bouton
            taille="petit"
            variante="secondaire"
            disabled={evaluation.statut !== "ok" || !permis}
            onClick={() => ouvrir("remplacer")}
            data-testid="remplacer-phrase"
          >
            Remplacer la phrase
          </Bouton>
          <Bouton
            taille="petit"
            variante="secondaire"
            disabled={!permis}
            onClick={() => ouvrir("refaire")}
            data-testid="refaire-chapitre"
          >
            Refaire ce chapitre
          </Bouton>
        </div>

        {mode === "commenter" && (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void lancer("commenter");
            }}
          >
            <label htmlFor="champ-commentaire" className="block font-bold">
              Ta remarque sur ce passage
            </label>
            <textarea
              id="champ-commentaire"
              className={CHAMP}
              rows={4}
              value={commentaire}
              onChange={(e) => setCommentaire(e.target.value)}
            />
            <Bouton type="submit" taille="petit" disabled={!permis} data-testid="envoyer">
              Envoyer la remarque
            </Bouton>
          </form>
        )}

        {mode === "remplacer" && (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void lancer("remplacer");
            }}
          >
            <p className="font-bold">Avant</p>
            <p
              data-testid="phrase-avant"
              className="rounded border border-bord-doux bg-danger-doux p-2 text-sm"
            >
              {selection}
            </p>
            <label htmlFor="champ-apres" className="block font-bold">
              Après
            </label>
            <textarea
              id="champ-apres"
              className={CHAMP}
              rows={3}
              value={apres}
              onChange={(e) => setApres(e.target.value)}
            />
            {apres.trim() !== "" && (
              <p
                data-testid="phrase-apres"
                className="rounded border border-bord-doux bg-succes-doux p-2 text-sm"
              >
                {apres}
              </p>
            )}
            <Bouton type="submit" taille="petit" disabled={!permis} data-testid="envoyer">
              Proposer ce remplacement
            </Bouton>
          </form>
        )}

        {mode === "refaire" && (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (remarque.trim() === "") setMessage("Explique ce qui ne va pas avant d'envoyer.");
              else {
                setMessage("");
                setConfirmer(true);
              }
            }}
          >
            <label htmlFor="champ-remarque" className="block font-bold">
              Ce qui ne va pas dans ce chapitre
            </label>
            <textarea
              id="champ-remarque"
              className={CHAMP}
              rows={4}
              value={remarque}
              onChange={(e) => setRemarque(e.target.value)}
            />
            <Bouton type="submit" taille="petit" disabled={!permis} data-testid="envoyer">
              Demander de refaire le chapitre
            </Bouton>
          </form>
        )}

        {message !== "" && (
          <p
            role="alert"
            data-testid="message-formulaire"
            className="text-sm font-bold text-danger"
          >
            {message}
          </p>
        )}

        {envoi.phase === "envoi" && <p role="status">Envoi en cours…</p>}
        {envoi.phase === "attente" && <ReponseEnvoyee />}
        {envoi.phase === "attente" && sondage !== null && (
          <p role="status" data-testid="sondage-message" className="text-sm font-bold">
            {sondage}
          </p>
        )}
        {envoi.phase === "acceptee" && (
          <p role="status" data-testid="demande-acceptee" className="font-bold text-succes">
            Le moteur a pris ta demande en compte.
          </p>
        )}
        {envoi.phase === "refusee" && (
          <p role="alert" data-testid="demande-refusee" className="font-bold text-danger">
            {envoi.raison}
          </p>
        )}
        {envoi.phase === "perimee" && (
          <EmpreintePerimee
            action={
              <Bouton taille="petit" onClick={() => router.refresh()}>
                Relire ce chapitre
              </Bouton>
            }
          />
        )}
      </aside>

      <FenetreConfirmation
        ouverte={confirmer}
        titre="Refaire ce chapitre ?"
        libelleConfirmer="Oui, refaire"
        onAnnuler={() => setConfirmer(false)}
        onConfirmer={() => {
          setConfirmer(false);
          void lancer("refaire");
        }}
      >
        <p>Le moteur réécrira tout le chapitre avec ta remarque. Cela consomme du quota.</p>
      </FenetreConfirmation>
    </div>
  );
}
