/**
 * OÙ EN EST-ON, ET QU'EST-CE QUI RESTE (docs/14 §2, docs/06 §6).
 *
 * Le tableau de bord disait déjà ce qui était fait : une barre pondérée, des compteurs, une
 * timeline où chaque étape porte sa puce. Il ne disait nulle part CE QUI RESTE — il fallait
 * dérouler cent vingt lignes et compter les cercles vides. Devant une génération de deux
 * heures, c'est la première question qu'on se pose en rouvrant l'écran.
 *
 * Ce module est PUR : il ne connaît ni React ni Prisma, et c'est ce qui rend ses règles
 * vérifiables. Trois d'entre elles ne sont pas évidentes.
 *
 * 1. **Aucune estimation inventée.** Tant qu'aucune étape n'a été mesurée de bout en bout,
 *    le reste estimé vaut `null` et l'écran doit dire qu'il ne sait pas. Une durée affichée
 *    au premier chargement, tirée d'une moyenne théorique, serait fausse au moment précis où
 *    l'utilisateur la croit — docs/14 §3.2 exige des indicateurs HONNÊTES, pas rassurants.
 *
 * 2. **La MÉDIANE, jamais la moyenne.** Une étape peut durer quarante-cinq minutes parce
 *    qu'une pause quota l'a traversée (docs/05 §3). Sur une moyenne, cette seule étape
 *    triple l'estimation de tout ce qui reste ; la médiane l'encaisse sans broncher.
 *
 * 3. **Le coût, pas le nombre.** Les étapes du plan portent un `cost` (docs/06 §6) : écrire
 *    un chapitre n'a rien à voir avec assembler un EPUB. Compter des étapes reviendrait à
 *    dire qu'il reste « 12 étapes » quand il reste une minute de fabrication mécanique, ou
 *    trois heures de rédaction.
 */

/** Une étape telle que le plan la décrit (`RunPlan.steps`). */
export interface EtapePlanifiee {
  readonly key: string;
  readonly cost: number;
}

/** Une étape telle que la base la connaît (`StepState`). */
export interface EtatEtape {
  readonly stepKey: string;
  readonly status: string;
  readonly startedAt: Date | null;
  readonly endedAt: Date | null;
}

export interface Avancement {
  /** Étapes du plan — le dénominateur, toujours celui du plan archivé avec le run. */
  readonly total: number;
  readonly faites: number;
  readonly sautees: number;
  readonly echouees: number;
  /** Ce qui reste à exécuter : à venir + en cours. Une étape sautée n'est pas du travail. */
  readonly restantes: number;
  readonly enCours: { readonly cle: string; readonly depuisMs: number | null } | null;
  /** Les toutes prochaines étapes, dans l'ordre du plan — « ce qui vient juste après ». */
  readonly prochaines: readonly string[];
  /** Depuis le démarrage de la première étape. `null` si rien n'a encore commencé. */
  readonly ecouleMs: number | null;
  /** `null` = pas encore mesurable. JAMAIS une valeur par défaut. */
  readonly resteEstimeMs: number | null;
  /** Combien d'étapes ont servi à l'estimation — affiché, pour qu'on sache ce qu'elle vaut. */
  readonly etapesMesurees: number;
}

const PROCHAINES_MONTREES = 4;

export function resumerAvancement(
  plan: readonly EtapePlanifiee[],
  etats: readonly EtatEtape[],
  maintenant: Date,
): Avancement {
  const parCle = new Map(etats.map((etat) => [etat.stepKey, etat]));

  let faites = 0;
  let sautees = 0;
  let echouees = 0;
  let coutRestant = 0;
  let enCours: Avancement["enCours"] = null;
  const prochaines: string[] = [];

  // Durées mesurées, ramenées à UNE unité de coût : c'est ce qui rend comparable une étape
  // de rédaction et un assemblage mécanique.
  const parUniteDeCout: number[] = [];
  let premierDemarrage: number | null = null;

  for (const etape of plan) {
    const etat = parCle.get(etape.key);
    // Une étape du plan sans ligne en base n'a pas encore été touchée : elle est à venir.
    const statut = etat?.status ?? "pending";

    if (etat?.startedAt != null) {
      const debut = etat.startedAt.getTime();
      if (premierDemarrage === null || debut < premierDemarrage) premierDemarrage = debut;
    }

    if (statut === "done") {
      faites += 1;
      if (etat?.startedAt != null && etat.endedAt != null) {
        const duree = etat.endedAt.getTime() - etat.startedAt.getTime();
        // Une durée négative (horloge reculée, données bricolées) n'est pas une mesure :
        // l'inclure fausserait la médiane sans jamais lever.
        if (duree >= 0) parUniteDeCout.push(duree / Math.max(etape.cost, 0.001));
      }
      continue;
    }
    if (statut === "skipped") {
      sautees += 1;
      continue;
    }
    if (statut === "failed") {
      echouees += 1;
      continue;
    }

    // Reste « pending » et « running » : le travail qui attend.
    coutRestant += etape.cost;
    if (statut === "running") {
      enCours = {
        cle: etape.key,
        depuisMs: etat?.startedAt == null ? null : maintenant.getTime() - etat.startedAt.getTime(),
      };
    } else if (prochaines.length < PROCHAINES_MONTREES) {
      prochaines.push(etape.key);
    }
  }

  const restantes = plan.length - faites - sautees - echouees;

  return {
    total: plan.length,
    faites,
    sautees,
    echouees,
    restantes,
    enCours,
    prochaines,
    ecouleMs: premierDemarrage === null ? null : maintenant.getTime() - premierDemarrage,
    resteEstimeMs:
      parUniteDeCout.length === 0 ? null : Math.round(mediane(parUniteDeCout) * coutRestant),
    etapesMesurees: parUniteDeCout.length,
  };
}

/** La médiane — sur un nombre pair de valeurs, la moyenne des deux du milieu. */
export function mediane(valeurs: readonly number[]): number {
  if (valeurs.length === 0) return 0;
  const triees = [...valeurs].sort((a, b) => a - b);
  const milieu = Math.floor(triees.length / 2);
  if (triees.length % 2 === 1) return triees[milieu]!;
  return ((triees[milieu - 1] ?? 0) + (triees[milieu] ?? 0)) / 2;
}

/**
 * Une durée en français, arrondie à ce qu'on peut honnêtement affirmer. « 1 h 05 » et non
 * « 65,4 minutes » : la précision affichée est une promesse, et une estimation n'a pas de
 * quoi la tenir à la seconde près.
 */
export function formaterDuree(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "moins d'une minute";
  if (minutes < 60) return `${minutes} min`;
  const heures = Math.floor(minutes / 60);
  const reste = minutes % 60;
  return reste === 0 ? `${heures} h` : `${heures} h ${String(reste).padStart(2, "0")}`;
}
