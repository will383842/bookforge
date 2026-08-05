"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Badge, BandeauErreur, Bouton, Carte, joindre } from "@/components/ui";
import { creerLivre } from "./actions";

/**
 * Le wizard en trois étapes (docs/14 §2). UN SEUL formulaire traverse les trois écrans :
 * revenir en arrière ne perd donc rien, et l'envoi final porte tous les champs — y
 * compris ceux que l'utilisateur n'a jamais touchés, parce qu'ils ont un défaut.
 *
 * Les défauts sont PRÉ-SÉLECTIONNÉS et suffisent : c'est ce qui permet de tenir
 * l'exigence UX 1 (≤ 4 clics), et c'est la promesse du dossier — « je colle un titre,
 * je clique ».
 */

interface Moule {
  key: string;
  name: string;
  description: string | null;
}

const AUDIENCES = [
  { valeur: "grand-public", libelle: "Grand public", aide: "Aucun prérequis supposé." },
  { valeur: "initie", libelle: "Initié", aide: "Le lecteur connaît déjà le sujet de loin." },
  { valeur: "professionnel", libelle: "Professionnel", aide: "Le lecteur en vit." },
];

const MARQUES = [
  {
    valeur: "aucune",
    libelle: "Aucune",
    aide: "Zéro référence à la marque — vérifié mécaniquement.",
  },
  {
    valeur: "mention-discrete",
    libelle: "Mention discrète",
    aide: "Bio, page dédiée, 2 références au plus.",
  },
  {
    valeur: "livre-de-marque",
    libelle: "Livre de marque",
    aide: "La méthode maison en fil rouge.",
  },
];

