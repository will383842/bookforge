/**
 * LE MENU « METTRE À JOUR » — sa table de vérité et sa validation de périmètre
 * (docs/15 §1).
 *
 * Module PUR, sans `server-only` : c'est la leçon du lot 8 (D-032 §3, reviews/lot-8.md).
 * Toute la logique de DÉCISION du Studio vivait dans des composants et n'avait aucun test ;
 * quatre défauts de calcul y logeaient. Ici, la décision porte sur le QUOTA — un périmètre
 * mal validé lance un run complet là où l'utilisateur demandait un chapitre — donc elle est
 * testée avant d'être branchée (CLAUDE.md, TDD sur les zones quota).
 *
 * Ce que ce module NE fait pas : il ne construit pas le plan. C'est
 * `buildUpdateRunPlan` (packages/shared/src/pipeline/plan-partiel.ts) qui le fait, côté
 * worker. Ce module est son garde-barrière : il refuse ici, en français, ce que le
 * constructeur de plan refuserait là-bas en `BookForgeError` — c'est-à-dire trop tard, une
 * fois la commande posée et l'utilisateur reparti.
 */

import { UPDATE_RUN_KINDS, runScopeSchema, type RunKind, type RunScope } from "@bookforge/shared";

/** Les sept types de mise à jour : `RunKind` privé de `full` (docs/15 §1). */
export type KindMiseAJour = Exclude<RunKind, "full">;

/** Ce que le type de run demande de désigner avant de partir. */
export type SaisiePerimetre = "chapitres" | "figures" | "langues" | "artefacts" | "aucune";

export interface TypeDeMiseAJour {
  kind: KindMiseAJour;
  libelle: string;
  /** Ce qui tourne — colonne 2 de docs/15 §1. */
  ceQuiTourne: string;
  /** Cas d'usage — colonne 3 de docs/15 §1. */
  casDusage: string;
  /** CE QUE ÇA COÛTE, dit avant le clic : c'est du quota Claude Max, il est fini. */
  cout: string;
  /** CE QUE ÇA NE FAIT PAS : la moitié des mauvaises surprises tient dans cette phrase. */
  neFaitPas: string;
  saisie: SaisiePerimetre;
  /**
   * Ce type appelle-t-il le modèle ? `refabricate` est le seul à ne pas le faire
   * (« 2 minutes, zéro LLM », docs/15 §1), et cette distinction commande le motif
   * obligatoire : on n'engage pas du quota sans dire pourquoi.
   */
  couteDuQuota: boolean;
}

/**
 * LA TABLE DE docs/15 §1, mot pour mot dans ses deux premières colonnes, augmentée du coût
 * et du refus. Les phrases de coût ne sont pas des estimations d'écran : elles reprennent
 * les promesses chiffrées du dossier (docs/15 §2, « un chapitre sur douze ne coûte qu'un
 * douzième du quota ») et la topologie réelle du plan partiel.
 */
