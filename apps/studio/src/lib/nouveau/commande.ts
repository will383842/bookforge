/**
 * LA COMMANDE « LANCER » produite par l'assistant (tâche 3.8d). Serveur : elle passe par
 * `commandeSchema`, le contrat partagé, et n'est jamais fabriquée à la main.
 *
 * Ce module n'envoie rien : l'envoi relève de `lib/source/actions.ts` (3.8b), qui n'existe
 * pas encore ici (voir `lancement.ts`).
 */
import { commandeSchema, VERSION_ETAT, type Commande } from "@bookforge/shared";
import { ecranBloquant, erreursEcran, type Brouillon, type CleEcran } from "./brouillon";
import { CLE_STYLE_MODELE } from "./registres";

export { estimerCout, resumeReponses } from "./recap";

export type CommandeLancer = Extract<Commande, { type: "lancer" }>;

export type ResultatCommande =
  { ok: true; commande: CommandeLancer } | { ok: false; ecran: CleEcran; raison: string };

const ETIQUETTES: Record<string, string> = {
  titre: "Titre",
  sousTitre: "Sous-titre",
  auteurNom: "Auteur",
  sujet: "Sujet",
  promesse: "Promesse",
  lecteur: "Lecteur",
  typeCle: "Type",
  styleCle: "Style",
  "styleModele.titre": "Livre modèle",
  "styleModele.auteur": "Auteur du livre modèle",
  histoires: "Histoires",
  axionPlace: "Axion-IA.com",
  longueur: "Longueur",
  formatPapier: "Papier",
  plafondCentimes: "Plafond",
};

export function construireCommandeLancer(b: Brouillon): ResultatCommande {
  const bloquant = ecranBloquant(b);
  if (bloquant !== null) {
    const [champ, message] = Object.entries(erreursEcran(b, bloquant))[0] ?? ["", "À corriger."];
    const etiquette = ETIQUETTES[champ.replace(/\.\d+$/, "")] ?? "Réponse";
    return { ok: false, ecran: bloquant, raison: `${etiquette} : ${message}` };
  }
  const modele = b.styleCle === CLE_STYLE_MODELE;
  const analyse = commandeSchema.safeParse({
    version: VERSION_ETAT,
    type: "lancer",
    id: b.idCommande,
    livre: b.id,
    titre: b.titre,
    sousTitre: b.sousTitre.trim() === "" ? null : b.sousTitre,
    auteur: b.auteurNom,
    sujet: b.sujet,
    lecteur: b.lecteur,
    ...(b.promesse.trim() === "" ? {} : { promesse: b.promesse }),
    typeLivre: b.typeCle,
    style: b.styleCle,
    styleModele: modele ? { titre: b.styleModele.titre, auteur: b.styleModele.auteur } : null,
    mentionAxionIa: b.axion.actif,
    placeMarque: b.axion.actif ? b.axion.place : "aucune",
    histoires: b.histoires.filter((h) => h.trim() !== ""),
    longueurVisee: b.longueur,
    formatPapier: b.formatPapier,
    paiement: b.paiement,
    plafondCentimes: b.plafondCentimes,
  });
  if (!analyse.success || analyse.data.type !== "lancer") {
    const premier = analyse.success ? undefined : analyse.error.issues[0];
    const champ = String(premier?.path[0] ?? "");
    const etiquette = ETIQUETTES[champ] ?? ETIQUETTES[`${champ}.titre`];
    return {
      ok: false,
      ecran: "recap",
      raison:
        etiquette !== undefined
          ? `${etiquette} : le moteur refuse cette réponse (${premier?.message ?? "valeur refusée"}).`
          : "Une réponse n'est pas acceptée par le moteur. Reprends les réponses une par une.",
    };
  }
  return { ok: true, commande: analyse.data };
}
