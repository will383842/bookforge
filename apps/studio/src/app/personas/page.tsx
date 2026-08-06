import type { ReactNode } from "react";
import { Badge, BandeauErreur, Carte, EtatVide } from "@/components/ui";
import { Reparer } from "@/components/reparer";
import {
  listerNarrations,
  listerPersonas,
  type CarteNarration,
  type CartePersona,
} from "@/lib/donnees-personas";
import { PERSONNES } from "@/lib/personas";
import { CreationNarration, CreationPersona } from "./formulaire";

export const dynamic = "force-dynamic";

/**
 * PERSONAS & NARRATEURS (docs/14 §2, « Autres » : « cartes, création guidée »).
 *
 * Deux référentiels, deux règles du dossier qui les gouvernent, et l'écran les affiche
 * plutôt que de les supposer connues :
 *
 * - un persona porte une BIO qui sera imprimée : N.14 interdit d'y inventer un diplôme ou un
 *   titre vérifiable (docs/10 §2) ;
 * - un profil de narration décrit des MÉCANIQUES : N.7 interdit d'y reproduire le texte d'un
 *   auteur réel (docs/10 §3), et `inspiredBy` n'est qu'une indication.
 *
 * Les colonnes `Json` sont relues par leurs schémas miroirs (`@/lib/donnees-personas`). Une
 * fiche illisible est DITE illisible : le lot 8 a livré trois écrans qui affichaient du vide
 * avec aplomb parce qu'un cast vers une structure inventée ne proteste jamais (D-032).
 */
