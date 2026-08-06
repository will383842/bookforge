"use client";

import type { ReactNode } from "react";
import { useActionState, useState } from "react";
import { Badge, Bouton, Carte } from "@/components/ui";
import type { PerimetreDisponible, TypeDeMiseAJour } from "@/lib/mises-a-jour";
import { lancerMiseAJour, type ResultatMiseAJour } from "./actions";

/**
 * LE MENU « METTRE À JOUR » d'un livre (docs/15 §1).
 *
 * Chaque type de run est une carte qui dit trois choses AVANT le clic : ce qui tourne, ce
 * que ça coûte, ce que ça ne fait pas. Le dossier ne donne que la première et le cas
 * d'usage ; les deux autres sont ce qui empêche de confondre une re-fabrication de deux
 * minutes avec une nouvelle édition complète qui mange plusieurs fenêtres de quota.
 *
 * Les cartes sont REPLIÉES : ouvrir un menu de sept runs payants tous dépliés fait cliquer
 * au hasard. Une seule est ouverte à l'arrivée, celle que l'URL demande — c'est par là
 * qu'arrive le bouton « mise à jour disponible » de la bibliothèque (docs/15 §3).
 *
 * Ce composant n'importe RIEN de `@bookforge/shared` : le paquet partagé lit le disque, et
 * le compilateur refuse de l'embarquer dans un composant client. Le référentiel arrive donc
 * en props, calculé côté serveur — même mécanique que le wizard (D-032 §2). Seuls les TYPES
 * sont importés, et un `import type` disparaît à la compilation.
 */
export function MenuMisesAJour({
  bookId,
  types,
  disponible,
  kindOuvert,
}: {
  bookId: string;
  types: readonly TypeDeMiseAJour[];
  disponible: PerimetreDisponible;
  kindOuvert: string | null;
}): ReactNode {
  return (
    <ul className="space-y-3" data-testid="menu-mises-a-jour">
      {types.map((type) => (
        <li key={type.kind}>
          <CarteMiseAJour
            bookId={bookId}
            type={type}
            disponible={disponible}
            ouvert={type.kind === kindOuvert}
          />
        </li>
      ))}
    </ul>
  );
}

