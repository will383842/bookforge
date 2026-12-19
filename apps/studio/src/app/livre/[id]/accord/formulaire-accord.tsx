"use client";
import type { ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { EtatLivre, NomAccord } from "@bookforge/shared";
import { EmpreintePerimee, ReponseEnvoyee } from "@/components/ui";
import { Bouton } from "@/components/ui";
import {
  construireAccord,
  defautsAEtudier,
  peutContinuer,
  type DecisionDefaut,
} from "@/lib/livres/accords";
import { libelleEnvoi, peutAgir, peutRecommencer, type EtatEnvoi } from "@/lib/livres/envoi";
import { cleRemarque, effacerRemarque, garderRemarque, lireRemarque } from "@/lib/livres/remarque";
import { useEnvoi } from "@/lib/livres/utiliser-envoi";

/**
 * Le formulaire d'un accord (cadre 3.8e, points 4 à 9). L'EMPREINTE de chaque réponse est
 * celle de l'écran (passée par la page), jamais relue ailleurs. Les identifiants de commande
 * viennent du serveur, un par intention, et ne changent pas à un double clic.
 */

const RAISON_CACHE =
  "Ce texte vient de la dernière lecture gardée : tu ne peux pas répondre dessus. Reviens en ligne puis actualise.";

export interface PartieAffichee {
  cle: string;
  titre: string;
  empreinte: string;
}

function stockage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function Retour({ e, onRelire }: { e: EtatEnvoi; onRelire: () => void }): ReactNode {
  if (e.phase === "repos") return null;
  if (e.phase === "en_attente") return <ReponseEnvoyee />;
  if (e.phase === "refusee" && e.perimee === true) {
    return (
      <EmpreintePerimee
        action={
          <Bouton onClick={onRelire} data-testid="relire">
            Relire la dernière version
          </Bouton>
        }
      />
    );
  }
  return (
    <p
      role={e.phase === "refusee" ? "alert" : "status"}
      data-testid={`retour-${e.phase}`}
      className="rounded-xl border-2 border-bord bg-fond-carte p-3 text-base"
    >
      {libelleEnvoi(e)}
    </p>
  );
}

function ChampRemarque({
  id,
  libelle,
  valeur,
  onChange,
  erreur,
}: {
  id: string;
  libelle: string;
  valeur: string;
  onChange: (v: string) => void;
  erreur: string | null;
}): ReactNode {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-base font-bold">
        {libelle}
      </label>
      <textarea
        id={id}
        data-testid={id}
        value={valeur}
        onChange={(ev) => onChange(ev.target.value)}
        rows={3}
        maxLength={5000}
        aria-invalid={erreur !== null}
        aria-describedby={`${id}-erreur`}
        className="w-full rounded-xl border-2 border-bord bg-fond-carte p-3 text-base"
      />
      <p id={`${id}-erreur`} aria-live="polite" className="text-base text-danger">
        {erreur ?? ""}
      </p>
    </div>
  );
}

/** « À revoir » pour UNE partie (promesse ou sommaire), avec sa propre remarque et son identifiant. */
function RevoirPartie({
  etat,
  partie,
  identifiant,
  onRelire,
  gele,
}: {
  etat: EtatLivre;
  partie: PartieAffichee;
  identifiant: string;
  onRelire: () => void;
  /** Donnée venue du cache : on n'envoie rien. */
  gele: boolean;
}): ReactNode {
  const envoi = useEnvoi(identifiant);
  const cle = cleRemarque(etat.id, partie.cle, partie.empreinte);
  const [remarque, setRemarque] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  useEffect(() => {
    const gardee = lireRemarque(stockage(), cle);
    if (gardee !== null) setRemarque(gardee);
  }, [cle]);
  const occupe = !peutAgir(envoi.etat, gele);

  // La copie locale ne part qu'avec l'issue « acceptée » : un refus du moteur la garde.
  useEffect(() => {
    if (envoi.etat.phase === "acceptee") {
      effacerRemarque(stockage(), cle);
      setRemarque("");
    }
  }, [envoi.etat.phase, cle]);

  return (
    <div className="space-y-2 rounded-xl border border-bord-doux bg-fond-carte p-4">
      <ChampRemarque
        id={`remarque-${partie.cle}`}
        libelle={`Ce qu'il faut revoir dans « ${partie.titre} »`}
        valeur={remarque}
        erreur={erreur}
        onChange={(v) => {
          setRemarque(v);
          garderRemarque(stockage(), cle, v);
          setErreur(null);
        }}
      />
      <Bouton
        variante="secondaire"
        data-testid={`a-revoir-${partie.cle}`}
        disabled={occupe}
        onClick={() => {
          const r = construireAccord({
            etat,
            id: envoi.identifiant,
            decision: "a_revoir",
            partie: partie.cle,
            remarque,
          });
          if (!r.ok) return setErreur(r.raison);
          void envoi.envoyer(() => r.commande).then(() => undefined);
        }}
      >
        À revoir : {partie.titre}
      </Bouton>
      <Retour e={envoi.etat} onRelire={onRelire} />
    </div>
  );
}