export const TYPES_DE_MISE_A_JOUR: readonly TypeDeMiseAJour[] = [
  {
    kind: "update-chapter",
    libelle: "Mettre à jour un ou plusieurs chapitres",
    ceQuiTourne:
      "Réécriture ciblée des chapitres choisis, jugements du Tribunal sur le diff, passes globales allégées, puis re-fabrication.",
    casDusage: "Corriger, moderniser ou enrichir un chapitre.",
    cout: "Proportionnel au nombre de chapitres désignés — mesuré à environ 6 % du quota d'un livre pour un chapitre sur huit (docs/15 §2). Les chapitres voisins ne sont pas réécrits : c'est l'harmonisation globale qui rattrape la continuité.",
    neFaitPas:
      "Ne retraduit pas : lancez « Resynchroniser la traduction » ensuite — sinon l'édition sort avec le nouveau chapitre en français et l'ancien en anglais. Ne refait ni la recherche, ni la bible, ni les chapitres que vous n'avez pas cochés, ni les visuels.",
    saisie: "chapitres",
    couteDuQuota: true,
  },
  {
    kind: "update-visuals",
    libelle: "Rafraîchir des visuels",
    ceQuiTourne: "Régénération des visuels, contrôle du Juge Visuels (J11), puis re-fabrication.",
    casDusage: "Rafraîchir des schémas ou des graphiques.",
    cout: "Proportionnel au nombre de figures cochées : mesuré à environ 1,5 % du quota d'un livre pour UNE figure sur vingt et une, contre 7,5 % si vous les rafraîchissez toutes. Seules les figures désignées sont reconçues et rendues ; le contrôle du Juge Visuels passe ensuite sur l'ensemble, car une image remplacée sans être regardée part en fabrication telle quelle.",
    neFaitPas:
      "Ne touche pas au texte. Ne retraduit pas. Ne reconçoit aucune figure que vous n'avez pas cochée.",
    saisie: "figures",
    couteDuQuota: true,
  },
  {
    kind: "retest-artifacts",
    libelle: "Re-tester les artefacts",
    ceQuiTourne:
      "Banc d'essai complet, rapport « ce qui a vieilli », puis réécriture des artefacts qui ont échoué.",
    casDusage: "Livres de prompts, de skills ou d'automatisations : les artefacts se périment.",
    cout: "Un passage de banc d'essai sur les artefacts du livre, puis la re-fabrication. La réécriture des artefacts recalés n'est PAS automatisée (D-026 §8) : le banc les nomme, la réécriture reste votre geste.",
    neFaitPas:
      "Ne réécrit rien tant qu'un test ne l'exige. Ne touche pas aux chapitres qui ne portent pas d'artefact.",
    saisie: "artefacts",
    couteDuQuota: true,
  },
  {
    kind: "refresh-facts",
    libelle: "Rafraîchir les faits",
    ceQuiTourne:
      "Re-vérification web des faits datés, liste des faits périmés, puis réécritures ciblées.",
    casDusage: "Chiffres et actualité.",
    cout: "Environ 3 % du quota d'un livre pour la vérification seule, environ 10 % avec un chapitre réécrit : le manuscrit complet est repassé contre la base de faits, puis seuls les chapitres portant un fait périmé sont réécrits. ⚠ La relecture WEB des sources datées n'existe pas dans le pipeline : ce run compare le livre à la base de faits telle qu'elle a été constituée, il ne va pas voir si la source a changé depuis. Il faudrait pour cela une étape de re-vérification des `Fact` datés, qui reste à écrire (dette D-033/D-034).",
    neFaitPas:
      "Ne remplace pas votre validation des faits critiques : elle reste humaine (N.1). Ne refait ni la recherche initiale, ni la bible, ni les visuels. Ne retraduit pas : lancez « Resynchroniser la traduction » ensuite.",
    saisie: "aucune",
    couteDuQuota: true,
  },
  {
    kind: "translate-sync",
    libelle: "Resynchroniser la traduction",
    ceQuiTourne: "Retraduction des seuls chapitres français modifiés (docs/12 §2).",
    casDusage: "Après toute mise à jour française.",
    cout: "Le plan retraduit les seuls chapitres que le run nomme — environ 2,5 % du quota d'un livre pour un chapitre sur huit, contre 10 % pour la langue entière. Depuis ce menu, aucun chapitre n'est désigné : c'est donc une resynchronisation COMPLÈTE de la langue visée que vous lancez. Le ciblage sert au run enchaîné après une mise à jour française, qui sait, lui, quels chapitres ont bougé.",
    neFaitPas:
      "Ne touche pas au texte français. Ne refait pas la bible de traduction : le glossaire figé est ce qui donne au livre anglais son unité d'un bout à l'autre. Ne crée pas une langue que le livre n'a pas déjà au plan.",
    saisie: "langues",
    couteDuQuota: true,
  },
  {
    kind: "refabricate",
    libelle: "Re-fabriquer les fichiers",
    ceQuiTourne: "Fabrication seule : EPUB, PDF intérieur, couverture, kit KDP, paquet web.",
    casDusage: "Couverture changée, thème modifié, correction typographique faite à la main.",
    cout: "Deux minutes, ZÉRO appel au modèle (docs/15 §1). Aucun quota consommé.",
    neFaitPas:
      "N'écrit pas une ligne, ne juge rien, ne régénère aucun visuel. Si le texte doit changer, ce n'est pas ce run-là.",
    saisie: "aucune",
    couteDuQuota: false,
  },
  {
    kind: "new-edition-full",
    libelle: "Nouvelle édition complète",
    ceQuiTourne: "Re-run complet du pipeline avec les gabarits de prompts actuels.",
    casDusage: "Seconde édition majeure.",
    cout: "Le prix d'un livre entier : plusieurs fenêtres de quota. Rien n'est retiré du plan — une seconde édition amputée n'est pas une seconde édition.",
    neFaitPas:
      "Ne conserve pas les textes existants : ils sont réécrits. L'édition précédente n'est pas supprimée, elle passe « remplacée » (docs/15 §2).",
    saisie: "aucune",
    couteDuQuota: true,
  },
];

