/**
 * Logique pure de l'onglet Schémas (tâche 3.8g) : fiches affichables et commande « À refaire ».
 */
import { commandeSchema, VERSION_ETAT, type Commande, type EtatLivre } from "@bookforge/shared";

export const MESSAGE_SCHEMA_NON_PRET =
  "Ce schéma n'est pas prêt : tu pourras demander à le refaire quand il sera fait.";
const REMARQUE_MAX = 5000;

export interface FicheSchema {
  readonly id: string;
  readonly nom: string;
  readonly etat: EtatLivre["schemas"][number]["etat"];
  readonly libelle: string;
  /** Une image existe à montrer (schéma prêt ou déjà à refaire). */
  readonly aImage: boolean;
  /** Le bouton « À refaire » : seulement pour un schéma prêt lu avec son empreinte. */
  readonly peutRefaire: boolean;
  /** Une demande de refaire a déjà été prise en compte par le moteur. */
  readonly demandeEnCours: boolean;
  readonly empreinte: string | null;
}

const LIBELLES = {
  en_preparation: "En préparation",
  pret: "Prêt",
  a_refaire: "À refaire",
} as const;

export function fichesSchemas(etat: EtatLivre): FicheSchema[] {
  return etat.schemas.map((s) => ({
    id: s.id,
    nom: s.nom,
    etat: s.etat,
    libelle: LIBELLES[s.etat],
    aImage: s.etat !== "en_preparation",
    peutRefaire: s.etat === "pret" && s.empreinte !== null,
    demandeEnCours: s.etat === "a_refaire",
    empreinte: s.empreinte,
  }));
}

export type ResultatCommande = { ok: true; commande: Commande } | { ok: false; raison: string };

/** La remarque est gardée au caractère près, sauf les blancs aux extrémités. */
export function commandeRefaire(
  etat: EtatLivre,
  schemaId: string,
  remarque: string,
  idCommande: string,
): ResultatCommande {
  const fiche = fichesSchemas(etat).find((f) => f.id === schemaId);
  if (fiche === undefined) return { ok: false, raison: "Ce schéma n'existe plus dans le livre." };
  if (!fiche.peutRefaire || fiche.empreinte === null) {
    return { ok: false, raison: MESSAGE_SCHEMA_NON_PRET };
  }
  const texte = remarque.trim();
  if (texte === "") {
    return { ok: false, raison: "Écris une remarque : dis ce qui ne va pas dans ce schéma." };
  }
  if (texte.length > REMARQUE_MAX) {
    return {
      ok: false,
      raison: `Remarque trop longue : ${texte.length - REMARQUE_MAX} caractères de trop (maximum ${REMARQUE_MAX}).`,
    };
  }
  const r = commandeSchema.safeParse({
    version: VERSION_ETAT,
    id: idCommande,
    livre: etat.id,
    type: "refaire_schema",
    schema: schemaId,
    remarque: texte,
    empreinte: fiche.empreinte,
  });
  if (!r.success) return { ok: false, raison: "La demande n'est pas valide : recharge la page." };
  return { ok: true, commande: r.data };
}

/** Le texte du refus de la source quand le texte lu n'est plus le bon (`lib/source/commandes.ts`). */
export function estEmpreintePerimee(raison: string): boolean {
  return /a changé depuis ta lecture/.test(raison);
}
