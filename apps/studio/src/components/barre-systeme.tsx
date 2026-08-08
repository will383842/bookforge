import type { ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, Library } from "lucide-react";
import { Badge } from "./ui";
import { Reparer } from "./reparer";
import { chargerEtatSysteme } from "@/lib/donnees";

/**
 * La barre système (docs/14 §2) : « état Claude Max, docker, disque, dernière sauvegarde
 * — VERT = INVISIBLE, problème = bandeau clair avec le bouton qui répare ».
 *
 * Le parti pris du document est tenu à la lettre : quand tout va bien, cette barre ne dit
 * presque rien. Une rangée de pastilles vertes permanentes est du bruit qui finit par ne
 * plus être lu — et le jour où l'une passe au rouge, personne ne le voit.
 *
 * CE QUI MANQUAIT, ET QUI COMPTAIT. La version précédente tenait ce parti pris pour le
 * vert, et rien pour le rouge : ni disque, ni dernière sauvegarde, ni arbitrage en attente,
 * ni bouton qui répare. Les cinq alertes de docs/18 §3 n'avaient donc AUCUNE surface — y
 * compris celle qui dit que la sauvegarde quotidienne n'a pas tourné, c'est-à-dire le seul
 * témoin de la fonction la plus silencieuse du produit.
 *
 * La décision de ce qu'il faut montrer vit dans `lib/alertes.ts`, pure et testée. Ici on ne
 * fait que rendre : un composant serveur ne se teste pas, et la règle « vert = invisible »
 * ne vaut que si le rouge sort à coup sûr.
 *
 * La **session Claude** n'est pas sondée : la vérifier demande d'exécuter le CLI `claude`,
 * ce qu'un rendu d'écran n'a pas à faire. C'est le travail de `bookforge doctor`, et le
 * bandeau y renvoie plutôt que d'inventer un état.
 */
export async function BarreSysteme(): Promise<ReactNode> {
  const etat = await chargerEtatSysteme();

  if (etat.alertes.length === 0) {
    return (
      <div className="flex items-center gap-3 text-sm text-encre-douce" data-testid="systeme-ok">
        <span className="flex items-center gap-1.5">
          <Library aria-hidden className="size-4" />
          {etat.livres} livre{etat.livres > 1 ? "s" : ""}
        </span>
        {etat.dernierRun !== null && (
          <Badge ton={etat.dernierRun.status === "running" ? "accent" : "neutre"}>
            dernier run : {etat.dernierRun.status}
          </Badge>
        )}
      </div>
    );
  }

  // La PREMIÈRE alerte porte le bandeau — le plus grave, celui qu'on lit. Les suivantes sont
  // listées dessous : les empiler à égalité ferait perdre l'ordre de gravité, et un bandeau
  // qui dit trois choses à la fois n'en fait faire aucune.
  const [principale, ...autres] = etat.alertes;
  return (
    <div
      className={`rounded-lg border p-3 text-sm ${
        principale?.ton === "danger"
          ? "border-danger/40 bg-danger-doux text-danger"
          : "border-alerte/40 bg-fond-doux text-alerte"
      }`}
      role="status"
      data-testid="systeme-probleme"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex items-start gap-2" data-testid={`alerte-${principale?.cle}`}>
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
          {principale?.cause}
        </span>
        {principale?.commande !== undefined && (
          <Reparer commande={principale.commande} libelle="Copier la commande" />
        )}
        {principale?.lien !== undefined && (
          <Link href={principale.lien} className="underline">
            Voir les livres concernés
          </Link>
        )}
      </div>
      {autres.length > 0 && (
        <ul className="mt-2 space-y-1 text-encre-douce">
          {autres.map((alerte) => (
            <li key={alerte.cle} data-testid={`alerte-${alerte.cle}`}>
              {alerte.cause}
              {alerte.commande !== undefined && (
                <code className="ml-2 rounded bg-fond-doux px-1">{alerte.commande}</code>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
