/**
 * `construireEtat` : des données brutes du moteur vers `etat.json` (tâche 3.3-a).
 * Fonction pure, validée par `etatLivreSchema` : une donnée incohérente lève une erreur
 * plutôt que de produire un fichier que la console lirait de travers.
 *
 * Argent : les dépenses arrivent en dollars (flottants issus des appels), sortent en centimes
 * ENTIERS. Le total est arrondi vers le haut (on ne sous-estime jamais). Chaque répartition
 * (étape, langue, compte) est calculée par le bas puis retombe exactement sur le total : le reste
 * va à la plus grosse ligne.
 */
import {
  COMPTES,
  ETAPES,
  MAX_COMMANDES_TRAITEES,
  etatLivreSchema,
  type EtatLivre,
  type NomEtape,
} from "@bookforge/shared";
import { sha256 } from "./commun";

const NANO = 1e9;
const NANO_PAR_CENTIME = 1e7;

export type StatutMoteur =
  | "brouillon"
  | "en_cours"
  | "attend_auteur"
  | "arrete"
  | "credits"
  | "plafond"
  | "panne"
  | "termine"
  | "ancien";

const ETAT_DEPUIS_STATUT: Record<StatutMoteur, EtatLivre["etat"]> = {
  brouillon: "brouillon",
  en_cours: "en_cours",
  attend_auteur: "a_toi_de_jouer",
  arrete: "arrete",
  credits: "credits_epuises",
  plafond: "plafond_atteint",
  panne: "en_panne",
  termine: "termine",
  ancien: "ancien",
};

const PHRASE_ETAT: Record<EtatLivre["etat"], string> = {
  brouillon: "Le questionnaire n'est pas fini.",
  en_cours: "L'équipe écrit le livre. Rien à faire.",
  a_toi_de_jouer: "Lis et réponds : le livre t'attend.",
  arrete: "Rien n'est perdu. Tu peux reprendre.",
  credits_epuises: "Les crédits sont épuisés. Le livre est sauvegardé.",
  plafond_atteint: "Le plafond de dépense est atteint. Le livre est sauvegardé.",
  en_panne: "Le livre s'est arrêté. Rien n'est perdu.",
  termine: "Le livre est terminé.",
  ancien: "Ce livre est ancien : il est gardé en lecture.",
};

type Etat = EtatLivre;

export interface DonneesEtat {
  id: string;
  titre: string;
  sousTitre: string | null;
  auteur: { nom: string; versionFiche: number };
  type: string;
  style: string;
  creeLe: string;
  misAJourLe: string;
  longueurVisee: number;
  formatPapier: string;
  statut: StatutMoteur;
  /** Facultative : sinon une phrase par défaut selon l'état. */
  phraseEtat?: string;
  derniereNouvelle: Etat["derniereNouvelle"];
  /** Une étape absente vaut « à faire ». */
  etapes: Partial<Record<NomEtape, Etat["etapes"][number]["etat"]>>;
  /** Un résultat absent ou nul vaut « non fait ». */
  controles: { nom: string; resultat?: Etat["controles"][number]["resultat"] | null }[];
  chapitres: Etat["chapitres"];
  accordAttendu: Etat["accordAttendu"];
  defauts: Etat["defauts"];
  empreinteLivre: string | null;
  depense: {
    /** Dollars, tels que le moteur les a comptés. */
    totalUsd: number;
    /** Le plafond TOTAL déjà additionné. Exclusif avec `plafondFrancaisCentimes`. */
    plafondCentimes?: number;
    /**
     * Le plafond du français (`run.maxCostUsd`) : le total publié est alors ce plafond plus celui de
     * chaque langue (valeur stockée, sinon 2 000 centimes) (D-203 §4 point 5).
     */
    plafondFrancaisCentimes?: number;
    parEtape: Partial<Record<NomEtape, number>>;
    parLangue: Record<string, number>;
    parCompte: Partial<Record<(typeof COMPTES)[number], number>>;
  };
  /** La dépense de chaque langue vient de `depense.parLangue`, pas d'ici. */
  langues: (Omit<Etat["langues"][number], "depenseCentimes" | "plafondCentimes"> & {
    plafondCentimes?: number;
  })[];
  schemas: Etat["schemas"];
  couverture: string | null;
  ficheAmazon: string | null;
  demandeImage: string | null;
  /** Empreinte donnée, ou calculée sur le contenu. Ni l'une ni l'autre : refus. */
  fichiersPublies: { nom: string; chemin: string; empreinte?: string; contenu?: Uint8Array }[];
  commandesTraitees: Etat["commandesTraitees"];
  /** Texte brut de l'erreur : JAMAIS recopié, il ne sert qu'à choisir une phrase simple. */
  cause: string | null;
}

