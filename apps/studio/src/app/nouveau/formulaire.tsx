"use client";

import { useActionState, useState, useTransition, type ReactNode } from "react";
import { Badge, BandeauErreur, Bouton, Carte, joindre } from "@/components/ui";
import { creerLivre, estimerStructure, type StructurePrevue } from "./actions";

/**
 * Le wizard en trois étapes (docs/14 §2). UN SEUL formulaire traverse les trois écrans :
 * revenir en arrière ne perd donc rien, et l'envoi final porte tous les champs — y
 * compris ceux que l'utilisateur n'a jamais touchés, parce qu'ils ont un défaut.
 *
 * Les défauts sont PRÉ-SÉLECTIONNÉS et suffisent : c'est ce qui permet de tenir
 * l'exigence UX 1 (≤ 4 clics), et c'est la promesse du dossier — « je colle un titre,
 * je clique ». Ils viennent des mêmes constantes que le pipeline (`launchOptionsSchema`) :
 * un défaut recopié à la main dérive, et la dérive s'était déjà produite — le wizard
 * lançait sur le moule « guide » là où le défaut contractuel est « essai ». La langue par
 * défaut est le français seul : les autres se demandent une fois le livre terminé.
 *
 * Le MODE AVANCÉ est replié (docs/14 §2 : « mode avancé replié — chapitres forcés,
 * curseurs, plafonds ») : il porte les sept champs de docs/10 §1 qu'un parcours en
 * soixante secondes ne doit jamais croiser, sans pour autant les supprimer du produit.
 *
 * Ce composant n'importe RIEN de `@bookforge/shared`. Ce n'est pas de la pudeur
 * architecturale : le paquet partagé lit le disque (`env.ts`, `config.ts`) et le
 * compilateur refuse de l'embarquer dans un composant client. Le référentiel — publics,
 * niveaux de marque, modes de couverture, bornes — arrive donc en PROPS, calculé une fois
 * côté serveur à partir des constantes partagées, et la structure prévue est estimée par
 * une action serveur qui appelle les vraies fonctions du pipeline.
 */

export interface Choix {
  valeur: string;
  libelle: string;
  aide: string;
}

export interface MouleChoisissable {
  key: string;
  name: string;
  description: string | null;
}

/** Le référentiel et les bornes, résolus côté serveur (docs/10 §1). */
export interface Reglages {
  audiences: Choix[];
  marques: Choix[];
  couvertures: Choix[];
  motsMin: number;
  motsMax: number;
  motsDefaut: number;
  seuilCourt: number;
  seuilLong: number;
  bouclesDefaut: number;
  /** Clé de moule pré-sélectionnée — le défaut contractuel, pas un choix d'écran. */
  mouleDefaut: string;
  audienceDefaut: string;
  marqueDefaut: string;
  /** Plafond de mentions proposé et borne haute du curseur (« mention discrète »). */
  mentionsDefaut: number;
  mentionsMax: number;
  localesDefaut: string[];
  formatsDefaut: string[];
}

const CURSEURS = [
  { cle: "technicite", libelle: "Technicité", bas: "vulgarisé", haut: "pointu", defaut: 50 },
  { cle: "ton", libelle: "Ton", bas: "sobre", haut: "chaleureux", defaut: 50 },
  { cle: "densite", libelle: "Densité", bas: "aéré", haut: "dense", defaut: 50 },
  { cle: "humour", libelle: "Humour", bas: "absent", haut: "présent", defaut: 30 },
] as const;

