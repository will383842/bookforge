"use client";

import type { ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "./cn";

/**
 * Les composants communs qui réagissent (clic, clavier, réseau). Ils sont ré-exportés par
 * `ui.tsx`, qui reste importable des composants serveur.
 */

/* ---------------------------------------------------------- erreur + Réessayer */

/**
 * Erreur : la cause en français d'abord, UN bouton « Réessayer », le détail technique replié.
 * `onReessayer` est obligatoire : une erreur sans geste de réparation est une impasse.
 */
export function ErreurReessayer({
  cause,
  detail,
  onReessayer,
}: {
  cause: string;
  detail?: string;
  onReessayer: () => void;
}): ReactNode {
  return (
    <section
      role="alert"
      data-testid="erreur-reessayer"
      className="space-y-3 rounded-[var(--radius-carte)] border-2 border-danger bg-danger-doux p-5"
    >
      <h2 className="text-xl font-bold text-danger">{cause}</h2>
      <p>Rien n&apos;est perdu.</p>
      {detail !== undefined && detail !== "" && (
        <details className="text-sm">
          <summary className="cursor-pointer font-bold">Détail</summary>
          <p className="mt-1 text-encre-douce">{detail}</p>
        </details>
      )}
      <button
        type="button"
        onClick={onReessayer}
        data-testid="reessayer"
        className="inline-flex min-h-12 items-center justify-center rounded-full bg-accent px-5 font-bold text-white hover:bg-accent-fort"
      >
        Réessayer
      </button>
    </section>
  );
}

/* ------------------------------------------------------ fenêtre de confirmation */

/**
 * Fenêtre de confirmation : l'élément natif `<dialog>` ouvert par `showModal()`, qui piège
 * le focus, se ferme à Échap et rend le focus au bouton d'origine. Le focus initial est sur
 * « Annuler » : une action irréversible ne doit pas partir sur un simple Entrée.
 */
export function FenetreConfirmation({
  ouverte,
  titre,
  children,
  libelleConfirmer,
  libelleAnnuler = "Annuler",
  onConfirmer,
  onAnnuler,
}: {
  ouverte: boolean;
  titre: string;
  children?: ReactNode;
  libelleConfirmer: string;
  libelleAnnuler?: string;
  onConfirmer: () => void;
  onAnnuler: () => void;
}): ReactNode {
  const dialogue = useRef<HTMLDialogElement>(null);
  const idTitre = useId();

  useEffect(() => {
    const element = dialogue.current;
    if (element === null) return;
    if (ouverte && !element.open) element.showModal();
    if (!ouverte && element.open) element.close();
  }, [ouverte]);

  return (
    <dialog
      ref={dialogue}
      aria-labelledby={idTitre}
      data-testid="fenetre-confirmation"
      // Échap ferme la fenêtre native : on prévient l'écran pour que l'état reste juste.
      onCancel={(evenement) => {
        evenement.preventDefault();
        onAnnuler();
      }}
      className="m-auto w-[min(32rem,calc(100vw-1.5rem))] rounded-3xl border-0 bg-fond p-7 text-encre backdrop:bg-black/60"
    >
      <h2 id={idTitre} className="text-xl font-bold">
        {titre}
      </h2>
      {children !== undefined && <div className="mt-3">{children}</div>}
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <button
          type="button"
          autoFocus
          onClick={onAnnuler}
          className="inline-flex min-h-12 items-center rounded-full border-2 border-encre px-5 font-bold hover:bg-encre hover:text-fond-carte"
        >
          {libelleAnnuler}
        </button>
        <button
          type="button"
          onClick={onConfirmer}
          className="inline-flex min-h-12 items-center rounded-full bg-accent px-5 font-bold text-white hover:bg-accent-fort"
        >
          {libelleConfirmer}
        </button>
      </div>
    </dialog>
  );
}

/* -------------------------------------------------------------- message bref */

/**
 * Message bref : annoncé poliment aux lecteurs d'écran, disparaît seul. `role="status"` est
 * toujours dans la page (vide quand rien n'est dit) pour que l'annonce soit fiable.
 */
export function MessageBref({
  message,
  onFermer,
  dureeMs = 5000,
}: {
  message: string | null;
  onFermer: () => void;
  dureeMs?: number;
}): ReactNode {
  useEffect(() => {
    if (message === null) return;
    const minuteur = setTimeout(onFermer, dureeMs);
    return () => clearTimeout(minuteur);
  }, [message, onFermer, dureeMs]);

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="message-bref"
      className={cn(
        "fixed bottom-7 left-1/2 z-50 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-2xl bg-encre px-6 py-3 font-bold text-fond-carte",
        message === null && "invisible",
      )}
    >
      {message}
    </div>
  );
}

/* ---------------------------------------------------------------- hors ligne */

/**
 * Témoin de connexion du navigateur. Invisible tant que l'on est en ligne ; sinon un
 * bandeau simple. L'heure de la dernière mise à jour n'est affichée que si l'écran la
 * connaît : jamais une heure inventée.
 */
export function TemoinHorsLigne(): ReactNode {
  const [enLigne, setEnLigne] = useState(true);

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

  if (enLigne) return null;
  return (
    <p
      role="status"
      data-testid="hors-ligne"
      className="mb-6 rounded-[var(--radius-carte)] border-2 border-succes bg-succes-doux px-5 py-3 font-bold"
    >
      Pas d&apos;internet. Tu peux lire, pas répondre.
    </p>
  );
}