/** Le plafond d'une langue sans valeur propre : 20 $. */
export const PLAFOND_LANGUE_PAR_DEFAUT_CENTIMES = 2000;

const nano = (usd: number): number => {
  if (!Number.isFinite(usd) || usd < 0) throw new RangeError("dépense : montant positif attendu");
  return Math.round(usd * NANO);
};

/** Une répartition qui retombe exactement sur `totalCentimes` (reste sur la plus grosse ligne). */
function repartir<K extends string>(
  nom: string,
  lignes: [K, number][],
  totalNano: number,
  totalCentimes: number,
): [K, number][] {
  if (lignes.length === 0) {
    if (totalCentimes > 0) {
      throw new Error(`La ventilation « ${nom} » est absente alors que de l'argent est dépensé.`);
    }
    return [];
  }
  const sommeNano = lignes.reduce((s, [, usd]) => s + nano(usd), 0);
  // Chaque ligne est arrondie au nano : l'écart d'arrondi possible est d'un nano par ligne.
  if (sommeNano - totalNano > lignes.length) {
    throw new Error(`La ventilation « ${nom} » dépasse le total dépensé.`);
  }
  if (totalNano - sommeNano > NANO_PAR_CENTIME) {
    throw new Error(`La ventilation « ${nom} » ne correspond pas au total dépensé.`);
  }
  const bas = lignes.map(
    ([cle, usd]) => [cle, Math.floor(nano(usd) / NANO_PAR_CENTIME)] as [K, number],
  );
  const reste = totalCentimes - bas.reduce((s, [, c]) => s + c, 0);
  if (reste < 0) throw new Error(`La ventilation « ${nom} » dépasse le total dépensé.`);
  let plus = 0;
  bas.forEach(([, c], i) => {
    if (c > (bas[plus]?.[1] ?? 0)) plus = i;
  });
  const cible = bas[plus];
  if (cible) cible[1] += reste;
  return bas;
}

/**
 * Une phrase simple pour la cause d'une panne. Le texte brut n'est jamais recopié : il peut
 * contenir un chemin, une pile d'appels ou une clé. On reconnaît une famille, on dit la phrase.
 */
export function phraseDePanne(brut: string | null | undefined): string {
  const t = (brut ?? "").toLowerCase();
  if (
    /rate.?limit|(?:status|code|http|erreur|error)\D{0,12}\b(?:429|529)\b|\b(?:429|529)\s*(?:too many|overloaded|rate)|overloaded|too many requests/.test(
      t,
    )
  ) {
    return "Le service d'écriture est saturé en ce moment. Reprends dans quelques minutes.";
  }
  if (/credit|balance|billing|quota|insufficient/.test(t)) {
    return "Les crédits du service d'écriture semblent épuisés. Vérifie-les, puis reprends.";
  }
  if (/enotfound|econn|etimedout|timeout|network|socket|fetch failed|getaddrinfo/.test(t)) {
    return "La connexion au service d'écriture a été coupée. Reprends : rien n'est perdu.";
  }
  return "Le livre s'est arrêté à cause d'un problème technique. Rien n'est perdu : tu peux reprendre.";
}

