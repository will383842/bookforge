"use client";

import type { ReactNode } from "react";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import { Bouton, Carte } from "@/components/ui";
import { FenetreConfirmation } from "@/components/ui-interactif";
import { ECRANS } from "@/lib/nouveau/brouillon";
import { commencerBrouillon, supprimerUnBrouillon } from "./brouillons";

export interface ResumeBrouillon {
  id: string;
  titre: string;
  etape: number;
  modifieLe: string;
}

/** Le bouton se désactive dès le premier clic : un double clic ne crée pas deux brouillons. */
function Envoyer(): ReactNode {
  const { pending } = useFormStatus();
  return (
    <Bouton type="submit" disabled={pending} taille="grand">
      {pending ? "Ouverture…" : "Commencer un nouveau livre"}
    </Bouton>
  );
}

export function BoutonCommencer(): ReactNode {
  return (
    <form action={commencerBrouillon}>
      <Envoyer />
    </form>
  );
}

const DATE = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short" });

export function ListeBrouillons({ brouillons }: { brouillons: ResumeBrouillon[] }): ReactNode {
  const routeur = useRouter();
  const [aSupprimer, setASupprimer] = useState<ResumeBrouillon | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [, demarrer] = useTransition();

  function confirmer(): void {
    const cible = aSupprimer;
    if (cible === null) return;
    setASupprimer(null);
    demarrer(async () => {
      const r = await supprimerUnBrouillon(cible.id);
      setMessage(r.ok ? null : "Le brouillon n'a pas pu être supprimé. Réessaie.");
      routeur.refresh();
    });
  }

  return (
    <>
      <ul className="space-y-3">
        {brouillons.map((b) => {
          const titre = b.titre.trim() === "" ? "Sans titre" : b.titre;
          return (
            <li key={b.id} data-testid="brouillon">
              <Carte className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <p className="break-words text-lg font-bold">{titre}</p>
                  <p className="text-sm text-encre-douce">
                    Question {b.etape + 1} sur {ECRANS.length} · modifié le{" "}
                    {/* Le fuseau du serveur et celui du navigateur peuvent différer : le texte du
                        serveur est gardé tel quel plutôt que d'échouer à l'hydratation. */}
                    <time dateTime={b.modifieLe} suppressHydrationWarning>
                      {DATE.format(new Date(b.modifieLe))}
                    </time>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    href={`/nouveau/${b.id}`}
                    aria-label={`Reprendre : ${titre}`}
                    className="inline-flex min-h-11 items-center rounded-full bg-accent px-4 text-sm font-bold text-accent-encre hover:bg-accent-fort"
                  >
                    Reprendre
                  </Link>
                  <Bouton
                    variante="secondaire"
                    taille="petit"
                    aria-label={`Supprimer : ${titre}`}
                    onClick={() => setASupprimer(b)}
                  >
                    Supprimer
                  </Bouton>
                </div>
              </Carte>
            </li>
          );
        })}
      </ul>
      {message !== null && (
        <p role="status" className="mt-3 text-danger">
          {message}
        </p>
      )}
      <FenetreConfirmation
        ouverte={aSupprimer !== null}
        titre="Supprimer ce brouillon ?"
        libelleConfirmer="Oui, supprimer"
        onConfirmer={confirmer}
        onAnnuler={() => setASupprimer(null)}
      >
        <p>
          Les réponses de « {aSupprimer?.titre.trim() === "" ? "Sans titre" : aSupprimer?.titre} »
          seront effacées de ce PC. Ça ne peut pas se défaire.
        </p>
      </FenetreConfirmation>
    </>
  );
}
