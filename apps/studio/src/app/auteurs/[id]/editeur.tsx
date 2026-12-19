"use client";

import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Bouton, Carte } from "@/components/ui";
import { apercu, RIEN_A_AFFICHER } from "@/lib/auteurs/apercu";
import {
  creerEnregistreur,
  type Enregistreur,
  type ResultatEnvoi,
} from "@/lib/auteurs/autosauvegarde";
import {
  LIMITES,
  profilsDepuisTexte,
  saisieDepuisFiche,
  type FicheAuteur,
  type SaisieAuteur,
} from "@/lib/auteurs/fiche";
import {
  ajouterPhoto,
  archiverFiche,
  enleverPhoto,
  enregistrerFiche,
  validerBiographie,
} from "../actions";

const DELAI_AUTO_MS = 800;

type Statut = "propre" | "attente" | "enregistrement" | "enregistre" | "erreur" | "conflit" | "nom";

const TEXTES_STATUT: Record<Statut, string> = {
  propre: "Enregistré",
  attente: "Modifications en attente…",
  enregistrement: "Enregistrement…",
  enregistre: "Enregistré tout seul",
  erreur: "Pas enregistré",
  conflit: "Pas enregistré : fiche modifiée ailleurs",
  nom: "Pas enregistré : le nom est obligatoire",
};

interface Champs {
  nom: string;
  phrase: string;
  parcours: string;
  creations: string;
  moments: string;
  pourquoi: string;
  site: string;
  profils: string; // une ligne par profil
  vrac: string;
}

const depuisSaisie = (s: SaisieAuteur): Champs => ({ ...s, profils: s.profils.join("\n") });
const versSaisie = (c: Champs): SaisieAuteur => ({ ...c, profils: profilsDepuisTexte(c.profils) });

const classeChamp = "mt-1 w-full rounded-lg border border-bord bg-fond-carte px-3 py-2 text-base";

type VueApercu = "dos" | "fin" | "amazon";
const VUES: { cle: VueApercu; libelle: string }[] = [
  { cle: "dos", libelle: "Au dos" },
  { cle: "fin", libelle: "À la fin" },
  { cle: "amazon", libelle: "Amazon" },
];

