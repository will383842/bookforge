import type { ReactNode } from "react";
import { Archive, FolderTree, Gauge, Sparkles, Wand2, type LucideIcon } from "lucide-react";
import { Badge, Carte } from "@/components/ui";
import { Reparer } from "@/components/reparer";
import { chargerReglages } from "@/lib/donnees";

export const dynamic = "force-dynamic";

/**
 * LES RÉGLAGES (docs/14 §2, « Autres ») : « connexion Claude Max avec état du plan, clés
 * optionnelles, dossiers, sauvegardes, plafonds ».
 *
 * L'écran est en LECTURE. Ce n'est pas un raccourci : `config.json` vit dans la racine de
 * données de l'utilisateur (docs/02 §4) et c'est `bookforge config set` qui l'écrit, avec
 * ses contrôles. Un formulaire ici aurait dupliqué ces contrôles ou s'en serait passé — et
 * un réglage écrit sans contrôle est un réglage qui casse un run plus tard, loin de l'écran
 * qui l'a produit. Ce que cet écran doit à l'utilisateur, c'est la VÉRITÉ sur ce qui est
 * actif, et la commande exacte qui le change.
 *
 * Cette page nommait `bookforge config` depuis le lot 8, et la commande n'existait pas :
 * l'écran envoyait chercher un outil absent. Une interface qui nomme une commande qui
 * n'existe pas est pire qu'une interface qui se tait — elle fait perdre du temps avant de
 * faire douter. La commande existe désormais ; c'est elle qui est citée ici.
 *
 * Aucun secret n'est affiché : la page dit qu'une clé est POSÉE, jamais sa valeur.
 */
export default async function Reglages(): Promise<ReactNode> {
  const reglages = await chargerReglages();

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <h1 className="font-edition text-3xl font-semibold tracking-tight">Réglages</h1>
        <p className="max-w-prose text-encre-douce">
          Ce qui est réellement actif sur cette machine. L'écran est en lecture :{" "}
          <code className="text-encre">bookforge config set</code> valide ce qu'il écrit, pas cet
          écran — un réglage posé sans contrôle casse un run plus tard, loin d'ici.
        </p>
        <div className="flex flex-wrap items-center gap-3 text-xs text-encre-douce">
          <code className="rounded bg-fond-doux px-2 py-1">{reglages.fichierConfig}</code>
          <Reparer commande={`bookforge config set <clé> <valeur>`} libelle="Copier la commande" />
        </div>
      </div>

      <Section titre="Passerelle Claude" icone={Sparkles}>
        <Champ terme="Mode" valeur={libelleMode(reglages.llm.mode)} />
        <Champ terme="Appels simultanés" valeur={String(reglages.llm.concurrency)} />
        <Champ
          terme="Clé API optionnelle"
          valeur={
            reglages.clesPosees.length === 0
              ? "aucune — le mode Claude Max n'en demande pas"
              : `${reglages.clesPosees.join(", ")} — valeur jamais affichée`
          }
        />
        {reglages.llm.mode === "mock" && (
          <p className="sm:col-span-2 text-sm text-alerte">
            En mode simulé, aucun appel n'est envoyé à Claude et aucun quota n'est consommé : les
            livres produits sont des livres de test. Pour produire de vrais livres :{" "}
            <code className="text-encre">bookforge config set llm.mode claude-max</code>.
          </p>
        )}
      </Section>

      <Section titre="Dossiers" icone={FolderTree}>
        <Champ terme="Racine des données" valeur={reglages.dossiers.racine} mono />
        <Champ terme="Visuels" valeur={reglages.dossiers.assets} mono />
        <Champ terme="Exports" valeur={reglages.dossiers.exports} mono />
        <Champ terme="Sauvegardes" valeur={reglages.dossiers.backups} mono />
        <Champ terme="Journaux" valeur={reglages.dossiers.logs} mono />
        <Champ terme="Secrets" valeur={reglages.dossiers.secrets} mono />
      </Section>

      <Section titre="Sauvegardes" icone={Archive}>
        <Champ
          terme="Automatique quotidienne"
          valeur={reglages.backups.autoDaily ? "activée" : "désactivée"}
        />
        <Champ
          terme="Rétention"
          valeur={`${reglages.backups.keepDaily} quotidiennes, ${reglages.backups.keepWeekly} hebdomadaires, ${reglages.backups.keepMonthly} mensuelles`}
        />
        <Champ
          terme="Dernière sauvegarde"
          valeur={
            reglages.derniereSauvegarde === null
              ? "aucune — lancez « bookforge backup »"
              : reglages.derniereSauvegarde.toLocaleString("fr-FR")
          }
        />
        <Champ terme="Sauvegardes présentes" valeur={String(reglages.nombreSauvegardes)} />
      </Section>

      <Section titre="Plafonds" icone={Gauge}>
        <Champ
          terme="Durée maximale par livre"
          valeur={`${reglages.limits.maxMinutesPerBook} minutes`}
        />
        <Champ
          terme="Boucles qualité par chapitre"
          valeur={`${reglages.limits.maxLoopsPerChapter} avant arbitrage humain`}
        />
      </Section>

      <Section titre="Défauts du wizard" icone={Wand2}>
        <Champ terme="Moule" valeur={reglages.defaults.moldSlug} />
        <Champ terme="Public" valeur={reglages.defaults.audienceSlug} />
        <Champ
          terme="Longueur"
          valeur={`${reglages.defaults.wordCount.toLocaleString("fr-FR")} mots`}
        />
        <Champ terme="Langues" valeur={reglages.defaults.locales.join(", ")} />
        <Champ terme="Formats" valeur={reglages.defaults.formats.join(", ")} />
        <Champ terme="Couverture" valeur={reglages.defaults.coverMode} />
      </Section>
    </div>
  );
}

function Section({
  titre,
  icone: Icone,
  children,
}: {
  titre: string;
  icone: LucideIcon;
  children: ReactNode;
}): ReactNode {
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 font-edition text-xl">
        <Icone aria-hidden className="size-4 text-encre-douce" />
        {titre}
      </h2>
      <Carte>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">{children}</dl>
      </Carte>
    </section>
  );
}

function Champ({
  terme,
  valeur,
  mono,
}: {
  terme: string;
  valeur: ReactNode;
  mono?: boolean;
}): ReactNode {
  return (
    <div>
      <dt className="text-encre-douce">{terme}</dt>
      <dd className={mono === true ? "break-all font-mono text-xs" : "font-medium"}>{valeur}</dd>
    </div>
  );
}

function libelleMode(mode: string): ReactNode {
  if (mode === "mock") return <Badge ton="alerte">simulé (aucun quota consommé)</Badge>;
  if (mode === "claude-max") return <Badge ton="succes">Claude Max (abonnement)</Badge>;
  return <Badge>{mode}</Badge>;
}