export function FormulaireAccord({
  etat,
  accord,
  parties,
  lisible,
  depuisCache = false,
  ids,
}: {
  etat: EtatLivre;
  accord: NomAccord;
  parties: PartieAffichee[];
  /** Faux si un texte à lire n'a pas pu être lu : on ne répond pas sans avoir lu. */
  lisible: boolean;
  /** Texte venu du cache : réponses désactivées, avec la raison écrite. */
  depuisCache?: boolean;
  ids: { continuer: string; revoir: string; parties: Record<string, string> };
}): ReactNode {
  const routeur = useRouter();
  const continuer = useEnvoi(ids.continuer);
  const revoir = useEnvoi(ids.revoir);
  const empreinte = etat.accordAttendu?.empreinte ?? "";
  const cleGlobale = cleRemarque(etat.id, accord, empreinte);
  const [remarque, setRemarque] = useState("");
  const [erreurRemarque, setErreurRemarque] = useState<string | null>(null);
  const [decisions, setDecisions] = useState<Record<string, DecisionDefaut>>({});
  const aEtudier = useMemo(() => defautsAEtudier(etat), [etat]);

  useEffect(() => {
    const gardee = lireRemarque(stockage(), cleGlobale);
    if (gardee !== null) setRemarque(gardee);
  }, [cleGlobale]);

  // Une réponse PRISE EN COMPTE (acceptée par le moteur) n'a plus besoin de la copie locale.
  // Envoyée ou refusée : la remarque reste.
  useEffect(() => {
    if (revoir.etat.phase === "acceptee") {
      effacerRemarque(stockage(), cleGlobale);
      setRemarque("");
    }
  }, [revoir.etat.phase, cleGlobale]);

  const ok = peutContinuer(etat, decisions);
  const manquants = aEtudier.filter(
    (d) =>
      decisions[d.id] === undefined ||
      (decisions[d.id]!.action === "accepter" && (decisions[d.id]!.raison ?? "").trim() === ""),
  ).length;
  const occupeC = !peutRecommencer(continuer.etat);
  const occupeR = !peutAgir(revoir.etat, depuisCache);
  const relire = (): void => routeur.refresh();

  return (
    <div className="space-y-6" data-testid="formulaire-accord">
      {accord === "livre_fini" && (
        <section aria-labelledby="t-defauts" className="space-y-4">
          <h3 id="t-defauts" className="font-edition text-2xl font-semibold">
            Les défauts relevés
          </h3>
          {etat.defauts.length === 0 && (
            <p className="text-base">Aucun défaut relevé : rien à décider ici.</p>
          )}
          {etat.defauts.map((d) => {
            const decision = decisions[d.id];
            const attente = d.decision === "en_attente";
            return (
              <fieldset
                key={d.id}
                data-testid={`defaut-${d.id}`}
                className="space-y-3 rounded-xl border-2 border-bord-doux bg-fond-carte p-4"
              >
                <legend className="px-1 text-base font-bold">
                  {d.phrase}
                  {d.chapitre !== null ? ` (chapitre ${d.chapitre})` : ""}
                </legend>
                {d.extrait !== undefined && (
                  <blockquote className="border-l-4 border-bord pl-3 text-base text-encre-douce">
                    {d.extrait}
                  </blockquote>
                )}
                {!attente ? (
                  <p className="text-base">
                    Déjà décidé : {d.decision === "accepte" ? "accepté" : "corrigé"}
                    {d.raison !== undefined ? ` — ${d.raison}` : ""}
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-4">
                      {(
                        [
                          ["corriger", "Corriger"],
                          ["retirer", "Retirer"],
                          ["accepter", "Accepter"],
                        ] as const
                      ).map(([action, libelle]) => (
                        <label
                          key={action}
                          className="inline-flex min-h-11 items-center gap-2 text-base"
                        >
                          <input
                            type="radio"
                            name={`decision-${d.id}`}
                            value={action}
                            data-testid={`${action}-${d.id}`}
                            checked={decision?.action === action}
                            onChange={() =>
                              setDecisions((x) => ({
                                ...x,
                                [d.id]: {
                                  action,
                                  ...(x[d.id]?.raison ? { raison: x[d.id]!.raison! } : {}),
                                },
                              }))
                            }
                            className="size-5"
                          />
                          {libelle}
                        </label>
                      ))}
                    </div>
                    {decision?.action === "accepter" && (
                      <ChampRemarque
                        id={`raison-${d.id}`}
                        libelle="Pourquoi l'accepter ? (obligatoire)"
                        valeur={decision.raison ?? ""}
                        erreur={(decision.raison ?? "").trim() === "" ? "Écris une raison." : null}
                        onChange={(v) =>
                          setDecisions((x) => ({ ...x, [d.id]: { action: "accepter", raison: v } }))
                        }
                      />
                    )}
                  </>
                )}
              </fieldset>
            );
          })}
        </section>
      )}

      {accord === "sommaire" && parties.length > 0 && (
        <section aria-labelledby="t-revoir-parties" className="space-y-3">
          <h3 id="t-revoir-parties" className="font-edition text-2xl font-semibold">
            Refuser une partie seulement
          </h3>
          <p className="text-base text-encre-douce">
            Tu peux refuser la promesse sans refuser le sommaire, et l'inverse.
          </p>
          {parties.map((p) => {
            const identifiantPartie = ids.parties[p.cle];
            // Jamais un identifiant partagé entre deux commandes : sans le sien, pas de bouton.
            if (identifiantPartie === undefined) return null;
            return (
              <RevoirPartie
                key={p.cle}
                etat={etat}
                partie={p}
                identifiant={identifiantPartie}
                onRelire={relire}
                gele={depuisCache}
              />
            );
          })}
        </section>
      )}

      <section
        aria-label="Ta réponse"
        className="space-y-3 rounded-[var(--radius-carte)] border-2 border-bord bg-fond-doux p-4 lg:sticky lg:top-4"
        data-testid="reponse"
      >
        <p className="text-base">
          Version lue : <code data-testid="empreinte">{empreinte.slice(0, 8)}</code>
        </p>
        <Bouton
          data-testid="oui-continue"
          disabled={occupeC || !ok || !lisible || depuisCache}
          aria-describedby="aide-continuer"
          onClick={() => {
            const r = construireAccord({
              etat,
              id: continuer.identifiant,
              decision: "continuer",
              decisions,
            });
            if (!r.ok) return;
            void continuer.envoyer(() => r.commande);
          }}
        >
          Oui, continue
        </Bouton>
        <p id="aide-continuer" className="text-base text-encre-douce" data-testid="aide-continuer">
          {depuisCache
            ? RAISON_CACHE
            : !lisible
              ? "Un texte n'a pas pu être lu : tu ne peux pas répondre sans l'avoir lu."
              : ok
                ? ""
                : `Il reste ${manquants} défaut${manquants > 1 ? "s" : ""} sans décision complète.`}
        </p>
        <Retour e={continuer.etat} onRelire={relire} />

        <ChampRemarque
          id="remarque-globale"
          libelle="À revoir : dis ce qu'il faut changer"
          valeur={remarque}
          erreur={erreurRemarque}
          onChange={(v) => {
            setRemarque(v);
            garderRemarque(stockage(), cleGlobale, v);
            setErreurRemarque(null);
          }}
        />
        <Bouton
          variante="secondaire"
          data-testid="a-revoir"
          disabled={occupeR}
          onClick={() => {
            const r = construireAccord({
              etat,
              id: revoir.identifiant,
              decision: "a_revoir",
              remarque,
            });
            if (!r.ok) return setErreurRemarque(r.raison);
            void revoir.envoyer(() => r.commande);
          }}
        >
          À revoir
        </Bouton>
        <Retour e={revoir.etat} onRelire={relire} />
      </section>
    </div>
  );
}