function CarteMiseAJour({
  bookId,
  type,
  disponible,
  ouvert,
}: {
  bookId: string;
  type: TypeDeMiseAJour;
  disponible: PerimetreDisponible;
  ouvert: boolean;
}): ReactNode {
  const [etat, action, enCours] = useActionState<ResultatMiseAJour | undefined, FormData>(
    lancerMiseAJour,
    undefined,
  );

  /**
   * Le motif et les cases sont CONTRÔLÉS. React remet un formulaire non contrôlé à zéro dès
   * qu'une action serveur se termine — y compris quand elle REFUSE. Un utilisateur qui coche
   * six chapitres, écrit son motif et se voit refuser une virgule perdait tout, et le message
   * d'erreur lui demandait poliment de tout recommencer.
   */
  const [motif, setMotif] = useState("");
  const [coches, setCoches] = useState<readonly string[]>([]);
  const basculer = (valeur: string, actif: boolean): void =>
    setCoches((precedent) =>
      actif ? [...precedent, valeur] : precedent.filter((autre) => autre !== valeur),
    );

  return (
    <Carte className="p-0">
      <details open={ouvert} data-testid={`type-${type.kind}`}>
        <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 p-5">
          <span className="font-edition text-lg">{type.libelle}</span>
          <Badge ton={type.couteDuQuota ? "alerte" : "succes"}>
            {type.couteDuQuota ? "consomme du quota" : "zéro quota"}
          </Badge>
        </summary>

        <form action={action} className="space-y-4 border-t border-bord p-5">
          <input type="hidden" name="bookId" value={bookId} />
          <input type="hidden" name="kind" value={type.kind} />

          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <Rubrique terme="Ce qui tourne" texte={type.ceQuiTourne} />
            <Rubrique terme="Quand s'en servir" texte={type.casDusage} />
            {/* Le coût et le refus sont mis en avant : ce sont les deux phrases que docs/15
                §1 ne donne pas et sans lesquelles un menu de runs payants est un piège. */}
            <Rubrique terme="Ce que ça coûte" texte={type.cout} accent="alerte" />
            <Rubrique terme="Ce que ça ne fait PAS" texte={type.neFaitPas} accent="neutre" />
          </dl>

          <Perimetre
            type={type}
            disponible={disponible}
            idPrefixe={type.kind}
            coches={coches}
            basculer={basculer}
          />

          <label className="block space-y-1">
            <span className="text-sm font-medium">
              Motif {type.couteDuQuota ? "" : "(facultatif)"}
            </span>
            <textarea
              name="motif"
              rows={2}
              required={type.couteDuQuota}
              minLength={type.couteDuQuota ? 10 : undefined}
              value={motif}
              onChange={(evenement) => setMotif(evenement.target.value)}
              data-testid={`motif-${type.kind}`}
              placeholder="Ex. : les chiffres de coût du chapitre 3 datent de 2024 et ont doublé depuis."
              className="w-full rounded-lg border border-bord bg-fond px-3 py-2 text-sm"
            />
            <span className="block text-xs text-encre-douce">
              Ce motif suit la mise à jour jusque dans le changelog de la nouvelle édition (docs/15
              §2).
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <Bouton type="submit" disabled={enCours} data-testid={`lancer-${type.kind}`}>
              {enCours ? "Demande en cours…" : "Demander cette mise à jour"}
            </Bouton>
            {etat?.message !== undefined && (
              <span
                className="text-sm text-succes"
                role="status"
                data-testid={`message-${type.kind}`}
              >
                {etat.message}
              </span>
            )}
            {etat?.erreur !== undefined && (
              <span
                className="text-sm text-danger"
                role="alert"
                data-testid={`erreur-${type.kind}`}
              >
                {etat.erreur}
              </span>
            )}
          </div>
        </form>
      </details>
    </Carte>
  );
}

function Rubrique({
  terme,
  texte,
  accent,
}: {
  terme: string;
  texte: string;
  accent?: "alerte" | "neutre";
}): ReactNode {
  return (
    <div className={accent === undefined ? "" : "rounded-lg bg-fond-doux p-3 sm:col-span-1"}>
      <dt className={accent === "alerte" ? "font-medium text-alerte" : "text-encre-douce"}>
        {terme}
      </dt>
      <dd className="mt-0.5">{texte}</dd>
    </div>
  );
}

