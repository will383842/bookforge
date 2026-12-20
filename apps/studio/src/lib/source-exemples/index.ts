/**
 * LA SOURCE D'EXEMPLES (3.8e, cadre commun points 4 et 5).
 *
 * Une `SourceLivres` factice, construite sur les exemples partagés
 * (`packages/shared/src/console/exemples`). Elle sert aux tests et aux captures : aucun
 * réseau, aucun jeton, aucune écriture sur le disque. Une seule source factice pour toute la
 * console : les autres tâches l'importent, elles n'en créent pas une seconde.
 *
 * Elle choisit par `BOOKFORGE_CONSOLE_SOURCE=exemples`, et REFUSE de servir en production
 * sauf si `BOOKFORGE_E2E=1` : une console de production ne doit jamais montrer des livres
 * inventés à la place des vrais.
 *
 * Ce module n'importe pas `server-only`, pour rester testable seul ; il n'a de toute façon
 * aucun secret à protéger.
 */
import { empreintePerimee, lireCommande, type Commande, type EtatLivre } from "@bookforge/shared";
// Les exemples ne sont pas réexportés par `@bookforge/shared` (zone single-writer) : import relatif.
import { EXEMPLES } from "../../../../../packages/shared/src/console/exemples";
import type { RefContenu, Resultat, ResultatEnvoi, SourceLivres } from "../source/types";
import { texteDeCible } from "./textes";

export { texteFictif } from "./textes";

/** Plafond au-dessus duquel le moteur factice refuse un changement : sert à montrer un refus. */
export const PLAFOND_MAXIMAL_FACTICE_CENTIMES = 50_000;

export interface OptionsSourceExemples {
  livres?: readonly EtatLivre[];
  /**
   * Livres dont le texte « change » entre la lecture et le premier envoi : le moteur factice
   * refuse alors la réponse (empreinte périmée), puis sert la nouvelle version. Sert à prouver
   * que l'écran refuse une empreinte périmée et garde le texte saisi.
   */
  changeAuPremierEnvoi?: readonly string[];
  /**
   * Livres dont le moteur refuse une commande APRÈS coup : l'envoi est accepté, la trace de
   * refus n'apparaît dans `commandesTraitees` qu'à la deuxième lecture. Prouve que l'écran
   * suit la commande jusqu'à son issue au lieu de s'arrêter à « envoyée ».
   */
  refusTardif?: readonly string[];
  /**
   * Langues que le moteur factice refuse APRÈS coup : une demande d'ajout qui en contient une
   * est envoyée, puis refusée avec sa raison. Les autres langues passent.
   */
  languesRefuseesTardivement?: readonly string[];
  /** Livres servis « depuis le cache » (hors ligne, donnée ancienne), pour prouver les gestes désactivés. */
  livresDuCache?: readonly string[];
  /** Livres dont la lecture échoue : la liste les signale, les autres restent. */
  illisibles?: readonly { id: string; titre?: string }[];
  maintenant?: () => Date;
}

/** La source factice, plus ce qui sert aux tests (jamais appelé par un écran). */
export interface SourceExemples extends SourceLivres {
  /** Livres que la lecture n'a pas pu lire (carte d'erreur). */
  listerIllisibles(): readonly { id: string; titre?: string }[];
  /** Les commandes acceptées, dans l'ordre. */
  commandesRecues(): readonly Commande[];
}

const REFUS_PERIME = "Le texte a changé depuis ta lecture : relis-le puis recommence.";

/** Mêmes règles que la vraie source (états compatibles), pour que les écrans soient éprouvés. */
function incompatible(c: Commande, etat: EtatLivre): string | null {
  const g = etat.etat;
  switch (c.type) {
    case "accord":
      return g === "a_toi_de_jouer" ? null : "Le livre n'attend aucun accord pour le moment.";
    case "arreter":
      return g === "en_cours" || g === "a_toi_de_jouer" ? null : "Le livre n'est pas en cours.";
    case "reprendre":
      return ["arrete", "credits_epuises", "plafond_atteint", "en_panne"].includes(g)
        ? null
        : "Le livre n'est pas arrêté.";
    case "ajouter_langues":
    case "mettre_langue_a_jour":
    case "declarer_publication":
      return g === "termine" ? null : "Le livre français n'est pas terminé.";
    default:
      return g === "ancien" || g === "brouillon"
        ? "Le livre n'est dans aucun état qui accepte cette demande."
        : null;
  }
}