export function FormulaireNouveauLivre({
  moules,
  personas,
  narrations,
  reglages,
}: {
  moules: MouleChoisissable[];
  personas: { id: string; penName: string }[];
  narrations: { id: string; name: string }[];
  reglages: Reglages;
}): ReactNode {
  const [etape, setEtape] = useState(1);
  const [titre, setTitre] = useState("");
  // Le sous-titre est SUIVI, et pas seulement posté : c'est lui qui porte le plus souvent
  // la promesse chiffrée que le récapitulatif doit confronter au plan.
  const [sousTitre, setSousTitre] = useState("");
  const [moule, setMoule] = useState(
    moules.find((m) => m.key === reglages.mouleDefaut)?.key ?? moules[0]!.key,
  );
  const [audience, setAudience] = useState(reglages.audienceDefaut);
  const [marque, setMarque] = useState(reglages.marqueDefaut);
  const [mentions, setMentions] = useState(reglages.mentionsDefaut);
  const [mots, setMots] = useState(reglages.motsDefaut);
  const [anglais, setAnglais] = useState(reglages.localesDefaut.includes("en"));
  const [print, setPrint] = useState(reglages.formatsDefaut.includes("print"));

  const [avance, setAvance] = useState(false);
  const [persona, setPersona] = useState(personas[0]!.id);
  const [narration, setNarration] = useState("");
  const [chapitresForces, setChapitresForces] = useState("");
  const [curseurs, setCurseurs] = useState<Record<string, number>>(
    Object.fromEntries(CURSEURS.map((curseur) => [curseur.cle, curseur.defaut])),
  );
  const [couverture, setCouverture] = useState("");
  const [checkpointSommaire, setCheckpointSommaire] = useState(false);
  const [bouclesMax, setBouclesMax] = useState(reglages.bouclesDefaut);
  const [dureeMax, setDureeMax] = useState("");

  const [structure, setStructure] = useState<StructurePrevue | null>(null);
  const [estimation, demarrerEstimation] = useTransition();
  const [etat, action, enCours] = useActionState(creerLivre, {});

  const moulechoisi = moules.find((m) => m.key === moule);

  /**
   * L'estimation est demandée AU PASSAGE au récapitulatif, une fois, plutôt qu'à chaque
   * mouvement du curseur : c'est le seul écran qui l'affiche, et un aller-retour par
   * millier de mots ferait travailler le serveur pour un chiffre que personne ne regarde
   * encore.
   */
  /**
   * Adopte la longueur qui tient la promesse du titre, puis REFAIT l'estimation.
   *
   * Le second geste compte autant que le premier : sans lui, l'avertissement resterait
   * affiché après le clic — l'écran dirait encore « refusé » d'un formulaire qui ne l'est
   * plus, et l'auteur ne saurait pas si son clic a pris.
   */
  function ajusterLaLongueur(longueur: number): void {
    setMots(longueur);
    setStructure(null);
    const forces = chapitresForces.trim() === "" ? null : Number(chapitresForces);
    demarrerEstimation(async () => {
      setStructure(
        await estimerStructure(
          moule,
          longueur,
          Number.isFinite(forces) ? forces : null,
          titre,
          sousTitre,
        ),
      );
    });
  }

  function allerAuRecapitulatif(): void {
    setStructure(null);
    const forces = chapitresForces.trim() === "" ? null : Number(chapitresForces);
    demarrerEstimation(async () => {
      // Le titre et le sous-titre partent avec : c'est là que se cache une éventuelle
      // promesse chiffrée (« 12 méthodes »), et le récapitulatif est le dernier écran où la
      // confronter au plan avant d'engager du quota.
      setStructure(
        await estimerStructure(
          moule,
          mots,
          Number.isFinite(forces) ? forces : null,
          titre,
          sousTitre,
        ),
      );
    });
    setEtape(3);
  }

  return (
    <form action={action} className="space-y-8" data-testid="wizard">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h1 className="font-edition text-3xl font-semibold tracking-tight">Nouveau livre</h1>
        <ol
          className="flex flex-wrap items-center gap-2 text-sm"
          aria-label="Progression du wizard"
        >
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
              value={sousTitre}
              onChange={(evenement) => setSousTitre(evenement.target.value)}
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
          options={reglages.audiences}
        />
        <ChoixCartes
          titre="Marque Axion-IA"
          nom="brand"
          valeur={marque}
          surChangement={setMarque}
          options={reglages.marques}
        />
        {/*
          Le plafond n'apparaît QUE pour « mention discrète » : à « aucune » il vaut zéro par
          définition, et un livre de marque n'en a pas. Un champ affiché en permanence
          laisserait croire qu'on peut régler ce qui n'est pas réglable.
        */}
        {marque === "mention-discrete" && (
          <Carte className="space-y-2">
            <label className="block space-y-2">
              <span className="font-medium">Mentions de la marque autorisées : {mentions}</span>
              <input
                type="range"
                name="brandMentions"
                min={0}
                max={reglages.mentionsMax}
                step={1}
                value={mentions}
                onChange={(evenement) => setMentions(Number(evenement.target.value))}
                data-testid="champ-mentions"
                className="w-full accent-accent"
              />
              <span className="block text-sm text-doux">
                Nombre maximal d'apparitions d'Axion-IA dans le corps du livre. Le manuscrit est
                scanné mécaniquement : au-delà, il est refusé.
              </span>
            </label>
          </Carte>
        )}
        <Carte className="space-y-4">
          <label className="block space-y-2">
            <span className="font-medium">
              Longueur visée : {mots.toLocaleString("fr-FR")} mots
            </span>
            <input
              type="range"
              name="targetWords"
              min={reglages.motsMin}
              max={reglages.motsMax}
              step={1_000}
              value={mots}
              onChange={(evenement) => setMots(Number(evenement.target.value))}
              data-testid="champ-mots"
              className="w-full accent-accent"
            />
            {mots < reglages.seuilCourt && (
              <span className="block text-sm text-alerte">
                Format court : le livre sera présenté comme un guide compact.
              </span>
            )}
            {mots > reglages.seuilLong && (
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

        {/* MODE AVANCÉ (docs/14 §2) — replié par défaut. Sept réglages contractuels de
            docs/10 §1 qui ne doivent jamais barrer le parcours de soixante secondes, mais
            dont l'absence du produit obligerait à relancer un livre depuis la CLI. */}
        <details
          open={avance}
          onToggle={(evenement) => setAvance(evenement.currentTarget.open)}
          data-testid="mode-avance"
        >
          <summary className="cursor-pointer text-sm font-medium text-accent">
            Mode avancé — auteur, narration, chapitres forcés, curseurs, plafonds
          </summary>

          <div className="mt-4 space-y-4">
            <Carte className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-sm font-medium">Auteur (persona)</span>
                <select
                  name="personaId"
                  value={persona}
                  onChange={(evenement) => setPersona(evenement.target.value)}
                  data-testid="champ-persona"
                  className="w-full rounded-lg border border-bord bg-fond px-3 py-2 text-sm"
                >
                  {personas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.penName}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-sm font-medium">Profil de narration</span>
                <select
                  name="narrationId"
                  value={narration}
                  onChange={(evenement) => setNarration(evenement.target.value)}
                  data-testid="champ-narration"
                  className="w-full rounded-lg border border-bord bg-fond px-3 py-2 text-sm"
                >
                  <option value="">Celui du moule</option>
                  {narrations.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-sm font-medium">Chapitres forcés</span>
                <input
                  name="forcedChapters"
                  type="number"
                  min={1}
                  max={60}
                  value={chapitresForces}
                  onChange={(evenement) => setChapitresForces(evenement.target.value)}
                  placeholder="auto"
                  data-testid="champ-chapitres"
                  className="w-full rounded-lg border border-bord bg-fond px-3 py-2 text-sm"
                />
                <span className="block text-xs text-encre-douce">
                  Vide = l'architecte calcule depuis la longueur et le moule.
                </span>
              </label>

              <label className="block space-y-1">
                <span className="text-sm font-medium">Couverture</span>
                <select
                  name="cover"
                  value={couverture}
                  onChange={(evenement) => setCouverture(evenement.target.value)}
                  data-testid="champ-couverture"
                  className="w-full rounded-lg border border-bord bg-fond px-3 py-2 text-sm"
                >
                  <option value="">Selon la configuration globale</option>
                  {reglages.couvertures.map((mode) => (
                    <option key={mode.valeur} value={mode.valeur}>
                      {mode.libelle} — {mode.aide}
                    </option>
                  ))}
                </select>
              </label>
            </Carte>

            <Carte className="space-y-3">
              <p className="text-sm font-medium">Curseurs de voix</p>
              {CURSEURS.map((curseur) => (
                <label key={curseur.cle} className="block space-y-1">
                  <span className="flex items-baseline justify-between text-sm">
                    <span>{curseur.libelle}</span>
                    <span className="text-encre-douce">
                      {curseur.bas} · {curseurs[curseur.cle]} · {curseur.haut}
                    </span>
                  </span>
                  <input
                    type="range"
                    name={`slider.${curseur.cle}`}
                    min={0}
                    max={100}
                    step={5}
                    value={curseurs[curseur.cle]}
                    onChange={(evenement) =>
                      setCurseurs((precedent) => ({
                        ...precedent,
                        [curseur.cle]: Number(evenement.target.value),
                      }))
                    }
                    data-testid={`champ-curseur-${curseur.cle}`}
                    className="w-full accent-accent"
                  />
                </label>
              ))}
            </Carte>

            <Carte className="grid gap-4 sm:grid-cols-2">
              <label className="flex items-start gap-2 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  name="checkpointToc"
                  value="oui"
                  checked={checkpointSommaire}
                  onChange={(evenement) => setCheckpointSommaire(evenement.target.checked)}
                  data-testid="champ-checkpoint-sommaire"
                  className="mt-1"
                />
                <span>
                  Me faire valider le sommaire et la bible avant l'écriture.
                  <span className="block text-xs text-encre-douce">
                    Décoché par défaut : le parcours normal va jusqu'au bout sans vous attendre.
                  </span>
                </span>
              </label>

              <label className="block space-y-1">
                <span className="text-sm font-medium">Boucles qualité maximales</span>
                <input
                  name="maxQualityLoops"
                  type="number"
                  min={1}
                  max={10}
                  value={bouclesMax}
                  onChange={(evenement) => setBouclesMax(Number(evenement.target.value))}
                  data-testid="champ-boucles"
                  className="w-full rounded-lg border border-bord bg-fond px-3 py-2 text-sm"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-sm font-medium">Durée maximale (minutes)</span>
                <input
                  name="maxDurationMinutes"
                  type="number"
                  min={1}
                  value={dureeMax}
                  onChange={(evenement) => setDureeMax(evenement.target.value)}
                  placeholder="sans plafond"
                  data-testid="champ-duree"
                  className="w-full rounded-lg border border-bord bg-fond px-3 py-2 text-sm"
                />
              </label>
            </Carte>
          </div>
        </details>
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
              valeur={reglages.audiences.find((a) => a.valeur === audience)?.libelle ?? ""}
            />
            <Ligne
              terme="Marque"
              valeur={reglages.marques.find((m) => m.valeur === marque)?.libelle ?? ""}
            />
            <Ligne terme="Langues" valeur={anglais ? "français, anglais" : "français"} />
            <Ligne terme="Formats" valeur={print ? "ebook, broché" : "ebook"} />
            <Ligne terme="Auteur" valeur={personas.find((p) => p.id === persona)?.penName ?? "—"} />
          </dl>

          {/* STRUCTURE PRÉVUE (docs/14 §2 : « Récapitulatif honnête : structure prévue,
              estimation temps/fenêtres de quota »). Le calcul passe par les fonctions du
              pipeline, pas par une règle de trois recopiée : ce qui est annoncé ici est
              exactement ce que l'architecte planifiera. */}
          <div className="space-y-2 rounded-lg bg-fond-doux p-4 text-sm" data-testid="structure">
            <p className="font-medium">Structure prévue</p>
            {structure === null ? (
              // Exigence UX 2 : une attente, même courte, se DIT. Un bloc vide laisserait
              // croire que l'estimation n'existe pas.
              <p className="en-cours text-encre-douce" data-testid="structure-en-cours">
                {estimation ? "Calcul de la structure…" : "Structure en attente de calcul."}
              </p>
            ) : (
              <>
                {structure.erreur === null ? (
                  <p className="text-encre-douce">
                    {structure.chapitres} chapitres d'environ{" "}
                    {structure.motsParChapitre.toLocaleString("fr-FR")} mots, {structure.visuels}{" "}
                    visuels. Le Tribunal relit chaque chapitre, jusqu'à {bouclesMax} boucles si
                    nécessaire.
                  </p>
                ) : (
                  <p className="text-alerte">{structure.erreur}</p>
                )}

                {/* LA PROMESSE DU TITRE, CONFRONTÉE AU PLAN.
                    Un livre a été publié en annonçant « 12 méthodes » et en contenant trois :
                    le sous-titre est un champ libre que rien ne relisait. L'écart s'affiche
                    ICI, avant le lancement, avec la longueur qui le résoudrait — parce qu'on
                    ne pense pas « je veux 28 000 mots », on pense « je veux douze méthodes ». */}
                {structure.promesse !== null && (
                  <div
                    className="space-y-2 rounded-lg border border-alerte/40 bg-alerte-doux px-3 py-2 text-alerte"
                    data-testid="structure-promesse"
                  >
                    <p>
                      Votre titre promet « {structure.promesse.expression} », mais cette longueur
                      produira {structure.promesse.obtenu} chapitre
                      {structure.promesse.obtenu > 1 ? "s" : ""}. Il en faut{" "}
                      <strong>
                        {structure.promesse.longueurRequise.toLocaleString("fr-FR")} mots
                      </strong>{" "}
                      pour tenir la promesse.
                    </p>
                    {/* LA SORTIE EN UN CLIC. La longueur reste VOTRE décision — le bouton la
                        propose, il ne l'impose pas, et l'autre sortie (retirer le nombre du
                        titre) est nommée juste à côté. Sans lui, l'écran posait à l'auteur une
                        arithmétique qu'il n'a pas à faire. */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Bouton
                        type="button"
                        variante="secondaire"
                        data-testid="promesse-ajuster"
                        onClick={() => ajusterLaLongueur(structure.promesse!.longueurRequise)}
                      >
                        Passer à {structure.promesse.longueurRequise.toLocaleString("fr-FR")} mots
                      </Bouton>
                      <span className="text-sm">
                        ou revenez au titre pour en retirer le nombre. Le lancement est refusé tant
                        que les deux ne concordent pas.
                      </span>
                    </div>
                  </div>
                )}

                <p className="text-encre-douce">
                  Environ {structure.fenetresQuota} fenêtre
                  {structure.fenetresQuota > 1 ? "s" : ""} de quota Claude Max, soit{" "}
                  {structure.fenetresQuota <= 1
                    ? "une demi-journée"
                    : `de ${structure.fenetresQuota} à ${structure.fenetresQuota + 1} demi-journées`}{" "}
                  selon la charge. C'est une estimation, pas un engagement.
                </p>
              </>
            )}
          </div>

          <div className="space-y-2 rounded-lg bg-fond-doux p-4 text-sm">
            <p className="font-medium">Ce qui vous sera demandé</p>
            <p className="text-encre-douce">
              {checkpointSommaire
                ? "Une validation du sommaire avant l'écriture, puis la validation finale : "
                : "Une validation finale : "}
              lecture guidée de trente à quarante-cinq minutes, avec les faits critiques à confirmer
              et la couverture à regarder. Rien d'autre — la génération n'attend pas après vous.
            </p>
            <p className="text-encre-douce">
              Une pause quota est normale : la génération reprend seule, et fermer l'application n'a
              aucune conséquence.
            </p>
          </div>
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
            onClick={() => (etape === 2 ? allerAuRecapitulatif() : setEtape(etape + 1))}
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
  options: readonly { valeur: string; libelle: string; aide: string }[];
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
