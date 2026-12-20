/**
 * LOGIQUE PURE de l'onglet Langues (tâche 3.8j, CONSOLE.md §2, LANGUES.md).
 *
 * Aucun accès réseau, aucune horloge : aucun état ne « périme », une langue demandée des mois
 * plus tard se traite comme le premier jour. Le registre des langues est LU dans
 * `@bookforge/shared`, jamais recopié.
 */

import type { Commande, EtatLivre } from "@bookforge/shared";
import { LANGUES, chercherLangue, commandeSchema } from "./shared-pur";
import { formaterDollars } from "../../components/etats";

export const PLAFOND_DEFAUT_CENTIMES = 2000;
/** Garde-fou contre une faute de frappe (1 000 $ par langue). */
export const PLAFOND_MAX_CENTIMES = 100_000;
export const TITRE_MAX = 200;
export const MESSAGE_VERROU = "Disponible quand le livre français est terminé";

type Langue = EtatLivre["langues"][number];

/* ----------------------------------------------------------------- verrou */

export type Verrou = { ouvert: true } | { ouvert: false; message: string };

/**
 * L'ajout et la mise à jour demandent le français terminé (`empreinteLivre` non nulle) ET le
 * livre à l'état « terminé » : c'est la règle de la source (`compatible`, lib/source).
 */
export function verrou(etat: EtatLivre): Verrou {
  if (etat.empreinteLivre === null) return { ouvert: false, message: MESSAGE_VERROU };
  if (etat.etat !== "termine") {
    return {
      ouvert: false,
      message:
        "Le livre travaille encore : tu pourras agir ici quand il sera de nouveau à l'état « Terminé ».",
    };
  }
  return { ouvert: true };
}

/* -------------------------------------------------------------- les codes */

/** Le code du registre (alias et casse résolus) ; sinon le code en minuscules ; `null` si invalide. */
export function codeCanonique(code: string): string | null {
  const r = chercherLangue(code);
  if (r.statut === "trouvee") return r.langue.code;
  if (r.statut === "a-preparer") return r.code.toLowerCase();
  return null;
}

/* ------------------------------------------------------ langues proposées */

export interface LangueProposee {
  readonly code: string;
  readonly nom: string;
  readonly nomDansLaLangue: string;
  /** Ce qu'Amazon accepte, jamais présenté comme acquis tant que le registre dit « à confirmer ». */
  readonly supports: string;
  readonly statut: "disponible" | "deja_presente" | "pas_prete";
  readonly raison?: string;
}

function textSupports(l: (typeof LANGUES)[number]): string {
  const formats =
    l.amazon.ebook && l.amazon.broche
      ? "livre numérique et papier"
      : l.amazon.ebook
        ? "livre numérique seulement"
        : "papier seulement";
  return l.amazon.preuve.etat === "verifie" ? formats : `${formats} (à confirmer)`;
}

/**
 * Les langues du registre, sauf le français. `nonPretes` : codes que le moteur ne gère pas
 * encore ; ils restent visibles, marqués « pas encore prête », et ne se sélectionnent pas.
 */
export function languesProposees(
  etat: EtatLivre,
  nonPretes: ReadonlySet<string> = new Set(),
): LangueProposee[] {
  const presentes = new Set(etat.langues.map((l) => codeCanonique(l.code)));
  const bloquees = new Set([...nonPretes].map((c) => codeCanonique(c)));
  return LANGUES.filter((l) => l.code !== "fr").map((l) => {
    const base = {
      code: l.code,
      nom: l.nomFrancais,
      nomDansLaLangue: l.nomDansLaLangue,
      supports: textSupports(l),
    };
    if (presentes.has(l.code))
      return { ...base, statut: "deja_presente" as const, raison: "Déjà dans ce livre." };
    if (bloquees.has(l.code)) {
      return {
        ...base,
        statut: "pas_prete" as const,
        raison: "Pas encore prête : le moteur ne la gère pas.",
      };
    }
    return { ...base, statut: "disponible" as const };
  });
}

/* ------------------------------------------------------------ les dollars */

export type ResultatDollars = { ok: true; centimes: number } | { ok: false; message: string };

