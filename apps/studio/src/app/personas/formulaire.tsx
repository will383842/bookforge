"use client";

import type { ReactNode } from "react";
import { useActionState, useState } from "react";
import { Bouton, Carte } from "@/components/ui";
import { creerNarration, creerPersona, type ResultatPersona } from "./actions";

/**
 * Les champs sont CONTRÔLÉS, et ce n'est pas un choix de style.
 *
 * React remet un formulaire non contrôlé à zéro dès qu'une action serveur se termine — y
 * compris quand elle REFUSE. Un utilisateur qui a rempli douze champs de guide de style et
 * oublié le ton perdait tout, et le message d'erreur lui demandait poliment de recommencer.
 * Un refus doit coûter une correction, jamais une ressaisie.
 */
function useChamps(): {
  valeurs: Record<string, string>;
  poser: (nom: string, valeur: string) => void;
} {
  const [valeurs, setValeurs] = useState<Record<string, string>>({});
  return {
    valeurs,
    poser: (nom, valeur) => setValeurs((precedent) => ({ ...precedent, [nom]: valeur })),
  };
}

/**
 * LA CRÉATION GUIDÉE (docs/14 §2 « Personas & Narrateurs — cartes, création guidée » ;
 * docs/10 §2 et §3 : « création en 2 minutes »).
 *
 * Deux formulaires, tous deux repliés : on consulte ses personas bien plus souvent qu'on
 * n'en crée. Le guidage tient dans les libellés et les exemples — chaque champ dit à quoi il
 * sert dans le livre, parce qu'un formulaire de style rempli au hasard produit une voix au
 * hasard, et personne ne fera le lien trois heures plus tard.
 *
 * Ce que ces formulaires REFUSENT de faire :
 *
 * - **L'interview éclair en 5 questions** (docs/10 §2, seconde branche) : elle demande le
 *   modèle, et le Studio n'appelle jamais le modèle (docs/02 §2). Elle appartient au worker.
 * - **Le bouton « Analyser un narrateur »** (docs/10 §3) : il demande une recherche web.
 *   Même raison.
 * - **Le contrôle anti-homonymie** (docs/10 §2) : même raison encore.
 *
 * L'écran le DIT plutôt que de le taire : un formulaire qui laisse croire qu'un contrôle a
 * eu lieu est pire qu'un formulaire qui l'annonce absent (« un contrôle absent n'est pas un
 * contrôle vert », doctrine du projet).
 */