export function FormulaireNouveauLivre({
  moules,
  personas,
}: {
  moules: Moule[];
  personas: { id: string; penName: string }[];
}): ReactNode {
  const [etape, setEtape] = useState(1);
  const [titre, setTitre] = useState("");
  const [moule, setMoule] = useState(moules.find((m) => m.key === "guide")?.key ?? moules[0]!.key);
  const [audience, setAudience] = useState(AUDIENCES[0]!.valeur);
  const [marque, setMarque] = useState(MARQUES[0]!.valeur);
  const [mots, setMots] = useState(25_000);
  const [anglais, setAnglais] = useState(false);
  const [print, setPrint] = useState(true);
  const [etat, action, enCours] = useActionState(creerLivre, {});

  const moulechoisi = moules.find((m) => m.key === moule);

  return (
    <form action={action} className="space-y-8" data-testid="wizard">
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-edition text-3xl font-semibold tracking-tight">Nouveau livre</h1>
        <ol className="flex items-center gap-2 text-sm" aria-label="Progression du wizard">
          {["Titre", "Choix", "Récapitulatif"].map((nom, index) => (
            <li key={nom}>
              <Badge ton={etape === index + 1 ? "accent" : "neutre"}>
                {index + 1}. {nom}
              </Badge>
            </li>
          ))}
        </ol>
      </div>

      {etat.erreur !== undefined && (
        <BandeauErreur
          cause={etat.erreur}
          reparation="Corrigez le champ signalé, puis relancez la génération."
          action={
            <Bouton variante="secondaire" onClick={() => setEtape(1)}>
              Revenir au titre
            </Bouton>
          }
        />
      )}

      {/* Les champs restent MONTÉS d'une étape à l'autre : un champ démonté perd sa
          valeur, et l'envoi final ne porterait que la dernière étape. */}
      <div className={etape === 1 ? "space-y-6" : "hidden"} data-testid="etape-1">
        <Carte className="space-y-4">
          <label className="block space-y-2">
            <span className="font-medium">Titre du livre</span>
            <input
              name="title"
              value={titre}
              onChange={(evenement) => setTitre(evenement.target.value)}
              required
              autoFocus
              data-testid="champ-titre"
              placeholder="Sauvegarder ses fichiers, et le prouver"
              className="w-full rounded-lg border border-bord bg-fond px-4 py-3 text-lg"
            />
            <span className="block text-sm text-encre-douce">
              C'est la seule chose obligatoire. Tout le reste a un défaut raisonnable.
            </span>
          </label>
          <label className="block space-y-2">
            <span className="font-medium">Sous-titre (facultatif)</span>
            <input
              name="subtitle"
              data-testid="champ-sous-titre"
              className="w-full rounded-lg border border-bord bg-fond px-4 py-2"
            />
          </label>
        </Carte>
      </div>

      <div className={etape === 2 ? "space-y-6" : "hidden"} data-testid="etape-2">
        <ChoixCartes
          titre="Moule éditorial"
          nom="moldKey"
          valeur={moule}
          surChangement={setMoule}
          options={moules.map((m) => ({
            valeur: m.key,
            libelle: m.name,
            aide: m.description ?? "",
          }))}
        />
        <ChoixCartes
          titre="Public visé"
          nom="audience"
          valeur={audience}
          surChangement={setAudience}
          options={AUDIENCES}
        />
        <ChoixCartes
          titre="Marque Axion-IA"
          nom="brand"
          valeur={marque}
          surChangement={setMarque}
          options={MARQUES}
        />
        <Carte className="space-y-4">
          <label className="block space-y-2">
            <span className="font-medium">
              Longueur visée : {mots.toLocaleString("fr-FR")} mots
            </span>
            <input
              type="range"
              name="targetWords"
              min={5_000}
              max={50_000}
              step={1_000}
              value={mots}
              onChange={(evenement) => setMots(Number(evenement.target.value))}
              data-testid="champ-mots"
              className="w-full accent-accent"
            />
            {mots < 8_000 && (
              <span className="block text-sm text-alerte">
                Format court : le livre sera présenté comme un guide compact.
              </span>
            )}
            {mots > 40_000 && (
              <span className="block text-sm text-alerte">
                Format long : plusieurs fenêtres de quota seront nécessaires.
              </span>
            )}
          </label>

          <fieldset className="space-y-2">
            <legend className="font-medium">Langues et formats</legend>
            <input type="hidden" name="locales" value="fr" />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="locales"
                value="en"
                checked={anglais}
                onChange={(evenement) => setAnglais(evenement.target.checked)}
                data-testid="champ-anglais"
              />
              Édition anglaise (traduction native + Tribunal EN)
            </label>
            <input type="hidden" name="formats" value="ebook" />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="formats"
                value="print"
                checked={print}
                onChange={(evenement) => setPrint(evenement.target.checked)}
                data-testid="champ-print"
              />
              Broché 6×9 (PDF intérieur + couverture full-wrap)
            </label>
          </fieldset>
        </Carte>
      </div>

      <div className={etape === 3 ? "space-y-6" : "hidden"} data-testid="etape-3">
        <Carte className="space-y-4">
          <h2 className="font-edition text-xl">Ce qui va se passer</h2>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <Ligne terme="Titre" valeur={titre || "— (obligatoire)"} />
            <Ligne terme="Moule" valeur={moulechoisi?.name ?? moule} />
            <Ligne terme="Longueur visée" valeur={`${mots.toLocaleString("fr-FR")} mots`} />
            <Ligne
              terme="Public"
              valeur={AUDIENCES.find((a) => a.valeur === audience)?.libelle ?? ""}
            />
            <Ligne
              terme="Marque"
              valeur={MARQUES.find((m) => m.valeur === marque)?.libelle ?? ""}
            />
            <Ligne terme="Langues" valeur={anglais ? "français, anglais" : "français"} />
            <Ligne terme="Formats" valeur={print ? "ebook, broché" : "ebook"} />
          </dl>
          <div className="space-y-2 rounded-lg bg-fond-doux p-4 text-sm">
            <p className="font-medium">Ce qui vous sera demandé</p>
            <p className="text-encre-douce">
              Une validation finale : lecture guidée de trente à quarante-cinq minutes, avec les
              faits critiques à confirmer et la couverture à regarder. Rien d'autre — la génération
              n'attend pas après vous.
            </p>
            <p className="text-encre-douce">
              La durée dépend du quota Claude Max. Une pause quota est normale : la génération
              reprend seule, et fermer l'application n'a aucune conséquence.
            </p>
          </div>
          <input type="hidden" name="personaId" value={personas[0]!.id} />
        </Carte>
      </div>

      <div className="flex items-center justify-between gap-4">
        <Bouton
          variante="secondaire"
          onClick={() => setEtape((precedent) => Math.max(1, precedent - 1))}
          disabled={etape === 1}
        >
          Retour
        </Bouton>
        {/* `key` DISTINCTE sur les deux boutons, et ce n'est pas cosmétique : sans elle,
            React réutilise le même nœud DOM et se contente d'en changer le type. Le
            bouton « Suivant » de l'étape 2 devient donc un bouton `submit` À L'ENDROIT
            MÊME où le doigt vient d'appuyer — un clic un peu rapide envoyait le
            formulaire avant d'avoir vu le récapitulatif. Deux clés = deux nœuds : l'ancien
            disparaît, et un clic tardif ne peut plus atterrir sur le suivant. */}
        {etape < 3 ? (
          <Bouton
            key="suivant"
            onClick={() => setEtape((precedent) => precedent + 1)}
            disabled={etape === 1 && titre.trim().length === 0}
            data-testid="bouton-suivant"
          >
            Suivant
          </Bouton>
        ) : (
          <Bouton key="generer" type="submit" disabled={enCours} data-testid="bouton-generer">
            {enCours ? "Création en cours…" : "Générer"}
          </Bouton>
        )}
      </div>
    </form>
  );
}

function Ligne({ terme, valeur }: { terme: string; valeur: string }): ReactNode {
  return (
    <div>
      <dt className="text-encre-douce">{terme}</dt>
      <dd className="font-medium">{valeur}</dd>
    </div>
  );
}

/** Les choix en CARTES VISUELLES (docs/14 §2), pas en listes déroulantes. */
function ChoixCartes({
  titre,
  nom,
  valeur,
  surChangement,
  options,
}: {
  titre: string;
  nom: string;
  valeur: string;
  surChangement: (valeur: string) => void;
  options: { valeur: string; libelle: string; aide: string }[];
}): ReactNode {
  return (
    <fieldset className="space-y-3">
      <legend className="font-medium">{titre}</legend>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {options.map((option) => (
          <label
            key={option.valeur}
            className={joindre(
              "cursor-pointer rounded-[var(--radius-carte)] border p-4 transition-colors",
              valeur === option.valeur
                ? "border-accent bg-accent-doux"
                : "border-bord bg-fond-carte hover:bg-fond-doux",
            )}
          >
            <input
              type="radio"
              name={nom}
              value={option.valeur}
              checked={valeur === option.valeur}
              onChange={() => surChangement(option.valeur)}
              className="sr-only"
            />
            <span className="block font-medium">{option.libelle}</span>
            {option.aide !== "" && (
              <span className="mt-1 block text-sm text-encre-douce">{option.aide}</span>
            )}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
