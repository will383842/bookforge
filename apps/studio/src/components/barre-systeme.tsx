import type { ReactNode } from "react";
import { cache } from "react";
import Link from "next/link";
import { AlertTriangle, CircleCheck, Library } from "lucide-react";
import { Reparer } from "./reparer";
import { cn } from "./ui";
import { chargerEtatSysteme } from "@/lib/donnees";

/**
 * L'ÉTAT SYSTÈME (docs/14 §2) : « état Claude Max, docker, disque, dernière sauvegarde —
 * VERT = INVISIBLE, problème = bandeau clair avec le bouton qui répare ».
 *
 * Deux surfaces, et la distinction est le cœur du parti pris du document :
 *
 * - `SanteCompacte` vit au pied de la barre latérale. Quand tout va bien elle tient en une
 *   ligne grise qu'on ne lit pas — c'est voulu. Une rangée de pastilles vertes permanentes
 *   est du bruit qui finit par ne plus être lu, et le jour où l'une passe au rouge, personne
 *   ne le voit.
 * - `BandeauSysteme` s'affiche EN HAUT DU CONTENU, sur tous les écrans, et seulement quand
 *   quelque chose ne va pas. C'est la moitié qui compte : « vert = invisible » n'a de sens
 *   que si le rouge, lui, sort à coup sûr.
 *
 * La décision de ce qu'il faut montrer vit dans `lib/alertes.ts`, pure et testée. Ici on ne
 * fait que rendre.
 *
 * La **session Claude** n'est pas sondée : la vérifier demande d'exécuter le CLI `claude`,
 * ce qu'un rendu d'écran n'a pas à faire. C'est le travail de `bookforge doctor`, et le
 * bandeau y renvoie plutôt que d'inventer un état.
 */

/**
 * UN SEUL passage en base par rendu de page. Les deux surfaces lisent le même état ; sans
 * ce cache de requête, la coque interrogeait PostgreSQL deux fois par écran affiché, pour
 * répondre exactement la même chose.
 */
const etatSysteme = cache(chargerEtatSysteme);

/** L'ancre du bandeau — la santé compacte y renvoie plutôt que de répéter les causes. */
export const ANCRE_ALERTES = "alertes-systeme";

export async function SanteCompacte(): Promise<ReactNode> {
  const etat = await etatSysteme();
  const nombre = etat.alertes.length;

  if (nombre === 0) {
    return (
      <div
        className="flex items-center gap-2 px-3 py-2 text-sm text-menu-doux"
        data-testid="systeme-ok"
      >
        <CircleCheck aria-hidden className="size-4 text-[#6fbf8c]" />
        <span>Système opérationnel</span>
        <span aria-hidden>·</span>
        <span className="flex items-center gap-1">
          <Library aria-hidden className="size-4" />
          {etat.livres}
        </span>
      </div>
    );
  }

  const grave = etat.alertes.some((alerte) => alerte.ton === "danger");
  return (
    <a
      href={`#${ANCRE_ALERTES}`}
      data-testid="systeme-probleme-compact"
      className={cn(
        "mx-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium",
        grave
          ? "border-danger/40 bg-danger-doux text-danger"
          : "border-alerte/40 bg-alerte-doux text-alerte",
      )}
    >
      <AlertTriangle aria-hidden className="size-4 shrink-0" />
      {etat.base
        ? `${nombre} problème${nombre > 1 ? "s" : ""} — voir le détail`
        : "Base éteinte — voir le détail"}
    </a>
  );
}

export async function BandeauSysteme(): Promise<ReactNode> {
  const etat = await etatSysteme();
  if (etat.alertes.length === 0) return null;

  // La PREMIÈRE alerte porte le bandeau — le plus grave, celui qu'on lit. Les suivantes sont
  // listées dessous : les empiler à égalité ferait perdre l'ordre de gravité, et un bandeau
  // qui dit trois choses à la fois n'en fait faire aucune.
  const [principale, ...autres] = etat.alertes;
  if (principale === undefined) return null;

  return (
    <section
      id={ANCRE_ALERTES}
      role="status"
      data-testid="systeme-probleme"
      aria-label="Problèmes détectés sur le système"
      className={cn(
        "mb-8 rounded-[var(--radius-carte)] border p-4",
        principale.ton === "danger"
          ? "border-danger/40 bg-danger-doux"
          : "border-alerte/40 bg-alerte-doux",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <p
          className={cn(
            "flex items-start gap-2 font-medium",
            principale.ton === "danger" ? "text-danger" : "text-alerte",
          )}
          data-testid={`alerte-${principale.cle}`}
        >
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
          {principale.cause}
        </p>
        <div className="flex items-center gap-3">
          {principale.commande !== undefined && (
            <Reparer commande={principale.commande} libelle="Copier la commande" />
          )}
          {principale.lien !== undefined && (
            <Link href={principale.lien} className="text-sm underline">
              Voir les livres concernés
            </Link>
          )}
        </div>
      </div>
      {autres.length > 0 && (
        <ul className="mt-3 space-y-1.5 border-t border-bord/60 pt-3 text-sm text-encre-douce">
          {autres.map((alerte) => (
            <li key={alerte.cle} data-testid={`alerte-${alerte.cle}`}>
              {alerte.cause}
              {alerte.commande !== undefined && (
                <code className="ml-2 rounded bg-fond-carte px-1.5 py-0.5 text-xs">
                  {alerte.commande}
                </code>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