export default async function Personas(): Promise<ReactNode> {
  let personas: CartePersona[];
  let narrations: CarteNarration[];
  try {
    [personas, narrations] = await Promise.all([listerPersonas(), listerNarrations()]);
  } catch {
    // Exigence UX 4 : cause en français simple + action de réparation en UN bouton.
    return (
      <BandeauErreur
        cause="La base de données ne répond pas."
        reparation="Les services Docker sont probablement arrêtés. `bookforge up` les relance et recrée ce qui manque."
        action={<Reparer commande="bookforge up" libelle="Copier la commande de réparation" />}
      />
    );
  }

  return (
    <div className="space-y-10">
      <div className="space-y-2">
        <h1 className="font-edition text-3xl font-semibold tracking-tight">
          Personas &amp; Narrateurs
        </h1>
        <p className="max-w-prose text-encre-douce">
          Le persona est la VOIX et la signature d'un livre : nom de plume, bio imprimée, guide de
          style. Le profil de narration est sa MÉCANIQUE : comment le propos est mis en scène. Le
          wizard en choisit un de chaque, et le mode avancé permet de les changer.
        </p>
      </div>

      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-edition text-2xl">Personas ({personas.length})</h2>
        </div>

        <CreationPersona personnes={PERSONNES} />

        {personas.length === 0 ? (
          <EtatVide
            titre="Aucun persona"
            explication="Un livre ne peut pas être lancé sans auteur : créez-en un ci-dessus, ou relancez les seeds (`bookforge seed`) pour retrouver le persona d'exemple."
          />
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2" data-testid="cartes-personas">
            {personas.map((persona) => (
              <li key={persona.id}>
                <FichePersona persona={persona} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="font-edition text-2xl">Profils de narration ({narrations.length})</h2>

        <CreationNarration />

        {narrations.length === 0 ? (
          <EtatVide
            titre="Aucun profil de narration"
            explication="Sans profil, le moule impose sa mécanique par défaut. Les trois profils d'exemple reviennent avec `bookforge seed`."
          />
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2" data-testid="cartes-narrations">
            {narrations.map((narration) => (
              <li key={narration.id}>
                <FicheNarration narration={narration} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function FichePersona({ persona }: { persona: CartePersona }): ReactNode {
  return (
    <Carte className="h-full space-y-3" data-testid={`persona-${persona.penName}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-edition text-xl">{persona.penName}</h3>
        <Badge ton={persona.livres > 0 ? "accent" : "neutre"}>
          {persona.livres === 0
            ? "aucun livre"
            : `${persona.livres} livre${persona.livres > 1 ? "s" : ""}`}
        </Badge>
      </div>

      <p className="max-w-prose text-sm text-encre-douce">{persona.bio}</p>

      {persona.styleGuide === null ? (
        // Un guide de style que son schéma miroir refuse est un guide que le compilateur de
        // prompts refusera aussi : mieux vaut le dire ici que laisser une carte vide.
        <p className="rounded-lg border border-danger/40 bg-danger-doux p-3 text-sm text-danger">
          Le guide de style de ce persona ne passe pas son schéma : le pipeline le refusera. Il faut
          le ressaisir.
        </p>
      ) : (
        <dl className="space-y-2 text-sm">
          <Ligne terme="Ton" valeur={persona.styleGuide.tone} />
          <Ligne
            terme="Phrase"
            valeur={`${persona.styleGuide.person} · ${persona.styleGuide.sentence.averageWords} mots en moyenne, ${persona.styleGuide.sentence.maxWords} au maximum`}
          />
          <Liste terme="Tournures" valeurs={persona.styleGuide.signatures} />
          <Liste terme="Interdits" valeurs={persona.styleGuide.forbidden} />
          <Liste terme="Domaines d'analogies" valeurs={persona.styleGuide.analogyDomains} />
        </dl>
      )}

      <p className="text-xs text-encre-douce">
        {persona.sampleTexts === null
          ? "Extraits d'étalonnage illisibles."
          : `${persona.sampleTexts.samples.length} extrait${persona.sampleTexts.samples.length > 1 ? "s" : ""} d'étalonnage · créé le ${persona.creeLe.toLocaleDateString("fr-FR")}`}
      </p>
    </Carte>
  );
}

function FicheNarration({ narration }: { narration: CarteNarration }): ReactNode {
  return (
    <Carte className="h-full space-y-3" data-testid={`narration-${narration.name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-edition text-xl">{narration.name}</h3>
        <Badge ton={narration.livres > 0 ? "accent" : "neutre"}>
          {narration.livres === 0
            ? "aucun livre"
            : `${narration.livres} livre${narration.livres > 1 ? "s" : ""}`}
        </Badge>
      </div>

      {narration.inspiredBy !== null && (
        <p className="text-sm text-encre-douce">
          Référence indicative : {narration.inspiredBy} — non contractuelle (docs/10 §3).
        </p>
      )}

      {narration.mechanics === null ? (
        <p className="rounded-lg border border-danger/40 bg-danger-doux p-3 text-sm text-danger">
          Les mécaniques de ce profil ne passent pas leur schéma : l'étape E1 les refusera.
        </p>
      ) : (
        <dl className="space-y-2 text-sm">
          <Ligne terme="Structure" valeur={narration.mechanics.structure} />
          <Ligne terme="Rythme" valeur={narration.mechanics.rhythm} />
          <Ligne terme="Rapport au lecteur" valeur={narration.mechanics.readerRelation} />
          <Liste terme="Procédés" valeurs={narration.mechanics.devices} />
          <Liste terme="Ne fait jamais" valeurs={narration.mechanics.avoids} />
          <Liste terme="Sources d'analyse" valeurs={narration.mechanics.analysisSources} />
        </dl>
      )}
    </Carte>
  );
}

function Ligne({ terme, valeur }: { terme: string; valeur: string }): ReactNode {
  return (
    <div>
      <dt className="text-encre-douce">{terme}</dt>
      <dd>{valeur}</dd>
    </div>
  );
}

function Liste({ terme, valeurs }: { terme: string; valeurs: readonly string[] }): ReactNode {
  if (valeurs.length === 0) return null;
  return (
    <div>
      <dt className="text-encre-douce">{terme}</dt>
      <dd>
        <ul className="list-inside list-disc">
          {valeurs.map((valeur) => (
            <li key={valeur}>{valeur}</li>
          ))}
        </ul>
      </dd>
    </div>
  );
}