/** Le type de mise à jour portant cette clé, ou `undefined` si la clé est inconnue. */
export function typeDeMiseAJour(kind: string): TypeDeMiseAJour | undefined {
  return TYPES_DE_MISE_A_JOUR.find((type) => type.kind === kind);
}

/** Ce que le livre offre réellement à désigner — lu en base, jamais supposé. */
export interface PerimetreDisponible {
  chapitres: readonly { position: number; titre: string }[];
  figures: readonly { figKey: string; type: string }[];
  /** Langues traduites du livre, « fr » EXCLU : on ne resynchronise pas la source. */
  langues: readonly string[];
  artefacts: readonly { id: string; titre: string }[];
}

/** Ce que le formulaire a envoyé, tel quel — des chaînes, comme toute valeur postée. */
export interface SaisieMiseAJour {
  kind: string;
  chapitres: readonly string[];
  figures: readonly string[];
  langues: readonly string[];
  artefacts: readonly string[];
  motif: string;
}

export type AnalysePerimetre =
  { ok: true; kind: KindMiseAJour; scope: Partial<RunScope> } | { ok: false; erreur: string };

/** Longueur minimale d'un motif : une phrase, pas un caractère de complaisance. */
const MOTIF_MINIMUM = 10;
const MOTIF_MAXIMUM = 4_000;

/**
 * Valide un périmètre de mise à jour et rend la charge `scope` que la commande portera.
 *
 * Trois familles de refus, et chacune évite une dépense réelle :
 *
 * 1. **Périmètre vide là où il est obligatoire.** `buildUpdateRunPlan` lève déjà sur ce
 *    cas — « une mise à jour de chapitre doit nommer au moins un chapitre » — mais il lève
 *    dans le worker, après que la commande a été posée et que l'utilisateur est parti. Le
 *    refus doit se voir à l'écran, avant.
 * 2. **Périmètre qui ne correspond à rien du livre.** Une position ou une figure vient
 *    d'une case à cocher : c'est une valeur postée, pas une vérité. En forger une ferait
 *    partir un run sur un chapitre qui n'existe pas, ou qui appartient à un autre livre.
 * 3. **Motif absent sur un run qui appelle le modèle.** Même raison que la réécriture
 *    ciblée du manuscrit : lancer sans dire pourquoi, c'est payer un tirage au sort sur le
 *    quota — et le motif finit dans le changelog de l'édition (docs/15 §2).
 */