export function creerSourceExemples(options: OptionsSourceExemples = {}): SourceExemples {
  const livres = options.livres ?? EXEMPLES;
  const changeants = new Set(options.changeAuPremierEnvoi ?? []);
  /** Versions « courantes » : celles qui ont changé remplacent l'exemple d'origine. */
  const courants = new Map<string, EtatLivre>();
  const illisibles = options.illisibles ?? [];
  const maintenant = options.maintenant ?? (() => new Date());
  const recues: Commande[] = [];
  const identifiants = new Map<string, number>();
  const tardifs = new Set(options.refusTardif ?? []);
  const duCache = new Set(options.livresDuCache ?? []);
  const languesRefusees = new Set(options.languesRefuseesTardivement ?? []);
  /** Commandes envoyées dont la trace n'est pas encore écrite dans l'état du livre. */
  const enAttente: { livre: string; id: string; refus: boolean; lecturesRestantes: number }[] = [];

  const ok = <T>(valeur: T): Resultat<T> => ({
    ok: true,
    valeur,
    lueLe: maintenant().toISOString(),
    depuisCache: false,
  });
  const introuvable = <T>(): Resultat<T> => ({
    ok: false,
    code: "introuvable",
    message: "Introuvable sur GitHub.",
  });
  const trouver = (id: string): EtatLivre | undefined =>
    courants.get(id) ?? livres.find((l) => l.id === id);
  /** Écrit les traces arrivées à échéance (chaque lecture du livre rapproche l'échéance). */
  const traiterEnAttente = (livre: string): void => {
    for (let i = 0; i < enAttente.length; i++) {
      const c = enAttente[i]!;
      if (c.livre !== livre) continue;
      if (c.lecturesRestantes > 0) {
        c.lecturesRestantes -= 1;
        continue;
      }
      enAttente.splice(i--, 1);
      const e = trouver(livre);
      if (e === undefined) continue;
      const trace = c.refus
        ? {
            id: c.id,
            resultat: "refusee" as const,
            raison: "Le moteur n'a pas pu prendre cette demande en compte pour ce livre.",
            le: maintenant().toISOString(),
          }
        : {
            id: c.id,
            resultat: "acceptee" as const,
            raison: null,
            le: maintenant().toISOString(),
          };
      courants.set(livre, { ...e, commandesTraitees: [...e.commandesTraitees, trace] });
    }
  };
  /** Le texte a changé : toutes les empreintes de l'accord attendu sont remplacées. */
  const changerTexte = (e: EtatLivre): EtatLivre => {
    const a = e.accordAttendu;
    if (a === null) return e;
    const neuve = (x: string): string => (x[0] === "7" ? "8" : "7").repeat(64);
    return {
      ...e,
      accordAttendu: {
        ...a,
        empreinte: neuve(a.empreinte),
        parties: a.parties.map((p) => ({ ...p, empreinte: neuve(p.empreinte) })),
      },
    };
  };

  return {
    async listerLivres() {
      return ok(livres.map((l) => trouver(l.id) ?? l));
    },
    async lireLivre(livre) {
      if (illisibles.some((i) => i.id === livre)) {
        return {
          ok: false,
          code: "reponse_invalide",
          message: "Réponse de GitHub illisible ou inattendue.",
        };
      }
      traiterEnAttente(livre);
      const e = trouver(livre);
      if (e === undefined) return introuvable();
      return duCache.has(livre)
        ? { ok: true, valeur: e, lueLe: DATE_CACHE, depuisCache: true, alerte: "hors_ligne" }
        : ok(e);
    },
    async lireTexte(livre, ref: RefContenu) {
      const e = trouver(livre);
      if (e === undefined) return introuvable();
      const t = texteDeCible(e, ref.nature, ref.cle);
      return t === null ? introuvable() : ok(t);
    },
    async ouvrirFichier() {
      return introuvable();
    },
    async envoyer(brut: unknown): Promise<ResultatEnvoi> {
      const commande = lireCommande(brut);
      if (commande === null) return { statut: "refusee", raison: "Commande invalide." };
      if (commande.type === "changer_reglages") {
        return { statut: "refusee", raison: "Les réglages ne passent pas par GitHub." };
      }
      const dejaVue = identifiants.get(commande.id);
      if (dejaVue !== undefined)
        return { statut: "deja_envoyee", id: commande.id, passage: dejaVue };

      if (commande.type === "lancer") {
        if (trouver(commande.livre) !== undefined) {
          return { statut: "refusee", raison: "Ce livre existe déjà : lancement refusé." };
        }
      } else {
        let etat = trouver(commande.livre);
        if (etat === undefined) return { statut: "refusee", raison: "Livre introuvable." };
        if (changeants.delete(commande.livre)) {
          etat = changerTexte(etat);
          courants.set(commande.livre, etat);
        }
        if (empreintePerimee(commande, etat)) return { statut: "refusee", raison: REFUS_PERIME };
        const raison = incompatible(commande, etat);
        if (raison !== null) return { statut: "refusee", raison };
        if (
          commande.type === "changer_plafond" &&
          commande.plafondCentimes > PLAFOND_MAXIMAL_FACTICE_CENTIMES
        ) {
          return { statut: "refusee", raison: "Le moteur refuse un plafond au-dessus de 500 $." };
        }
      }
      recues.push(commande);
      const passage = recues.length;
      identifiants.set(commande.id, passage);
      if (commande.type !== "lancer") {
        const refus =
          tardifs.has(commande.livre) ||
          (commande.type === "ajouter_langues" &&
            commande.langues.some((l) => languesRefusees.has(l.code)));
        enAttente.push({
          livre: commande.livre,
          id: commande.id,
          refus,
          lecturesRestantes: refus ? 1 : 0,
        });
      }
      return { statut: "envoyee", id: commande.id, passage };
    },
    async verifierEnvoi(id: string): Promise<ResultatEnvoi> {
      const passage = identifiants.get(id);
      return passage === undefined
        ? { statut: "refusee", raison: "Commande inconnue." }
        : { statut: "envoyee", id, passage };
    },
    async renvoyer(brut: unknown): Promise<ResultatEnvoi> {
      // La source factice ne perd jamais un envoi : un renvoi reconnaît l'identifiant, ou envoie.
      return this.envoyer(brut);
    },
    async testerConnexion() {
      return ok({ expireLe: null });
    },
    listerIllisibles: () => illisibles,
    commandesRecues: () => recues,
  };
}