export function CreationPersona({ personnes }: { personnes: readonly string[] }): ReactNode {
  const [etat, action, enCours] = useActionState<ResultatPersona | undefined, FormData>(
    creerPersona,
    undefined,
  );
  const champs = useChamps();
  const [personne, setPersonne] = useState("vous");
  const [extraitOriginal, setExtraitOriginal] = useState(false);

  return (
    <Carte className="p-0">
      <details data-testid="creation-persona">
        <summary className="cursor-pointer p-5 font-medium text-accent">
          Créer un persona — nom de plume, bio, guide de style
        </summary>
        <form action={action} className="space-y-4 border-t border-bord p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Champ
              nom="penName"
              libelle="Nom de plume"
              requis
              testid="champ-pen-name"
              champs={champs}
            />
            <Champ
              nom="tone"
              libelle="Ton général, en une phrase"
              requis
              testid="champ-ton"
              aide="Ex. : chaleureux et direct, jamais professoral."
              champs={champs}
            />
          </div>

          <Zone
            nom="bio"
            libelle="Bio d'auteur"
            requis
            lignes={3}
            testid="champ-bio"
            aide="Elle paraît en 4e de couverture et dans le kit KDP. N.14 : aucun diplôme, titre, école ou prix inventé — décrivez une PRATIQUE, elle est invérifiable donc non usurpable."
            champs={champs}
          />

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block space-y-1">
              <span className="text-sm font-medium">Personne grammaticale</span>
              <select
                name="person"
                value={personne}
                onChange={(evenement) => setPersonne(evenement.target.value)}
                data-testid="champ-personne"
                className="w-full rounded-lg border border-bord bg-fond px-3 py-2 text-sm"
              >
                {personnes.map((personne) => (
                  <option key={personne} value={personne}>
                    {personne}
                  </option>
                ))}
              </select>
            </label>
            <Champ
              nom="averageWords"
              libelle="Mots par phrase (moyenne)"
              type="number"
              testid="champ-mots-moyens"
              aide="Vide = le défaut du référentiel."
              champs={champs}
            />
            <Champ
              nom="maxWords"
              libelle="Mots par phrase (maximum)"
              type="number"
              testid="champ-mots-max"
              champs={champs}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Zone
              nom="signatures"
              libelle="Tournures caractéristiques"
              testid="champ-signatures"
              aide="Une par ligne."
              champs={champs}
            />
            <Zone
              nom="forbidden"
              libelle="Interdits absolus"
              testid="champ-interdits"
              aide="Une par ligne : tics d'IA, formules bannies."
              champs={champs}
            />
            <Zone
              nom="examples"
              libelle="Exemples « c'est exactement ça »"
              testid="champ-exemples"
              aide="Une phrase par ligne."
              champs={champs}
            />
            <Zone
              nom="analogyDomains"
              libelle="Domaines d'analogies"
              testid="champ-analogies"
              aide="Une par ligne : cuisine, sport, bricolage…"
              champs={champs}
            />
          </div>

          <fieldset className="space-y-3 rounded-lg border border-bord p-4">
            <legend className="px-1 text-sm font-medium">Extrait d'étalonnage (facultatif)</legend>
            <p className="text-xs text-encre-douce">
              Un texte écrit POUR ce persona, jamais l'extrait d'un auteur réel : N.7 l'interdit, et
              le schéma partagé exige la confirmation ci-dessous.
            </p>
            <Champ
              nom="extraitLabel"
              libelle="Intitulé"
              testid="champ-extrait-label"
              champs={champs}
            />
            <Zone
              nom="extraitTexte"
              libelle="Texte"
              lignes={3}
              testid="champ-extrait-texte"
              champs={champs}
            />
            <label className="flex items-start gap-2 text-sm">
              {/* `defaultChecked` et non `checked` : React remet le formulaire à zéro après
                  chaque action, et une case contrôlée en ressort décochée dans le DOM pendant
                  que l'état la croit cochée. Voir le commentaire détaillé dans le menu des
                  mises à jour. */}
              <input
                type="checkbox"
                name="extraitOriginal"
                value="oui"
                defaultChecked={extraitOriginal}
                onChange={(evenement) => setExtraitOriginal(evenement.target.checked)}
                data-testid="champ-extrait-original"
                className="mt-1"
              />
              <span>
                Je confirme avoir écrit ce texte pour ce persona : ce n'est la citation d'aucun
                auteur (N.7).
              </span>
            </label>
          </fieldset>

          <Envoi
            etat={etat}
            enCours={enCours}
            testid="creer-persona"
            libelle="Créer le persona"
            enCoursLibelle="Création en cours…"
          />

          <p className="text-xs text-encre-douce">
            Le contrôle anti-homonymie (recherche web du nom de plume, docs/10 §2) et l'interview
            éclair de génération du style demandent le réseau et le modèle : le Studio n'en fait
            aucun. Ils appartiennent au pipeline — cet écran ne prétend pas les avoir passés.
          </p>
        </form>
      </details>
    </Carte>
  );
}