/** La saisie de périmètre propre à chaque type (docs/15 §1). */
function Perimetre({
  type,
  disponible,
  idPrefixe,
  coches,
  basculer,
}: {
  type: TypeDeMiseAJour;
  disponible: PerimetreDisponible;
  idPrefixe: string;
  coches: readonly string[];
  basculer: (valeur: string, actif: boolean) => void;
}): ReactNode {
  if (type.saisie === "aucune") {
    return (
      <p className="rounded-lg bg-fond-doux p-3 text-sm text-encre-douce">
        Aucun périmètre à choisir : ce run porte sur tout le livre.
      </p>
    );
  }

  if (type.saisie === "chapitres") {
    if (disponible.chapitres.length === 0) {
      return <Absent texte="Ce livre n'a pas encore de chapitre écrit : rien à mettre à jour." />;
    }
    return (
      <Groupe legende="Chapitres à reprendre">
        {disponible.chapitres.map((chapitre) => (
          <Case
            key={chapitre.position}
            nom="chapitres"
            valeur={String(chapitre.position)}
            id={`${idPrefixe}-chapitre-${chapitre.position}`}
            libelle={`Chapitre ${chapitre.position} — ${chapitre.titre}`}
            coches={coches}
            basculer={basculer}
          />
        ))}
      </Groupe>
    );
  }

  if (type.saisie === "figures") {
    if (disponible.figures.length === 0) {
      return <Absent texte="Ce livre ne porte aucun visuel : il n'y a rien à rafraîchir." />;
    }
    return (
      <Groupe legende="Figures à régénérer">
        {disponible.figures.map((figure) => (
          <Case
            key={figure.figKey}
            nom="figures"
            valeur={figure.figKey}
            id={`${idPrefixe}-figure-${figure.figKey}`}
            libelle={`${figure.figKey} (${figure.type})`}
            coches={coches}
            basculer={basculer}
          />
        ))}
      </Groupe>
    );
  }

  if (type.saisie === "langues") {
    if (disponible.langues.length === 0) {
      return (
        <Absent texte="Ce livre n'a aucune langue traduite : il n'y a rien à resynchroniser." />
      );
    }
    return (
      <Groupe legende="Langues à resynchroniser">
        {disponible.langues.map((locale) => (
          <Case
            key={locale}
            nom="langues"
            valeur={locale}
            id={`${idPrefixe}-langue-${locale}`}
            libelle={locale.toUpperCase()}
            coches={coches}
            basculer={basculer}
          />
        ))}
      </Groupe>
    );
  }

  if (disponible.artefacts.length === 0) {
    return (
      <Absent texte="Ce livre ne porte pas d'artefacts testables : le banc d'essai n'est pas à son plan." />
    );
  }
  return (
    <Groupe legende="Artefacts à re-tester (aucun coché = tous, le banc d'essai est indivisible)">
      {disponible.artefacts.map((artefact) => (
        <Case
          key={artefact.id}
          nom="artefacts"
          valeur={artefact.id}
          id={`${idPrefixe}-artefact-${artefact.id}`}
          libelle={artefact.titre}
          coches={coches}
          basculer={basculer}
        />
      ))}
    </Groupe>
  );
}

function Groupe({ legende, children }: { legende: string; children: ReactNode }): ReactNode {
  return (
    <fieldset className="space-y-2 rounded-lg border border-bord p-3">
      <legend className="px-1 text-sm font-medium">{legende}</legend>
      <div className="grid gap-2 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function Case({
  nom,
  valeur,
  id,
  libelle,
  coches,
  basculer,
}: {
  nom: string;
  valeur: string;
  id: string;
  libelle: string;
  coches: readonly string[];
  basculer: (valeur: string, actif: boolean) => void;
}): ReactNode {
  // La clé de l'état est préfixée par le NOM du champ : une figure appelée « 1 » et le
  // chapitre 1 partageraient sinon la même case cochée.
  const cle = `${nom}:${valeur}`;
  return (
    <label className="flex items-center gap-2 text-sm" htmlFor={id}>
      {/*
       * `defaultChecked` et non `checked`, et c'est le seul moyen qui tienne.
       *
       * React remet le formulaire à zéro (`form.reset()`) dès qu'une action serveur se
       * termine, refus compris. Une case CONTRÔLÉE en ressort décochée dans le DOM alors que
       * l'état React la croit cochée : les deux divergent, et l'écran ment sur ce qui est
       * sélectionné. `form.reset()` restaure `defaultChecked` — le tenir à jour depuis l'état
       * fait donc du reset une opération sans effet, au lieu d'un effacement silencieux.
       */}
      <input
        type="checkbox"
        id={id}
        name={nom}
        value={valeur}
        defaultChecked={coches.includes(cle)}
        onChange={(evenement) => basculer(cle, evenement.target.checked)}
        data-testid={`case-${id}`}
      />
      {libelle}
    </label>
  );
}

function Absent({ texte }: { texte: string }): ReactNode {
  return (
    <p className="rounded-lg border border-alerte/40 bg-alerte-doux p-3 text-sm text-alerte">
      {texte}
    </p>
  );
}