/** « 20 », « 12,5 », « 12.50 » → centimes entiers, sans passer par un flottant. */
export function parserDollars(texte: string): ResultatDollars {
  const t = texte.trim();
  const m = /^(\d{1,4})(?:[.,](\d{1,2}))?$/.exec(t);
  if (m === null)
    return { ok: false, message: "Écris un montant en dollars, par exemple 20 ou 12,50." };
  const centimes = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  if (centimes <= 0) return { ok: false, message: "Le plafond doit être supérieur à 0 $." };
  if (centimes > PLAFOND_MAX_CENTIMES) {
    return {
      ok: false,
      message: `Le plafond ne peut pas dépasser ${formaterDollars(PLAFOND_MAX_CENTIMES)} par langue.`,
    };
  }
  return { ok: true, centimes };
}

/* ------------------------------------------------------------ l'ajout */

export interface ChoixLangue {
  readonly code: string;
  /** « saisi » : Will écrit le titre et le valide ; « outil » : l'outil le proposera, Will le validera plus tard. */
  readonly mode: "saisi" | "outil";
  readonly titre: string;
  readonly titreValide: boolean;
  readonly plafondTexte: string;
}

export interface ErreurChoix {
  /** Code de la langue concernée, ou `""` pour une erreur d'ensemble. */
  readonly code: string;
  readonly champ: "titre" | "plafond" | "langue" | "ensemble";
  readonly message: string;
}

export type ResultatAjout =
  | { ok: true; commande: Extract<Commande, { type: "ajouter_langues" }> }
  | { ok: false; erreurs: ErreurChoix[] };

export type ResultatTotal = { ok: true; centimes: number } | { ok: false };

export function totalPlafonds(choix: readonly ChoixLangue[]): ResultatTotal {
  let total = 0;
  for (const c of choix) {
    const p = parserDollars(c.plafondTexte);
    if (!p.ok) return { ok: false };
    total += p.centimes;
  }
  return { ok: true, centimes: total };
}

export function preparerAjout(
  etat: EtatLivre,
  choix: readonly ChoixLangue[],
  id: string,
  nonPretes: ReadonlySet<string> = new Set(),
): ResultatAjout {
  const erreurs: ErreurChoix[] = [];
  const v = verrou(etat);
  if (!v.ouvert)
    return { ok: false, erreurs: [{ code: "", champ: "ensemble", message: v.message }] };
  if (choix.length === 0) {
    return {
      ok: false,
      erreurs: [{ code: "", champ: "ensemble", message: "Choisis au moins une langue." }],
    };
  }
  const presentes = new Set(etat.langues.map((l) => codeCanonique(l.code)));
  presentes.add("fr");
  const bloquees = new Set([...nonPretes].map((c) => codeCanonique(c)));
  const vues = new Set<string>();
  const langues: { code: string; titreTraduit: string | null; plafondCentimes: number }[] = [];

  for (const c of choix) {
    const reg = chercherLangue(c.code);
    if (reg.statut !== "trouvee") {
      erreurs.push({
        code: c.code,
        champ: "langue",
        message: "Cette langue n'est pas dans la liste : ses règles sont à préparer.",
      });
      continue;
    }
    const code = reg.langue.code;
    const nom = reg.langue.nomFrancais;
    if (vues.has(code)) {
      erreurs.push({ code, champ: "langue", message: `${nom} est choisie deux fois.` });
      continue;
    }
    vues.add(code);
    if (presentes.has(code)) {
      erreurs.push({ code, champ: "langue", message: `${nom} est déjà dans ce livre.` });
      continue;
    }
    if (bloquees.has(code)) {
      erreurs.push({
        code,
        champ: "langue",
        message: `${nom} : pas encore prête, le moteur ne la gère pas.`,
      });
      continue;
    }
    let titreTraduit: string | null = null;
    if (c.mode === "saisi") {
      const titre = c.titre.trim();
      if (titre === "") {
        erreurs.push({
          code,
          champ: "titre",
          message: `${nom} : écris le titre traduit, ou laisse l'outil le proposer.`,
        });
        continue;
      }
      if (titre.length > TITRE_MAX) {
        const trop = titre.length - TITRE_MAX;
        erreurs.push({
          code,
          champ: "titre",
          message: `${nom} : titre trop long, ${titre.length} caractères, ${trop} de trop (maximum ${TITRE_MAX}).`,
        });
        continue;
      }
      if (!c.titreValide) {
        erreurs.push({
          code,
          champ: "titre",
          message: `${nom} : coche « Je valide ce titre » pour continuer.`,
        });
        continue;
      }
      titreTraduit = titre;
    }
    const p = parserDollars(c.plafondTexte);
    if (!p.ok) {
      erreurs.push({ code, champ: "plafond", message: `${nom} : ${p.message}` });
      continue;
    }
    langues.push({ code, titreTraduit, plafondCentimes: p.centimes });
  }
  if (erreurs.length > 0) return { ok: false, erreurs };

  const r = commandeSchema.safeParse({
    version: 1,
    id,
    livre: etat.id,
    type: "ajouter_langues",
    langues,
  });
  if (!r.success || r.data.type !== "ajouter_langues") {
    return {
      ok: false,
      erreurs: [
        { code: "", champ: "ensemble", message: "La demande n'est pas valide : relis tes choix." },
      ],
    };
  }
  return { ok: true, commande: r.data };
}