export function analyserPerimetre(
  saisie: SaisieMiseAJour,
  disponible: PerimetreDisponible,
): AnalysePerimetre {
  const type = typeDeMiseAJour(saisie.kind);
  if (type === undefined) {
    return {
      ok: false,
      erreur: `« ${saisie.kind} » n'est pas un type de mise à jour connu.`,
    };
  }

  const motif = saisie.motif.trim();
  if (type.couteDuQuota && motif.length < MOTIF_MINIMUM) {
    return {
      ok: false,
      erreur: "Dites ce que cette mise à jour doit changer — au moins une phrase.",
    };
  }
  if (motif.length > MOTIF_MAXIMUM) {
    return { ok: false, erreur: "Le motif est trop long : allez à l'essentiel." };
  }

  /**
   * Le périmètre est assemblé en BRUT, puis passé au schéma partagé. Le typer au fur et à
   * mesure obligerait à recopier ici les types du contrat (les langues sont une énumération,
   * pas des chaînes) — et un type recopié diverge. C'est zod qui décide de la forme finale,
   * une seule fois, à la sortie.
   */
  const scope: Record<string, unknown> = {};
  if (motif !== "") scope.reason = motif;

  switch (type.saisie) {
    case "chapitres": {
      const positions: number[] = [];
      for (const brut of saisie.chapitres) {
        const position = Number(brut);
        // `Number("")` vaut 0 et `Number("2 ")` vaut 2 : sans ce contrôle, une case vide
        // désignerait la position 0 et un run partirait sur une pièce que personne n'a
        // cochée.
        if (!Number.isInteger(position) || brut.trim() === "") {
          return { ok: false, erreur: `« ${brut} » n'est pas un numéro de chapitre.` };
        }
        if (!disponible.chapitres.some((chapitre) => chapitre.position === position)) {
          return {
            ok: false,
            erreur: `La pièce n° ${position} n'appartient pas à ce livre.`,
          };
        }
        if (!positions.includes(position)) positions.push(position);
      }
      if (positions.length === 0) {
        return {
          ok: false,
          erreur:
            "Choisissez au moins un chapitre : sans périmètre, la mise à jour relancerait le livre entier.",
        };
      }
      scope.chapterPositions = positions;
      break;
    }

    case "figures": {
      const figures: string[] = [];
      for (const figKey of saisie.figures) {
        if (!disponible.figures.some((figure) => figure.figKey === figKey)) {
          return { ok: false, erreur: `La figure « ${figKey} » n'appartient pas à ce livre.` };
        }
        if (!figures.includes(figKey)) figures.push(figKey);
      }
      if (figures.length === 0) {
        return {
          ok: false,
          erreur:
            disponible.figures.length === 0
              ? "Ce livre ne porte aucun visuel : il n'y a rien à rafraîchir."
              : "Choisissez au moins une figure à rafraîchir.",
        };
      }
      scope.figKeys = figures;
      break;
    }

    case "langues": {
      if (disponible.langues.length === 0) {
        return {
          ok: false,
          erreur:
            "Ce livre n'a aucune langue traduite : il n'y a rien à resynchroniser. Ajoutez une langue au livre d'abord.",
        };
      }
      const locales: string[] = [];
      for (const locale of saisie.langues) {
        if (locale === "fr") {
          return {
            ok: false,
            erreur: "Le français est la langue source : c'est de lui que part la traduction.",
          };
        }
        if (!disponible.langues.includes(locale)) {
          return { ok: false, erreur: `Ce livre n'a pas d'édition en « ${locale} ».` };
        }
        if (!locales.includes(locale)) locales.push(locale);
      }
      if (locales.length === 0) {
        return { ok: false, erreur: "Choisissez au moins une langue à resynchroniser." };
      }
      scope.locales = locales;
      break;
    }

    case "artefacts": {
      if (disponible.artefacts.length === 0) {
        return {
          ok: false,
          erreur:
            "Ce livre ne porte pas d'artefacts testables : le banc d'essai n'est pas à son plan.",
        };
      }
      const artefacts: string[] = [];
      for (const identifiant of saisie.artefacts) {
        if (!disponible.artefacts.some((artefact) => artefact.id === identifiant)) {
          return { ok: false, erreur: "Cet artefact n'appartient pas à ce livre." };
        }
        if (!artefacts.includes(identifiant)) artefacts.push(identifiant);
      }
      // Aucun artefact coché = tous : le banc d'essai de docs/15 §1 est « complet », et
      // c'est bien ce que le plan partiel relance (l'étape BANC-ESSAI est indivisible).
      if (artefacts.length > 0) scope.artifactIds = artefacts;
      break;
    }

    case "aucune":
      // Rien à désigner. On refuse tout de même un périmètre envoyé en douce : il ne serait
      // lu par personne, et une charge utile ignorée fait croire à un réglage qui agit.
      if (
        saisie.chapitres.length > 0 ||
        saisie.figures.length > 0 ||
        saisie.langues.length > 0 ||
        saisie.artefacts.length > 0
      ) {
        return {
          ok: false,
          erreur: `« ${type.libelle} » ne prend aucun périmètre : ce run porte sur tout le livre.`,
        };
      }
      break;
  }

  // Frontière zod, comme partout : ce qui sort d'ici est exactement ce que le worker
  // relira, ou rien. `runScopeSchema` est `.strict()` — un champ inventé serait refusé ici
  // plutôt qu'à la lecture de la commande, quand plus personne ne regarde.
  //
  // `safeParse` et non `parse` : une langue présente en base mais absente de l'énumération
  // partagée (un livre créé par une autre porte, une valeur historique) doit produire un
  // refus lisible à l'écran, pas une exception qui remonte en page d'erreur générique.
  const valide = runScopeSchema.partial().safeParse(scope);
  if (!valide.success) {
    return {
      ok: false,
      erreur: `Le périmètre saisi n'est pas exploitable par le pipeline : ${valide.error.issues[0]?.message ?? "valeur invalide"}.`,
    };
  }
  return { ok: true, kind: type.kind, scope: valide.data };
}

/**
 * Les sept types du menu sont-ils exactement ceux du contrat partagé ? Exposé comme
 * fonction pour être appelé par le test — la divergence entre un référentiel d'écran et
 * `@bookforge/shared` est précisément le défaut critique du lot 8 (le Studio avait inventé
 * huit noms de commande sans une seule intersection avec les neuf du contrat).
 */
export function kindsDuMenu(): string[] {
  return TYPES_DE_MISE_A_JOUR.map((type) => type.kind).sort();
}

/** Les sept types de mise à jour du contrat partagé, triés — l'autre moitié du contrôle. */
export function kindsDuContrat(): string[] {
  return [...UPDATE_RUN_KINDS].sort();
}
