/**
 * CONTRÔLES CÔTÉ SERVEUR de l'assistant « Nouveau livre » (tâche 3.8d, corrections PR 36).
 * SERVEUR SEULEMENT : lit le brouillon sur le disque.
 */
import { construireCommandeLancer } from "./commande";
import { lireBrouillon } from "./depot";

export type ResultatControle = { ok: true } | { ok: false; raison: string };

/**
 * « Ton livre est prêt » n'est dit que si la commande « lancer » est acceptée par le contrat
 * partagé (`commandeSchema`). Le contrôle porte sur ce qui est SUR LE DISQUE, pas sur ce que
 * l'écran croit. La raison du refus est celle de la commande, nommée.
 */
export async function controlerPourLancer(id: string): Promise<ResultatControle> {
  const b = await lireBrouillon(id);
  if (b === "absent") return { ok: false, raison: "Ce brouillon n'existe pas ou n'existe plus." };
  if (b === "abime") return { ok: false, raison: "Ce brouillon est illisible." };
  if (b === "indisponible") {
    return {
      ok: false,
      raison: "Le disque ne répond pas pour l'instant : réessaie dans un instant.",
    };
  }
  const r = construireCommandeLancer(b);
  return r.ok ? { ok: true } : { ok: false, raison: r.raison };
}

/** La phrase qui dit combien de brouillons ont été mis de côté, accordée. */
export function phraseBrouillonsAbimes(n: number): string {
  return n === 1
    ? "Un brouillon était illisible, il a été mis de côté sans être effacé."
    : `${n} brouillons étaient illisibles, ils ont été mis de côté sans être effacés.`;
}