/* ----------------------------------------------------- les lignes d'état */

export interface LigneLangue {
  readonly code: string;
  readonly nom: string;
  readonly etat: Langue["etat"];
  readonly etiquette: string;
  readonly ton: "neutre" | "accent" | "or" | "succes" | "alerte";
  readonly avancement: number;
  readonly titre: string | null;
  readonly depense: string;
  readonly plafond: string;
  readonly miseAJour?: {
    readonly prix: string;
    readonly empreinteTraduite: string;
    readonly empreinteActuelle: string;
    readonly possible: boolean;
  };
}

const ETIQUETTES: Record<Langue["etat"], { texte: string; ton: LigneLangue["ton"] }> = {
  pas_commencee: { texte: "Pas commencée", ton: "neutre" },
  en_cours: { texte: "En cours", ton: "accent" },
  a_lire: { texte: "À lire", ton: "or" },
  prete: { texte: "Prête", ton: "succes" },
  a_mettre_a_jour: { texte: "À mettre à jour", ton: "alerte" },
};

export const courte = (empreinte: string): string => empreinte.slice(0, 8);

export function ligneLangue(etat: EtatLivre, l: Langue): LigneLangue {
  const e = ETIQUETTES[l.etat];
  const base = {
    code: l.code,
    nom: l.nom,
    etat: l.etat,
    etiquette: e.texte,
    ton: e.ton,
    avancement: l.avancement,
    titre: l.titreTraduit,
    depense: formaterDollars(l.depenseCentimes),
    plafond: formaterDollars(l.plafondCentimes),
  };
  if (l.etat !== "a_mettre_a_jour") return base;
  return {
    ...base,
    miseAJour: {
      prix:
        l.estimationMiseAJourCentimes === null
          ? "non mesuré"
          : formaterDollars(l.estimationMiseAJourCentimes),
      empreinteTraduite:
        l.empreinteFrancaisTraduit === null ? "non mesuré" : courte(l.empreinteFrancaisTraduit),
      empreinteActuelle: etat.empreinteLivre === null ? "non mesuré" : courte(etat.empreinteLivre),
      possible: verrou(etat).ouvert,
    },
  };
}

export type ResultatMiseAJour =
  | { ok: true; commande: Extract<Commande, { type: "mettre_langue_a_jour" }> }
  | { ok: false; message: string };

/** La commande porte l'empreinte du français affichée à l'écran (règle 8). */
export function preparerMiseAJour(etat: EtatLivre, code: string, id: string): ResultatMiseAJour {
  const v = verrou(etat);
  if (!v.ouvert) return { ok: false, message: v.message };
  const l = etat.langues.find((x) => x.code === code);
  if (l === undefined || l.etat !== "a_mettre_a_jour" || etat.empreinteLivre === null) {
    return { ok: false, message: "Cette langue n'est pas à mettre à jour." };
  }
  const r = commandeSchema.safeParse({
    version: 1,
    id,
    livre: etat.id,
    type: "mettre_langue_a_jour",
    langue: l.code,
    empreinte: etat.empreinteLivre,
  });
  if (!r.success || r.data.type !== "mettre_langue_a_jour")
    return { ok: false, message: "La demande n'est pas valide." };
  return { ok: true, commande: r.data };
}