export function Editeur({ initiale }: { initiale: FicheAuteur }): ReactNode {
  const [champs, setChamps] = useState<Champs>(() => depuisSaisie(saisieDepuisFiche(initiale)));
  const [statut, setStatut] = useState<Statut>("propre");
  const [message, setMessage] = useState<string | null>(null);
  const [version, setVersion] = useState(initiale.version);
  const [photo, setPhoto] = useState(initiale.photo !== null && initiale.photo.confirmee);
  const [archive, setArchive] = useState(initiale.archive);
  const [vue, setVue] = useState<VueApercu>("dos");
  const [confirmeArchive, setConfirmeArchive] = useState(false);

  const [aRelire, setARelire] = useState(initiale.aRelire);
  const versionRef = useRef(initiale.version);
  const champsRef = useRef(champs);
  champsRef.current = champs;
  const cleActuelle = (): string => JSON.stringify(versSaisie(champsRef.current));

  /** Un envoi : la frappe faite pendant qu'il court est reprise ensuite par l'enregistreur. */
  async function envoyerFiche(forcer: boolean): Promise<ResultatEnvoi> {
    const saisie = versSaisie(champsRef.current);
    const cle = JSON.stringify(saisie);
    if (saisie.nom.trim() === "") {
      setStatut("nom");
      return { etat: "erreur" };
    }
    setStatut("enregistrement");
    try {
      const r = await enregistrerFiche(initiale.id, versionRef.current, saisie, forcer);
      if (r.ok) {
        versionRef.current = r.fiche.version;
        setVersion(r.fiche.version);
        setMessage(null);
        setStatut(cleActuelle() === cle ? "enregistre" : "attente");
        return { etat: "ok", cle };
      }
      if (r.conflit) {
        setStatut("conflit");
        setMessage(
          `Cette fiche a été modifiée dans un autre onglet (version ${r.versionActuelle}, la tienne était la ${versionRef.current}). Ton texte est gardé ici, rien n'est perdu.`,
        );
        return { etat: "bloque" };
      }
      setStatut("erreur");
      setMessage(r.erreur);
      return { etat: "erreur" };
    } catch {
      setStatut("erreur");
      setMessage(
        "Le serveur ne répond pas. Ton texte est toujours là : il sera réenvoyé dès que tu modifies un champ.",
      );
      return { etat: "erreur" };
    }
  }

  const enrRef = useRef<Enregistreur | null>(null);
  if (enrRef.current === null) {
    enrRef.current = creerEnregistreur({
      cleInitiale: JSON.stringify(versSaisie(champs)),
      delaiMs: DELAI_AUTO_MS,
      lireCle: cleActuelle,
      envoyer: envoyerFiche,
    });
  }
  const enr = enrRef.current;
  const sauver = (forcer: boolean): Promise<void> => enr.envoyerMaintenant(forcer);

  // Enregistrement automatique : 800 ms après la dernière frappe.
  useEffect(() => {
    if (enr.nonEnregistre()) setStatut((s) => (s === "enregistrement" ? s : "attente"));
    enr.notifier();
  }, [champs, enr]);
  useEffect(() => () => enr.arreter(), [enr]);

  // Prévenir avant de quitter la page s'il reste de la saisie non enregistrée.
  useEffect(() => {
    const avertir = (e: BeforeUnloadEvent): void => {
      if (!enr.nonEnregistre()) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", avertir);
    return () => window.removeEventListener("beforeunload", avertir);
  }, [enr]);

  const poser = (nom: keyof Champs) => (e: { target: { value: string } }) =>
    setChamps((c) => ({ ...c, [nom]: e.target.value }));

  const saisie = useMemo(() => versSaisie(champs), [champs]);
  const textes = useMemo(() => apercu(saisie, aRelire), [saisie, aRelire]);
  const texteApercu = textes[vue];

  const champ = (
    nom: Exclude<keyof Champs, "profils">,
    titre: string,
    aide: string,
    options: { ligne?: boolean; max: number; obligatoire?: boolean },
  ): ReactNode => (
    <label className="block">
      <span className="font-medium">{titre}</span>
      {aide !== "" && <span className="block text-sm text-encre-douce">{aide}</span>}
      {options.ligne === true ? (
        <input
          type="text"
          name={nom}
          value={champs[nom]}
          onChange={poser(nom)}
          maxLength={options.max}
          required={options.obligatoire}
          autoComplete="off"
          className={classeChamp}
        />
      ) : (
        <textarea
          name={nom}
          value={champs[nom]}
          onChange={poser(nom)}
          maxLength={options.max}
          rows={5}
          className={classeChamp}
        />
      )}
    </label>
  );

  return (
    <div className="space-y-6">
      <Link href="/auteurs" className="text-sm underline">
        ← Auteurs
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="font-edition text-3xl font-semibold tracking-tight">
            {initiale.nom === "" ? "Auteur" : initiale.nom}
          </h1>
          <p className="text-encre-douce">
            Seul le nom est obligatoire. Tu peux compléter quand tu veux.
            {archive && " Cette fiche est archivée."}
          </p>
        </div>
        <p
          role="status"
          aria-live="polite"
          data-testid="statut-sauvegarde"
          data-statut={statut}
          className={`text-sm font-medium ${statut === "erreur" || statut === "conflit" || statut === "nom" ? "text-danger" : "text-encre-douce"}`}
        >
          {TEXTES_STATUT[statut]}
          <span className="sr-only"> (version {version})</span>
        </p>
      </div>

      {aRelire && (
        <div
          role="status"
          data-testid="a-relire"
          className="space-y-3 rounded-[var(--radius-carte)] border border-bord bg-fond-doux px-5 py-4"
        >
          <p className="font-medium">Biographie reprise d'un ancien livre : à relire.</p>
          <p className="text-sm text-encre-douce">
            Elle est dans « Texte en vrac ». Tant que tu ne l'as pas relue et validée, elle n'est
            utilisée dans aucun texte imprimé, et l'aperçu reste vide.
          </p>
          <Bouton
            variante="secondaire"
            onClick={async () => {
              const r = await validerBiographie(initiale.id);
              if (r.ok) {
                versionRef.current = r.version;
                setVersion(r.version);
                setARelire(false);
              } else {
                setMessage(r.erreur);
                setStatut("erreur");
              }
            }}
          >
            J'ai relu, c'est bon
          </Bouton>
        </div>
      )}

      {message !== null && (
        <div
          role="alert"
          data-testid="message-fiche"
          className="space-y-3 rounded-[var(--radius-carte)] border border-danger/40 bg-danger-doux px-5 py-4"
        >
          <p className="font-medium text-danger">{message}</p>
          {statut === "conflit" && (
            <div className="flex flex-wrap gap-3">
              <Bouton variante="secondaire" onClick={() => window.location.reload()}>
                Recharger la version enregistrée
              </Bouton>
              <Bouton onClick={() => void sauver(true)}>Enregistrer quand même mon texte</Bouton>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(280px,400px)]">
        <Carte className="space-y-6">
          {champ("nom", "Nom sur les livres", "Identique partout : couverture, livre, Amazon.", {
            ligne: true,
            max: LIMITES.nom,
            obligatoire: true,
          })}
          <PhotoAuteur
            id={initiale.id}
            nom={champs.nom}
            photo={photo}
            version={version}
            onChange={(v) => {
              versionRef.current = v.version;
              setVersion(v.version);
              setPhoto(v.photo);
            }}
          />
          {champ("phrase", "En une phrase", "Qui es-tu ?", { ligne: true, max: LIMITES.phrase })}
          {champ(
            "parcours",
            "Mon parcours",
            "Écris en vrac, l'équipe met en forme. D'où tu viens, ce que tu as fait.",
            { max: LIMITES.texte },
          )}
          {champ("creations", "Ce que j'ai créé", "Entreprises, projets, livres.", {
            max: LIMITES.texte,
          })}
          {champ(
            "moments",
            "Moments marquants et échecs",
            "C'est ce qui rend un auteur attachant.",
            { max: LIMITES.texte },
          )}
          {champ("pourquoi", "Pourquoi j'écris", "Sert pour la page d'ouverture du livre.", {
            max: LIMITES.texte,
          })}
          <div className="grid gap-6 md:grid-cols-2">
            {champ("site", "Site", "Adresse complète, avec https://.", {
              ligne: true,
              max: LIMITES.site,
            })}
            <label className="block">
              <span className="font-medium">Profils</span>
              <span className="block text-sm text-encre-douce">
                LinkedIn, Instagram… un par ligne.
              </span>
              <textarea
                name="profils"
                value={champs.profils}
                onChange={poser("profils")}
                rows={3}
                className={classeChamp}
              />
            </label>
          </div>
          {champ(
            "vrac",
            "Texte en vrac",
            "Colle ici tout ce que tu as. Rien n'est ajouté ni inventé.",
            { max: LIMITES.vrac },
          )}
        </Carte>

        <div className="space-y-6 lg:sticky lg:top-6 lg:self-start">
          <Carte className="space-y-4">
            <h2 className="font-edition text-xl font-semibold">Ce que le lecteur verra</h2>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Choisir le texte à voir">
              {VUES.map((v) => (
                <button
                  key={v.cle}
                  type="button"
                  aria-pressed={vue === v.cle}
                  onClick={() => setVue(v.cle)}
                  className={`rounded-full border border-bord px-4 py-2 text-sm font-medium ${vue === v.cle ? "bg-encre text-fond-carte" : "bg-fond-carte"}`}
                >
                  {v.libelle}
                </button>
              ))}
            </div>
            <div data-testid="apercu" className="whitespace-pre-line rounded-lg bg-fond-doux p-4">
              {texteApercu ?? <span className="text-encre-douce">{RIEN_A_AFFICHER}</span>}
            </div>
            <p className="text-sm text-encre-douce">
              Seulement des phrases écrites par toi. Rien n'est inventé.
            </p>
          </Carte>

          <Carte className="space-y-3">
            <h2 className="font-edition text-xl font-semibold">Archiver</h2>
            <p className="text-sm text-encre-douce">
              Une fiche n'est jamais supprimée : archivée, elle quitte la liste mais reste sur ton
              disque.
            </p>
            {archive ? (
              <Bouton variante="secondaire" onClick={() => void changerArchive(false)}>
                Sortir de l'archive
              </Bouton>
            ) : confirmeArchive ? (
              <div className="flex flex-wrap gap-3">
                <Bouton variante="danger" onClick={() => void changerArchive(true)}>
                  Oui, archiver
                </Bouton>
                <Bouton variante="secondaire" onClick={() => setConfirmeArchive(false)}>
                  Annuler
                </Bouton>
              </div>
            ) : (
              <Bouton variante="secondaire" onClick={() => setConfirmeArchive(true)}>
                Archiver cet auteur
              </Bouton>
            )}
          </Carte>
        </div>
      </div>
    </div>
  );

  async function changerArchive(valeur: boolean): Promise<void> {
    const r = await archiverFiche(initiale.id, valeur);
    setConfirmeArchive(false);
    if (r.ok) {
      versionRef.current = r.version;
      setVersion(r.version);
      setArchive(r.archive);
      setMessage(null);
    } else {
      setStatut("erreur");
      setMessage(r.erreur);
    }
  }
}

function PhotoAuteur({
  id,
  nom,
  photo,
  version,
  onChange,
}: {
  id: string;
  nom: string;
  photo: boolean;
  version: number;
  onChange: (v: { version: number; photo: boolean }) => void;
}): ReactNode {
  const [confirmee, setConfirmee] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const [fichier, setFichier] = useState<File | null>(null);
  const initiales = (nom.trim()[0] ?? "?").toLocaleUpperCase("fr");

  function envoyer(): void {
    if (fichier === null) return setErreur("Choisis d'abord une photo (JPEG ou PNG).");
    const donnees = new FormData();
    donnees.set("fichier", fichier);
    donnees.set("confirmee", confirmee ? "oui" : "non");
    demarrer(async () => {
      const r = await ajouterPhoto(id, donnees);
      if (r.ok) {
        setErreur(null);
        setFichier(null);
        setConfirmee(false);
        onChange({ version: r.version, photo: true });
      } else setErreur(r.erreur);
    });
  }

  return (
    <fieldset className="space-y-3">
      <legend className="font-medium">Photo</legend>
      <p className="text-sm text-encre-douce">
        Facultative. Jamais la photo d'une autre personne, jamais un visage fabriqué.
      </p>
      <div className="flex flex-wrap items-center gap-4">
        {photo ? (
          <img
            src={`/auteurs/${id}/photo?v=${version}`}
            alt={`Photo de ${nom}`}
            className="size-20 rounded-full object-cover"
          />
        ) : (
          <span
            aria-hidden
            className="flex size-20 items-center justify-center rounded-full bg-fond-doux text-2xl font-semibold"
          >
            {initiales}
          </span>
        )}
        <div className="min-w-0 space-y-3">
          <label className="block text-sm">
            <span className="font-medium">{photo ? "Changer la photo" : "Ajouter une photo"}</span>{" "}
            <span className="text-encre-douce">(JPEG ou PNG, 10 Mo au plus)</span>
            <input
              type="file"
              name="photo"
              accept="image/jpeg,image/png"
              onChange={(e) => {
                setFichier(e.target.files?.[0] ?? null);
                setErreur(null);
              }}
              className="mt-1 block w-full max-w-full text-base"
            />
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmee}
              onChange={(e) => setConfirmee(e.target.checked)}
              className="mt-1 size-4"
            />
            <span>C'est bien ma photo</span>
          </label>
          <div className="flex flex-wrap gap-3">
            <Bouton variante="secondaire" disabled={enCours || fichier === null} onClick={envoyer}>
              {enCours ? "Envoi…" : "Enregistrer la photo"}
            </Bouton>
            {photo && (
              <Bouton
                variante="discret"
                disabled={enCours}
                onClick={() =>
                  demarrer(async () => {
                    const r = await enleverPhoto(id);
                    if (r.ok) onChange({ version: r.version, photo: false });
                    else setErreur(r.erreur);
                  })
                }
              >
                Retirer la photo
              </Bouton>
            )}
          </div>
        </div>
      </div>
      {erreur !== null && (
        <p role="alert" className="text-sm font-medium text-danger">
          {erreur}
        </p>
      )}
    </fieldset>
  );
}
