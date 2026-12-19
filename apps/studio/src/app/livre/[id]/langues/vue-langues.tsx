"use client";

import type { ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Languages, Lock, Plus } from "lucide-react";
import type { EtatLivre } from "@bookforge/shared";
import {
  Badge,
  Bouton,
  Carte,
  EmpreintePerimee,
  AppelAAgir,
  EtatVide,
  FenetreConfirmation,
  Progression,
  ReponseEnvoyee,
  formaterDollars,
  type TonBadge,
} from "@/components/ui";
import { CloudOff } from "lucide-react";
import { envoyerLaCommande, verifierLaCommande } from "@/lib/livres/actions";
import { estEmpreintePerimee } from "@/lib/lecture/issue";
import {
  Intentions,
  messageDonneeAncienne,
  resoudreEnvoi,
  type EnvoiLangue as Envoi,
} from "@/lib/langues-console/suivi";
import {
  PLAFOND_DEFAUT_CENTIMES,
  TITRE_MAX,
  languesProposees,
  ligneLangue,
  preparerAjout,
  preparerMiseAJour,
  totalPlafonds,
  verrou,
  type ChoixLangue,
  type ErreurChoix,
  type LigneLangue,
} from "@/lib/langues-console/langues";

const TON: Record<LigneLangue["ton"], TonBadge> = {
  neutre: "neutre",
  accent: "accent",
  or: "alerte",
  succes: "succes",
  alerte: "alerte",
};

const CHAMP =
  "min-h-11 w-full rounded-xl border-2 border-bord-doux bg-fond px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2";