export function CreationNarration(): ReactNode {
  const [etat, action, enCours] = useActionState<ResultatPersona | undefined, FormData>(
    creerNarration,
    undefined,
  );
  const champs = useChamps();

  return (
    <Carte className="p-0">
      <details data-testid="creation-narration">
        <summary className="cursor-pointer p-5 font-medium text-accent">
          Créer un profil de narration — mécaniques d'écriture
        </summary>
        <form action={action} className="space-y-4 border-t border-bord p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Champ
              nom="name"
              libelle="Nom du profil"
              requis
              testid="champ-nom-narration"
              champs={champs}
            />
            <Champ
              nom="inspiredBy"
              libelle="Référence indicative (facultatif)"
              testid="champ-inspire"
              aide="« à la manière de… » — non contractuel (docs/10 §3)."
              champs={champs}
            />
          </div>

          <Zone
            nom="structure"
            libelle="Structure"
            requis
            lignes={2}
            testid="champ-structure"
            aide="Comment le propos est mis en scène. Décrivez la MÉCANIQUE, ne citez aucun texte (N.7)."
            champs={champs}
          />
          <Zone
            nom="rhythm"
            libelle="Rythme"
            requis
            lignes={2}
            testid="champ-rythme"
            champs={champs}
          />
          <Zone
            nom="readerRelation"
            libelle="Rapport au lecteur"
            requis
            lignes={2}
            testid="champ-rapport-lecteur"
            champs={champs}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <Zone
              nom="devices"
              libelle="Procédés récurrents"
              testid="champ-procedes"
              aide="Un par ligne — décrits, jamais cités."
              champs={champs}
            />
            <Zone
              nom="avoids"
              libelle="Ce que ce profil ne fait jamais"
              testid="champ-evite"
              aide="Un par ligne."
              champs={champs}
            />
          </div>
          <Zone
            nom="analysisSources"
            libelle="Sources d'analyse consultées"
            testid="champ-sources"
            aide="Une par ligne. Analyses publiques uniquement — aucune reproduction de texte source (docs/10 §3)."
            champs={champs}
          />

          <Envoi
            etat={etat}
            enCours={enCours}
            testid="creer-narration"
            libelle="Créer le profil"
            enCoursLibelle="Création en cours…"
          />
        </form>
      </details>
    </Carte>
  );
}

function Envoi({
  etat,
  enCours,
  testid,
  libelle,
  enCoursLibelle,
}: {
  etat: ResultatPersona | undefined;
  enCours: boolean;
  testid: string;
  libelle: string;
  enCoursLibelle: string;
}): ReactNode {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <Bouton type="submit" disabled={enCours} data-testid={testid}>
          {enCours ? enCoursLibelle : libelle}
        </Bouton>
        {etat?.message !== undefined && (
          <span className="text-sm text-succes" role="status" data-testid={`message-${testid}`}>
            {etat.message}
          </span>
        )}
        {etat?.erreur !== undefined && (
          <span className="text-sm text-danger" role="alert" data-testid={`erreur-${testid}`}>
            {etat.erreur}
          </span>
        )}
      </div>
      {/* Les signalements N.14 arrivent AVEC le succès : la fiche est enregistrée, et
          l'utilisateur sait ce que le juge lui reprochera avant d'avoir payé un run. */}
      {etat?.alertes !== undefined && etat.alertes.length > 0 && (
        <ul
          className="space-y-1 rounded-lg border border-alerte/40 bg-alerte-doux p-3 text-sm text-alerte"
          data-testid={`alertes-${testid}`}
        >
          {etat.alertes.map((alerte) => (
            <li key={alerte}>{alerte}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface ProprietesChamp {
  nom: string;
  libelle: string;
  requis?: boolean;
  type?: string;
  lignes?: number;
  testid: string;
  aide?: string;
  champs: { valeurs: Record<string, string>; poser: (nom: string, valeur: string) => void };
}

function Champ({ nom, libelle, requis, type, testid, aide, champs }: ProprietesChamp): ReactNode {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium">
        {libelle}
        {requis === true && <span aria-hidden> *</span>}
      </span>
      <input
        name={nom}
        type={type ?? "text"}
        required={requis === true}
        value={champs.valeurs[nom] ?? ""}
        onChange={(evenement) => champs.poser(nom, evenement.target.value)}
        data-testid={testid}
        className="w-full rounded-lg border border-bord bg-fond px-3 py-2 text-sm"
      />
      {aide !== undefined && <span className="block text-xs text-encre-douce">{aide}</span>}
    </label>
  );
}

function Zone({ nom, libelle, requis, lignes, testid, aide, champs }: ProprietesChamp): ReactNode {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium">
        {libelle}
        {requis === true && <span aria-hidden> *</span>}
      </span>
      <textarea
        name={nom}
        rows={lignes ?? 3}
        required={requis === true}
        value={champs.valeurs[nom] ?? ""}
        onChange={(evenement) => champs.poser(nom, evenement.target.value)}
        data-testid={testid}
        className="w-full rounded-lg border border-bord bg-fond px-3 py-2 text-sm"
      />
      {aide !== undefined && <span className="block text-xs text-encre-douce">{aide}</span>}
    </label>
  );
}
