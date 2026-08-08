/**
 * `bookforge corbeille` — inventaire et vidage de la corbeille (docs/18 §4).
 *
 * La suppression douce se fait dans le Studio : elle est réversible, sans effet de bord, et
 * sa place est là où l'on regarde ses livres. La PURGE est ici, et ce n'est pas un hasard
 * d'organisation : elle efface définitivement des chapitres, des verdicts et des fichiers.
 * L'irréversible se tape, il ne se clique pas — un bouton rouge derrière une boîte de
 * dialogue finit toujours par être cliqué sans être lu.
 *
 * Ce module ne contient AUCUNE logique de destruction : elle vit dans
 * `@bookforge/db/corbeille`, testée contre une vraie base. Ici on ne fait que trois choses,
 * et ce sont celles dont dépend la sécurité de l'opération : exiger la confirmation, dire
 * ce qui va disparaître, et rendre un code de sortie qui ne ment pas.
 */

import { errorMessage } from "@bookforge/shared";

export interface LivreCorbeille {
  id: string;
  title: string;
  deletedAt: Date;
}

export interface CorbeilleDeps {
  lister: () => Promise<LivreCorbeille[]>;
}

export interface PurgeDeps extends CorbeilleDeps {
  purger: () => Promise<{
    livres: { id: string; title: string }[];
    sauvegardeId?: string;
    dossiers: string[];
  }>;
}

export interface CorbeilleListReport {
  livres: LivreCorbeille[];
  vide: boolean;
}

export async function runCorbeilleList(deps: CorbeilleDeps): Promise<CorbeilleListReport> {
  const livres = await deps.lister();
  return { livres, vide: livres.length === 0 };
}

export interface PurgeCliReport {
  ok: boolean;
  livres: { id: string; title: string }[];
  sauvegardeId?: string;
  detail: string;
}

/**
 * Vide la corbeille. La confirmation est un PARAMÈTRE, jamais une déduction.
 *
 * Le refus survient avant tout appel à `purger` — donc avant la sauvegarde préalable, qui
 * dure des minutes sur une bibliothèque réelle. Une commande refusée ne doit rien coûter,
 * pas même du temps.
 */
export async function runPurge(
  deps: PurgeDeps,
  options: { confirmed: boolean },
): Promise<PurgeCliReport> {
  const corbeille = await deps.lister();

  if (!options.confirmed) {
    const noms = corbeille.map((livre) => `« ${livre.title} »`).join(", ");
    return {
      ok: false,
      livres: [],
      detail:
        corbeille.length === 0
          ? "La corbeille est vide : rien à purger."
          : `${corbeille.length} livre(s) seraient effacés DÉFINITIVEMENT — ${noms} — ` +
            `avec leurs chapitres, leurs verdicts et leurs fichiers. ` +
            `Relancez avec --yes pour confirmer (docs/18 §4).`,
    };
  }

  try {
    const rapport = await deps.purger();
    return {
      ok: true,
      livres: rapport.livres,
      ...(rapport.sauvegardeId === undefined ? {} : { sauvegardeId: rapport.sauvegardeId }),
      detail:
        rapport.livres.length === 0
          ? "La corbeille était vide : rien n'a été effacé, aucune sauvegarde lancée."
          : `${rapport.livres.length} livre(s) effacés, ${rapport.dossiers.length} dossier(s) ` +
            `supprimés du disque.`,
    };
  } catch (error) {
    // L'échec de la sauvegarde préalable arrive ICI, et il DOIT faire échouer la commande :
    // `purgerLaCorbeille` n'a alors rien détruit, et le dire est ce qui distingue « annulé,
    // vos livres sont intacts » de « quelque chose s'est mal passé ».
    return { ok: false, livres: [], detail: errorMessage(error) };
  }
}