export function VueLangues({
  etat,
  lueLe,
  ancienne,
  horsLigne,
}: {
  etat: EtatLivre;
  lueLe: string;
  ancienne: boolean;
  /** Le réseau de l'utilisateur est coupé (sinon, une donnée ancienne vient d'un GitHub injoignable). */
  horsLigne: boolean;
}): ReactNode {
  const router = useRouter();
  const v = verrou(etat);
  const lignes = etat.langues.map((l) => ligneLangue(etat, l));
  const [ouvert, setOuvert] = useState(false);
  const [choix, setChoix] = useState<ChoixLangue[]>([]);
  const [erreurs, setErreurs] = useState<ErreurChoix[]>([]);
  const [confirmer, setConfirmer] = useState(false);
  const [envoi, setEnvoi] = useState<Envoi>({ etat: "repos" });
  const [maj, setMaj] = useState<string | null>(null);
  const [envoiMaj, setEnvoiMaj] = useState<Envoi>({ etat: "repos" });
  // Un identifiant par intention (ensemble de langues, ou mise à jour d'une langue), oublié
  // dès que l'issue est connue : une nouvelle demande identique reçoit un nouvel identifiant.
  const [intentions] = useState(() => new Intentions());
  const cleAjout = useRef<string | null>(null);
  const cleMaj = useRef<string | null>(null);
  const occupe = useRef(false);
  const idErreurs = useId();

  const actionsPossibles = v.ouvert && !ancienne;
  const proposees = languesProposees(etat);
  const vieux = messageDonneeAncienne(lueLe, { depuisCache: ancienne, horsLigne });
  const total = totalPlafonds(choix);

  // Règle 7 : l'issue vient de `commandesTraitees` (état relu après « Vérifier et actualiser »).
  useEffect(() => {
    const a = resoudreEnvoi(envoi, etat);
    if (a.definitive) {
      setEnvoi(a.envoi);
      if (cleAjout.current !== null) intentions.oublier(cleAjout.current);
      cleAjout.current = null;
    }
    const m = resoudreEnvoi(envoiMaj, etat);
    if (m.definitive) {
      setEnvoiMaj(m.envoi);
      if (cleMaj.current !== null) intentions.oublier(cleMaj.current);
      cleMaj.current = null;
    }
  }, [etat, envoi, envoiMaj, intentions]);

  function idPour(cle: string): string {
    return intentions.idPour(cle);
  }

  function basculer(code: string, coche: boolean): void {
    setErreurs([]);
    setEnvoi({ etat: "repos" });
    setChoix((anciens) =>
      coche
        ? [
            ...anciens,
            {
              code,
              mode: "saisi",
              titre: "",
              titreValide: false,
              plafondTexte: String(PLAFOND_DEFAUT_CENTIMES / 100),
            },
          ]
        : anciens.filter((c) => c.code !== code),
    );
  }

  function modifier(code: string, partie: Partial<ChoixLangue>): void {
    setErreurs([]);
    setEnvoi({ etat: "repos" });
    setChoix((anciens) => anciens.map((c) => (c.code === code ? { ...c, ...partie } : c)));
  }

  function verifier(): void {
    const r = preparerAjout(etat, choix, "cmd-verification");
    if (!r.ok) {
      setErreurs(r.erreurs);
      return;
    }
    setErreurs([]);
    setConfirmer(true);
  }

  async function lancer(): Promise<void> {
    setConfirmer(false);
    if (occupe.current) return; // double clic : une seule commande
    const brouillon = preparerAjout(etat, choix, "cmd-verification");
    if (!brouillon.ok) {
      setErreurs(brouillon.erreurs);
      return;
    }
    const cle = `ajout:${JSON.stringify(brouillon.commande.langues)}`;
    cleAjout.current = cle;
    const id = idPour(cle);
    const r = preparerAjout(etat, choix, id);
    if (!r.ok) return;
    occupe.current = true;
    setEnvoi({ etat: "envoi" });
    try {
      const res = await envoyerLaCommande(r.commande);
      if (res.statut === "refusee") {
        setEnvoi({ etat: "refuse", raison: res.raison });
        intentions.oublier(cle);
      } else {
        setEnvoi({ etat: "attente", id: res.id, incertaine: res.statut === "incertaine" });
        setChoix([]);
        setOuvert(false);
      }
    } catch {
      setEnvoi({
        etat: "refuse",
        raison: "Envoi impossible pour le moment. Rien n'est parti : réessaie.",
      });
    } finally {
      occupe.current = false;
    }
  }

  async function lancerMiseAJour(code: string): Promise<void> {
    setMaj(null);
    if (occupe.current) return;
    const brouillon = preparerMiseAJour(etat, code, "cmd-verification");
    if (!brouillon.ok) {
      setEnvoiMaj({ etat: "refuse", raison: brouillon.message });
      return;
    }
    const cle = `maj:${code}:${brouillon.commande.empreinte}`;
    cleMaj.current = cle;
    const id = idPour(cle);
    const r = preparerMiseAJour(etat, code, id);
    if (!r.ok) return;
    occupe.current = true;
    setEnvoiMaj({ etat: "envoi" });
    try {
      const res = await envoyerLaCommande(r.commande);
      if (res.statut === "refusee") intentions.oublier(cle);
      setEnvoiMaj(
        res.statut === "refusee"
          ? { etat: "refuse", raison: res.raison }
          : { etat: "attente", id: res.id, incertaine: res.statut === "incertaine" },
      );
    } catch {
      setEnvoiMaj({
        etat: "refuse",
        raison: "Envoi impossible pour le moment. Rien n'est parti : réessaie.",
      });
    } finally {
      occupe.current = false;
    }
  }

  async function revérifier(id: string, pour: "ajout" | "maj"): Promise<void> {
    const res = await verifierLaCommande(id).catch(() => null);
    const suite: Envoi =
      res === null || res.statut === "refusee"
        ? { etat: "attente", id, incertaine: true }
        : { etat: "attente", id, incertaine: res.statut === "incertaine" };
    if (pour === "ajout") setEnvoi(suite);
    else setEnvoiMaj(suite);
    router.refresh();
  }

  const cibleMaj = lignes.find((l) => l.code === maj);

  return (
    <div className="space-y-6" data-testid="langues">
      <div className="space-y-1">
        <h2 className="text-2xl font-bold">Langues</h2>
        <p className="text-base text-encre-douce">
          Le livre français d'abord, puis les langues que tu choisis, quand tu veux. Aucune langue
          ne part seule.
        </p>
      </div>

      {ancienne && (
        <AppelAAgir
          titre={vieux.titre}
          ton="calme"
          icone={CloudOff}
          role="status"
          testid="etat-hors-ligne"
        >
          <p>Dernière mise à jour {vieux.derniere}. Tu peux lire, pas répondre.</p>
        </AppelAAgir>
      )}

      {!v.ouvert && (
        <Carte data-testid="langues-verrou" className="flex items-start gap-3">
          <Lock aria-hidden className="mt-1 size-5 shrink-0 text-encre-douce" />
          <div className="space-y-1">
            <p className="text-lg font-bold">{v.message}</p>
            <p className="text-base text-encre-douce">
              Les langues se demandent une fois le livre français fini. Rien n'est à faire ici pour
              l'instant.
            </p>
          </div>
        </Carte>
      )}

      {lignes.length === 0 && v.ouvert && (
        <EtatVide
          titre="Aucune autre langue pour l'instant"
          explication="Ton livre français est terminé. Ajoute une langue quand tu veux, aujourd'hui ou dans des mois."
          icone={Languages}
        />
      )}

      {lignes.length > 0 && (
        <ul className="space-y-3" aria-label="Langues du livre">
          {lignes.map((l) => (
            <li key={l.code}>
              <Carte data-testid={`langue-${l.code}`} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="min-w-0 break-words text-lg font-bold">{l.nom}</h3>
                  <Badge ton={TON[l.ton]} data-testid={`langue-${l.code}-etat`}>
                    {l.etiquette}
                  </Badge>
                </div>
                {l.titre !== null && (
                  <p className="break-words text-base">
                    <span className="text-encre-douce">Titre : </span>
                    {l.titre}
                  </p>
                )}
                {l.etat === "en_cours" && (
                  <Progression valeur={l.avancement / 100} libelle="Avancement de la traduction" />
                )}
                <p className="text-base text-encre-douce">
                  Dépensé : {l.depense} sur un plafond de {l.plafond}
                </p>
                {l.miseAJour !== undefined && (
                  <div
                    className="space-y-2 rounded-xl bg-alerte-doux p-4"
                    data-testid={`maj-${l.code}`}
                  >
                    <p className="text-base">
                      Le français a changé depuis cette traduction (empreinte traduite{" "}
                      <code>{l.miseAJour.empreinteTraduite}</code>, actuelle{" "}
                      <code>{l.miseAJour.empreinteActuelle}</code>).
                    </p>
                    <p className="text-base font-bold">
                      Prix de la mise à jour : {l.miseAJour.prix}
                    </p>
                    {l.miseAJour.possible && !ancienne ? (
                      <Bouton
                        variante="secondaire"
                        disabled={envoiMaj.etat === "envoi"}
                        onClick={() => setMaj(l.code)}
                        data-testid={`maj-${l.code}-bouton`}
                      >
                        Mettre à jour
                      </Bouton>
                    ) : (
                      <p className="text-base text-encre-douce">
                        La mise à jour sera possible quand le livre sera de nouveau à l'état «
                        Terminé ».
                      </p>
                    )}
                  </div>
                )}
              </Carte>
            </li>
          ))}
        </ul>
      )}

      {envoiMaj.etat === "attente" && (
        <Attente envoi={envoiMaj} onVerifier={() => void revérifier(envoiMaj.id, "maj")} />
      )}
      {envoiMaj.etat === "refuse" && (
        <Refus raison={envoiMaj.raison} onRecharger={() => router.refresh()} />
      )}
      {envoiMaj.etat === "acceptee" && <Acceptee />}

      {envoi.etat === "attente" && (
        <Attente envoi={envoi} onVerifier={() => void revérifier(envoi.id, "ajout")} />
      )}
      {envoi.etat === "acceptee" && <Acceptee />}
      {envoi.etat === "refuse" && !ouvert && (
        <Refus raison={envoi.raison} onRecharger={() => router.refresh()} />
      )}

      {actionsPossibles && !ouvert && (
        <Bouton icone={Plus} onClick={() => setOuvert(true)} data-testid="ajouter-langue">
          Ajouter une langue
        </Bouton>
      )}

      {actionsPossibles && ouvert && (
        <Carte className="space-y-5" data-testid="ajout-langues">
          <fieldset className="space-y-3">
            <legend className="text-lg font-bold">Quelles langues veux-tu ajouter ?</legend>
            <p className="text-base text-encre-douce">
              Tu peux en choisir plusieurs. Le prix exact n'est pas encore mesuré : seul le plafond
              de chaque langue est sûr.
            </p>
            <ul className="space-y-2">
              {proposees.map((p) => {
                const dispo = p.statut === "disponible";
                const id = `langue-choix-${p.code}`;
                return (
                  <li key={p.code} className="flex items-start gap-3">
                    <input
                      id={id}
                      type="checkbox"
                      className="mt-1 size-6 shrink-0"
                      disabled={!dispo}
                      checked={choix.some((c) => c.code === p.code)}
                      onChange={(e) => basculer(p.code, e.target.checked)}
                      aria-describedby={`${id}-aide`}
                    />
                    <label htmlFor={id} className="min-w-0 text-base">
                      <span className="font-bold">{p.nom}</span> ({p.nomDansLaLangue})
                      <span id={`${id}-aide`} className="block text-sm text-encre-douce">
                        {p.raison ?? p.supports}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>

          {choix.map((c) => {
            const p = proposees.find((x) => x.code === c.code);
            const nom = p?.nom ?? c.code;
            const mien = erreurs.filter((e) => e.code === c.code);
            return (
              <fieldset
                key={c.code}
                className="space-y-3 rounded-xl border-2 border-bord-doux p-4"
                data-testid={`choix-${c.code}`}
              >
                <legend className="px-1 text-base font-bold">{nom}</legend>
                <div className="space-y-1">
                  <label htmlFor={`titre-${c.code}`} className="block text-base font-bold">
                    Titre traduit
                  </label>
                  <input
                    id={`titre-${c.code}`}
                    className={CHAMP}
                    value={c.titre}
                    disabled={c.mode === "outil"}
                    onChange={(e) =>
                      modifier(c.code, { titre: e.target.value, titreValide: false })
                    }
                    aria-describedby={`${idErreurs}-${c.code}`}
                    aria-invalid={mien.some((e) => e.champ === "titre")}
                  />
                  <p className="text-sm text-encre-douce">
                    {c.titre.length} / {TITRE_MAX} caractères
                  </p>
                </div>
                <label className="flex items-start gap-3 text-base">
                  <input
                    type="checkbox"
                    className="mt-1 size-6 shrink-0"
                    checked={c.mode === "outil"}
                    onChange={(e) =>
                      modifier(c.code, {
                        mode: e.target.checked ? "outil" : "saisi",
                        titreValide: false,
                      })
                    }
                  />
                  <span>
                    Laisser l'outil proposer le titre : tu le valideras avant la publication.
                  </span>
                </label>
                {c.mode === "saisi" && (
                  <label className="flex items-start gap-3 text-base">
                    <input
                      type="checkbox"
                      className="mt-1 size-6 shrink-0"
                      checked={c.titreValide}
                      onChange={(e) => modifier(c.code, { titreValide: e.target.checked })}
                    />
                    <span>Je valide ce titre.</span>
                  </label>
                )}
                <div className="space-y-1">
                  <label htmlFor={`plafond-${c.code}`} className="block text-base font-bold">
                    Plafond pour cette langue, en dollars
                  </label>
                  <input
                    id={`plafond-${c.code}`}
                    className={CHAMP}
                    inputMode="decimal"
                    value={c.plafondTexte}
                    onChange={(e) => modifier(c.code, { plafondTexte: e.target.value })}
                    aria-invalid={mien.some((e) => e.champ === "plafond")}
                  />
                </div>
                <ul
                  id={`${idErreurs}-${c.code}`}
                  className="space-y-1 text-base text-danger"
                  role="alert"
                >
                  {mien.map((e, i) => (
                    <li key={i}>{e.message}</li>
                  ))}
                </ul>
              </fieldset>
            );
          })}

          {erreurs.filter((e) => e.code === "" || !choix.some((c) => c.code === e.code)).length >
            0 && (
            <ul
              role="alert"
              className="space-y-1 text-base text-danger"
              data-testid="erreurs-ensemble"
            >
              {erreurs
                .filter((e) => e.code === "" || !choix.some((c) => c.code === e.code))
                .map((e, i) => (
                  <li key={i}>{e.message}</li>
                ))}
            </ul>
          )}

          <div className="space-y-1" data-testid="total-langues">
            <p className="text-lg font-bold">
              Plafond total : {total.ok ? formaterDollars(total.centimes) : "à corriger"}
            </p>
            <p className="text-base text-encre-douce">Prix estimé : non mesuré.</p>
          </div>

          {envoi.etat === "refuse" &&
            (estEmpreintePerimee(envoi.raison) ? (
              <EmpreintePerimee
                action={
                  <Bouton onClick={() => router.refresh()}>Relire la dernière version</Bouton>
                }
              />
            ) : (
              <p role="alert" className="text-base text-danger" data-testid="refus-ajout">
                {envoi.raison}
              </p>
            ))}

          <div className="flex flex-wrap gap-3">
            <Bouton
              onClick={verifier}
              disabled={envoi.etat === "envoi"}
              data-testid="lancer-langues"
            >
              Lancer
            </Bouton>
            <Bouton
              variante="secondaire"
              onClick={() => {
                setOuvert(false);
                setChoix([]);
                setErreurs([]);
              }}
            >
              Annuler
            </Bouton>
          </div>
        </Carte>
      )}

      <FenetreConfirmation
        ouverte={confirmer}
        titre={`Lancer ${choix.length} langue${choix.length > 1 ? "s" : ""} ?`}
        libelleConfirmer="Oui, lancer"
        onConfirmer={() => void lancer()}
        onAnnuler={() => setConfirmer(false)}
      >
        <p className="text-base">
          Plafond total : {total.ok ? formaterDollars(total.centimes) : "à corriger"}. Prix estimé :
          non mesuré. La demande est envoyée, puis prise en compte : rien n'est fait tant qu'elle
          n'est pas acceptée.
        </p>
      </FenetreConfirmation>

      <FenetreConfirmation
        ouverte={maj !== null}
        titre={`Mettre à jour ${cibleMaj?.nom ?? "la langue"} ?`}
        libelleConfirmer="Oui, mettre à jour"
        onConfirmer={() => maj !== null && void lancerMiseAJour(maj)}
        onAnnuler={() => setMaj(null)}
      >
        <p className="text-base">Prix : {cibleMaj?.miseAJour?.prix ?? "non mesuré"}.</p>
      </FenetreConfirmation>
    </div>
  );
}

function Attente({
  envoi,
  onVerifier,
}: {
  envoi: Extract<Envoi, { etat: "attente" }>;
  onVerifier: () => void;
}): ReactNode {
  return (
    <div className="space-y-3">
      <ReponseEnvoyee />
      {envoi.incertaine && (
        <p className="text-base" role="status">
          On ne sait pas encore si la demande est arrivée. Elle ne sera pas renvoyée en double.
        </p>
      )}
      <Bouton variante="secondaire" onClick={onVerifier} data-testid="verifier-envoi">
        Vérifier et actualiser
      </Bouton>
    </div>
  );
}

function Acceptee(): ReactNode {
  return (
    <p role="status" className="text-base font-bold" data-testid="demande-acceptee">
      Acceptée : le moteur a pris ta demande en compte. La langue apparaît ici dès qu'elle démarre.
    </p>
  );
}

function Refus({ raison, onRecharger }: { raison: string; onRecharger: () => void }): ReactNode {
  return estEmpreintePerimee(raison) ? (
    <EmpreintePerimee action={<Bouton onClick={onRecharger}>Relire la dernière version</Bouton>} />
  ) : (
    <p role="alert" className="text-base text-danger" data-testid="refus-maj">
      {raison}
    </p>
  );
}