export function construireEtat(d: DonneesEtat): EtatLivre {
  const etat = ETAT_DEPUIS_STATUT[d.statut];
  const totalNano = nano(d.depense.totalUsd);
  const totalCentimes = Math.ceil(totalNano / NANO_PAR_CENTIME);

  const parEtape = repartir(
    "par étape",
    ETAPES.filter((n) => d.depense.parEtape[n] !== undefined).map(
      (n) => [n, d.depense.parEtape[n] ?? 0] as [NomEtape, number],
    ),
    totalNano,
    totalCentimes,
  );
  // `fr` est toujours présent, en tête.
  const langues = Object.entries(d.depense.parLangue).filter(([code]) => code !== "fr");
  const parLangue = repartir(
    "par langue",
    [["fr", d.depense.parLangue.fr ?? 0], ...langues],
    totalNano,
    totalCentimes,
  );
  const parCompte = repartir(
    "par compte",
    COMPTES.filter((c) => d.depense.parCompte[c] !== undefined).map(
      (c) => [c, d.depense.parCompte[c] ?? 0] as [(typeof COMPTES)[number], number],
    ),
    totalNano,
    totalCentimes,
  );
  const centimesLangue = new Map(parLangue);

  const fichiersPublies = d.fichiersPublies.map((f) => {
    const empreinte = f.empreinte ?? (f.contenu !== undefined ? sha256(f.contenu) : undefined);
    if (empreinte === undefined) {
      throw new Error(`Le fichier publié « ${f.nom} » n'a ni empreinte ni contenu.`);
    }
    return { nom: f.nom, chemin: f.chemin, empreinte };
  });

  const languesPlafonnees = d.langues.map((l) => ({
    ...l,
    plafondCentimes: l.plafondCentimes ?? PLAFOND_LANGUE_PAR_DEFAUT_CENTIMES,
  }));
  if (
    (d.depense.plafondCentimes === undefined) ===
    (d.depense.plafondFrancaisCentimes === undefined)
  ) {
    throw new Error("Le plafond est donné de deux façons ou d'aucune : une seule est permise.");
  }
  const plafondTotalCentimes =
    d.depense.plafondCentimes ??
    (d.depense.plafondFrancaisCentimes ?? 0) +
      languesPlafonnees.reduce((s, l) => s + l.plafondCentimes, 0);

  const brut = {
    version: 1 as const,
    id: d.id,
    titre: d.titre,
    sousTitre: d.sousTitre,
    auteur: d.auteur,
    type: d.type,
    style: d.style,
    creeLe: d.creeLe,
    misAJourLe: d.misAJourLe,
    longueurVisee: d.longueurVisee,
    formatPapier: d.formatPapier,
    etat,
    phraseEtat: d.phraseEtat ?? PHRASE_ETAT[etat],
    derniereNouvelle: d.derniereNouvelle,
    etapes: ETAPES.map((nom) => ({ nom, etat: d.etapes[nom] ?? ("a_faire" as const) })),
    controles: d.controles.map((c) => ({
      nom: c.nom,
      resultat: c.resultat ?? ("non_fait" as const),
    })),
    chapitres: [...d.chapitres].sort((a, b) => a.numero - b.numero),
    accordAttendu: d.accordAttendu,
    defauts: d.defauts,
    empreinteLivre: d.empreinteLivre,
    depense: {
      totalCentimes,
      plafondCentimes: plafondTotalCentimes,
      parEtape: parEtape.map(([etape, centimes]) => ({ etape, centimes })),
      parLangue: parLangue.map(([langue, centimes]) => ({ langue, centimes })),
      parCompte: parCompte.map(([compte, centimes]) => ({ compte, centimes })),
    },
    schemas: d.schemas,
    couverture: d.couverture,
    ficheAmazon: d.ficheAmazon,
    demandeImage: d.demandeImage,
    fichiersPublies,
    commandesTraitees: d.commandesTraitees.slice(-MAX_COMMANDES_TRAITEES),
    causePanne: etat === "en_panne" ? phraseDePanne(d.cause) : null,
    langues: languesPlafonnees.map((l) => ({
      ...l,
      depenseCentimes: centimesLangue.get(l.code) ?? 0,
    })),
  };
  return etatLivreSchema.parse(brut);
}
