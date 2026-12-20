/** Lecture sûre de `etat.json` et contrôle de fraîcheur des commandes (tâche 3.8a). */
import { commandeSchema, type Commande } from "./commandes";
import { VERSION_ETAT, etatLivreSchema, type EtatLivre } from "./etat";

export type ResultatLecture =
  | { statut: "valide"; etat: EtatLivre }
  | { statut: "version_inconnue"; version: unknown }
  | { statut: "invalide"; erreurs: string[] };

/** Ne lève jamais d'exception, quelle que soit l'entrée. */
export function lireEtat(inconnu: unknown): ResultatLecture {
  try {
    if (typeof inconnu !== "object" || inconnu === null || Array.isArray(inconnu)) {
      return { statut: "invalide", erreurs: ["l'état doit être un objet"] };
    }
    const version = (inconnu as Record<string, unknown>).version;
    if (typeof version === "number" && Number.isInteger(version) && version !== VERSION_ETAT) {
      return { statut: "version_inconnue", version };
    }
    const r = etatLivreSchema.safeParse(inconnu);
    if (r.success) return { statut: "valide", etat: r.data };
    return {
      statut: "invalide",
      erreurs: r.error.issues
        .slice(0, 20)
        .map((i) => `${i.path.join(".") || "(racine)"} : ${i.message}`),
    };
  } catch {
    return { statut: "invalide", erreurs: ["état illisible"] };
  }
}

/** Lit un texte JSON sans jamais lever. */
export function lireEtatJson(texte: string): ResultatLecture {
  try {
    return lireEtat(JSON.parse(texte) as unknown);
  } catch {
    return { statut: "invalide", erreurs: ["JSON illisible"] };
  }
}

/** Valide une commande ; `null` si elle est invalide. Ne lève jamais. */
export function lireCommande(inconnu: unknown): Commande | null {
  try {
    const r = commandeSchema.safeParse(inconnu);
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** Raison (en français) pour laquelle « mettre une langue à jour » est refusée, sinon `null`. */
export function raisonRefusMiseAJourLangue(
  commande: Extract<Commande, { type: "mettre_langue_a_jour" }>,
  etat: EtatLivre,
): string | null {
  const l = etat.langues.find((x) => x.code === commande.langue);
  if (l === undefined) return "Cette langue n'existe pas pour ce livre.";
  if (l.etat === "en_cours") return "Cette langue est en cours de traduction : attends la fin.";
  if (
    l.etat === "pas_commencee" ||
    l.empreinteFrancaisTraduit === null ||
    etat.empreinteLivre === null
  )
    return "Cette langue n'est pas commencée.";
  if (etat.empreinteLivre !== commande.empreinte) return "Le français a changé, relis-le.";
  if (l.empreinteFrancaisTraduit === etat.empreinteLivre)
    return "Cette langue est déjà à jour avec le français actuel.";
  return null;
}

/**
 * Vrai si la commande répond à un texte qui n'est plus le texte actuel du livre.
 * Prudence : cible introuvable ou déjà décidée = périmée.
 */
export function empreintePerimee(commande: Commande, etat: EtatLivre): boolean {
  switch (commande.type) {
    case "accord": {
      const a = etat.accordAttendu;
      if (a === null || a.accord !== commande.accord) return true;
      if (commande.partie !== undefined) {
        const partie = a.parties.find((p) => p.cle === commande.partie);
        if (partie === undefined || partie.empreinte !== commande.empreinte) return true;
      } else if (a.empreinte !== commande.empreinte) {
        return true;
      }
      // Un défaut absent ou déjà décidé rend la réponse périmée.
      return (commande.defauts ?? []).some((d) => {
        const connu = etat.defauts.find((x) => x.id === d.id);
        return connu === undefined || connu.decision !== "en_attente";
      });
    }
    case "refaire_chapitre":
    case "commenter":
    case "remplacer_phrase": {
      const c = etat.chapitres.find((x) => x.numero === commande.chapitre);
      return c === undefined || c.empreinte === null || c.empreinte !== commande.empreinte;
    }
    case "mettre_langue_a_jour":
      return raisonRefusMiseAJourLangue(commande, etat) !== null;
    case "refaire_schema": {
      const s = etat.schemas.find((x) => x.id === commande.schema);
      return s === undefined || s.empreinte === null || s.empreinte !== commande.empreinte;
    }
    case "deposer_image_couverture":
    case "choisir_titre_par_outil": {
      const a = etat.attenteCouverture ?? null;
      return a === null || a.empreinteDemande !== commande.empreinteDemande;
    }
    default:
      return false;
  }
}
