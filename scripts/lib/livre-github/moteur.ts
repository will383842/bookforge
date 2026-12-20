/**
 * `versCommandeMoteur` : traduit une commande de la console en ordre pour le moteur (tâche 3.3-a).
 * Fonction pure : elle décide, elle ne lance rien. Le branchement est fait en 3.3-b.
 *
 * Disponibles : accord, refaire_chapitre, arreter, reprendre, changer_plafond.
 * Tout le reste répond `MESSAGE_INDISPONIBLE`.
 * Les chapitres sont désignés par leur NUMÉRO (celui de la console), jamais par `Chapter.position` :
 * la conversion en index se fait à l'exécution, avec `indexDuChapitre` du moteur.
 */
import {
  MESSAGE_PLAFOND_MAX,
  PLAFOND_LANGUE_MAX_CENTIMES,
  PLAFOND_TOTAL_MAX_CENTIMES,
  commandeSchema,
  empreintePerimee,
  type Commande,
  type EtatLivre,
} from "@bookforge/shared";
import { MESSAGE_BIOGRAPHIE_MANQUE, MESSAGE_TEXTE_CHANGE, centimesVersUsd } from "./commun";

export { MESSAGE_BIOGRAPHIE_MANQUE };

export const MESSAGE_INDISPONIBLE = "Cette action n'est pas encore disponible.";

export interface ContexteMoteur {
  /** L'état du livre RECALCULÉ depuis la base, pas celui de la branche de lecture. */
  etat: EtatLivre;
}

type Defaut = { id: string; action: "corriger" | "retirer" | "accepter"; raison?: string };

export type CommandeMoteur =
  | {
      commande: "approve-checkpoint";
      idCommande: string;
      livre: string;
      accord: "sommaire" | "debut" | "livre_fini";
      partie: string | null;
      decision: "continuer" | "a_revoir";
      remarque: string | null;
      defauts: Defaut[];
    }
  | {
      commande: "regenerate-chapter";
      idCommande: string;
      livre: string;
      numeroChapitre: number;
      remarque: string;
    }
  /** « Arrêter » est une pause (D-184, D-194), jamais une annulation. */
  | { commande: "pause-run"; idCommande: string; livre: string }
  | { commande: "resume-run"; idCommande: string; livre: string }
  | {
      commande: "changer-plafond";
      idCommande: string;
      livre: string;
      plafondUsd: string;
      plafondCentimes: number;
      langue: string | null;
    };

export type ResultatMoteur =
  { ok: true; commande: CommandeMoteur } | { ok: false; message: string };

const refus = (message: string): ResultatMoteur => ({ ok: false, message });

const ARRETABLE: readonly EtatLivre["etat"][] = ["en_cours", "a_toi_de_jouer", "en_panne"];
const REPRENABLE: readonly EtatLivre["etat"][] = [
  "arrete",
  "credits_epuises",
  "plafond_atteint",
  "en_panne",
];

/** Un chapitre ne se refait que sur un livre terminé ou à l'arrêt (en pause). */
const CHAPITRE_REFAISABLE: readonly EtatLivre["etat"][] = [
  "termine",
  "arrete",
  "credits_epuises",
  "plafond_atteint",
  "en_panne",
];

export function versCommandeMoteur(inconnu: unknown, contexte: ContexteMoteur): ResultatMoteur {
  const lue = commandeSchema.safeParse(inconnu);
  if (!lue.success) return refus("Cette demande est illisible.");
  const c: Commande = lue.data;
  const { etat } = contexte;

  switch (c.type) {
    case "accord":
    case "refaire_chapitre":
    case "arreter":
    case "reprendre":
    case "changer_plafond":
      break;
    default:
      return refus(MESSAGE_INDISPONIBLE);
  }
  if (c.livre !== etat.id) return refus("Cette demande ne concerne pas ce livre.");

  switch (c.type) {
    case "accord": {
      if (empreintePerimee(c, etat)) return refus(MESSAGE_TEXTE_CHANGE);
      const defauts: Defaut[] = (c.defauts ?? []).map((d) => ({
        id: d.id,
        action: d.action,
        ...(d.raison !== undefined ? { raison: d.raison } : {}),
      }));
      if (c.accord === "livre_fini" && c.decision === "continuer") {
        const decides = new Set(defauts.map((d) => d.id));
        const manquants = etat.defauts.filter(
          (d) => d.decision === "en_attente" && !decides.has(d.id),
        );
        if (manquants.length > 0) {
          return refus(
            "Des défauts n'ont pas encore de décision : corrige-les, retire-les ou accepte-les avant de continuer.",
          );
        }
      }
      return {
        ok: true,
        commande: {
          commande: "approve-checkpoint",
          idCommande: c.id,
          livre: c.livre,
          accord: c.accord,
          partie: c.partie ?? null,
          decision: c.decision,
          remarque: c.remarque ?? null,
          defauts,
        },
      };
    }
    case "refaire_chapitre": {
      if (!CHAPITRE_REFAISABLE.includes(etat.etat)) {
        return refus(
          "On ne peut pas refaire un chapitre maintenant : le livre doit être terminé ou à l'arrêt.",
        );
      }
      if (empreintePerimee(c, etat)) return refus(MESSAGE_TEXTE_CHANGE);
      return {
        ok: true,
        commande: {
          commande: "regenerate-chapter",
          idCommande: c.id,
          livre: c.livre,
          numeroChapitre: c.chapitre,
          remarque: c.remarque,
        },
      };
    }
    case "arreter": {
      if (!ARRETABLE.includes(etat.etat)) return refus("Ce livre n'est pas en cours d'écriture.");
      return { ok: true, commande: { commande: "pause-run", idCommande: c.id, livre: c.livre } };
    }
    case "reprendre": {
      if (!REPRENABLE.includes(etat.etat)) return refus("Ce livre n'a rien à reprendre.");
      return { ok: true, commande: { commande: "resume-run", idCommande: c.id, livre: c.livre } };
    }
    case "changer_plafond": {
      if (c.plafondCentimes === 0) {
        return refus("Le plafond de dépense ne peut pas être de 0 $ : choisis un montant.");
      }
      const parLangue = c.langue !== undefined && c.langue !== "fr";
      if (parLangue && !etat.langues.some((l) => l.code === c.langue)) {
        return refus("Cette langue n'est pas dans ce livre.");
      }
      const maximum = parLangue ? PLAFOND_LANGUE_MAX_CENTIMES : PLAFOND_TOTAL_MAX_CENTIMES;
      if (c.plafondCentimes > maximum) return refus(MESSAGE_PLAFOND_MAX);
      if (!parLangue) {
        // Le total change, pas les autres langues : le français garde le reste, qui doit rester > 0.
        const autres = etat.langues.reduce((s, l) => s + l.plafondCentimes, 0);
        if (c.plafondCentimes - autres <= 0) {
          return refus(
            "Ce plafond est plus petit que celui des autres langues : augmente-le ou baisse d'abord une langue.",
          );
        }
      }
      return {
        ok: true,
        commande: {
          commande: "changer-plafond",
          idCommande: c.id,
          livre: c.livre,
          plafondUsd: centimesVersUsd(c.plafondCentimes),
          plafondCentimes: c.plafondCentimes,
          langue: c.langue ?? null,
        },
      };
    }
    default:
      return refus(MESSAGE_INDISPONIBLE);
  }
}