export type ChoixSource = "github" | "exemples";

/**
 * Quelle source servir ? Pure : l'environnement est passé en argument.
 * `exemples` en production sans `BOOKFORGE_E2E=1` : erreur franche, jamais un repli silencieux.
 */
export function choisirSource(env: Record<string, string | undefined>): ChoixSource {
  if (env.BOOKFORGE_CONSOLE_SOURCE !== "exemples") return "github";
  if (env.NODE_ENV === "production" && env.BOOKFORGE_E2E !== "1") {
    throw new Error("La source d'exemples est refusée en production.");
  }
  return "exemples";
}

/** Date de la lecture gardée des livres « du cache ». */
const DATE_CACHE = "2026-12-01T08:00:00.000Z";
export const ID_LIVRE_DU_CACHE = "ex-credits-epuises";
export const ID_LIVRE_ILLISIBLE = "ex-illisible";
/** Livre dont le moteur refuse APRÈS coup une commande envoyée (preuve du suivi jusqu'à l'issue). */
export const ID_LIVRE_REFUS_TARDIF = "ex-plafond-atteint";
/** Langue que le moteur factice refuse après coup (essais de l'onglet Langues). */
export const LANGUE_REFUSEE_PAR_LE_MOTEUR = "nl";
export const ID_LIVRE_PERIME = "ex-accord-perime";

/**
 * Les livres de la console en test : les exemples partagés, plus un livre dont le texte change
 * au premier envoi (`ID_LIVRE_PERIME`). Le livre illisible est à part (`illisibles`).
 */
export function livresDeTest(): EtatLivre[] {
  const debut = EXEMPLES.find((e) => e.id === "ex-accord-debut");
  return debut === undefined
    ? [...EXEMPLES]
    : [...EXEMPLES, { ...debut, id: ID_LIVRE_PERIME, titre: "Écrire sans se disperser" }];
}

export function creerSourceDeTest(): SourceExemples {
  return creerSourceExemples({
    livres: livresDeTest(),
    illisibles: [{ id: ID_LIVRE_ILLISIBLE, titre: "Un livre dont le fichier est abîmé" }],
    changeAuPremierEnvoi: [ID_LIVRE_PERIME],
    refusTardif: [ID_LIVRE_REFUS_TARDIF],
    livresDuCache: [ID_LIVRE_DU_CACHE],
    languesRefuseesTardivement: [LANGUE_REFUSEE_PAR_LE_MOTEUR],
  });
}
