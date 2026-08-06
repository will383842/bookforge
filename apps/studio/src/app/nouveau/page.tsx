import type { ReactNode } from "react";
import {
  AUDIENCES,
  BRAND_LEVELS,
  COVER_MODES,
  LONG_FORMAT_THRESHOLD,
  MAX_QUALITY_LOOPS_DEFAULT,
  SHORT_FORMAT_THRESHOLD,
  TARGET_WORDS_DEFAULT,
  TARGET_WORDS_MAX,
  TARGET_WORDS_MIN,
  launchOptionsSchema,
} from "@bookforge/shared";
import { BandeauErreur } from "@/components/ui";
import { Reparer } from "@/components/reparer";
import { FormulaireNouveauLivre, type MouleChoisissable, type Reglages } from "./formulaire";
import { prisma } from "@/lib/donnees";

/** Libellés et aides des cinq publics de l'annexe 99 L.2bis. */
const AIDE_AUDIENCE: Record<string, { libelle: string; aide: string }> = {
  dirigeants: { libelle: "Dirigeants", aide: "Décident, délèguent, lisent peu et vite." },
  "grand-public": { libelle: "Grand public", aide: "Aucun prérequis supposé." },
  debutants: { libelle: "Débutants", aide: "Découvrent le sujet, veulent des pas à pas." },
  experts: { libelle: "Experts", aide: "En vivent — la banalité leur fera fermer le livre." },
  tous: { libelle: "Tous publics", aide: "Le texte ménage les deux extrêmes." },
};

const AIDE_MARQUE: Record<string, { libelle: string; aide: string }> = {
  aucune: { libelle: "Aucune", aide: "Zéro référence à la marque — vérifié mécaniquement." },
  "mention-discrete": {
    libelle: "Mention discrète",
    aide: "Bio, page dédiée, deux références au plus.",
  },
  "livre-de-marque": { libelle: "Livre de marque", aide: "La méthode maison en fil rouge." },
};

const AIDE_COUVERTURE: Record<string, { libelle: string; aide: string }> = {
  ia: { libelle: "Fond généré", aide: "une image d'arrière-plan produite pour ce livre" },
  import: { libelle: "Image importée", aide: "vous fournirez le fond vous-même" },
  svg: { libelle: "Gabarit typographique", aide: "composition vectorielle, sans image" },
};

function choix(
  valeurs: readonly string[],
  aides: Record<string, { libelle: string; aide: string }>,
): { valeur: string; libelle: string; aide: string }[] {
  return valeurs.map((valeur) => ({
    valeur,
    libelle: aides[valeur]?.libelle ?? valeur,
    aide: aides[valeur]?.aide ?? "",
  }));
}

/**
 * Le référentiel et les DÉFAUTS, lus depuis `launchOptionsSchema` lui-même.
 *
 * Les défauts ne sont pas recopiés : ils sont obtenus en demandant au schéma ce qu'il fait
 * d'un formulaire vide. C'est la seule façon d'être certain que l'écran pré-sélectionne
 * exactement ce que le pipeline appliquerait — la version précédente les avait recopiés à
 * la main, et deux d'entre eux avaient déjà divergé (moule et langues).
 */
function reglagesDuWizard(): Reglages {
  const defauts = launchOptionsSchema.parse({ title: "—" });
  return {
    audiences: choix(AUDIENCES, AIDE_AUDIENCE),
    marques: choix(BRAND_LEVELS, AIDE_MARQUE),
    couvertures: choix(COVER_MODES, AIDE_COUVERTURE),
    motsMin: TARGET_WORDS_MIN,
    motsMax: TARGET_WORDS_MAX,
    motsDefaut: TARGET_WORDS_DEFAULT,
    seuilCourt: SHORT_FORMAT_THRESHOLD,
    seuilLong: LONG_FORMAT_THRESHOLD,
    bouclesDefaut: MAX_QUALITY_LOOPS_DEFAULT,
    mouleDefaut: defauts.mold,
    audienceDefaut: defauts.audience,
    marqueDefaut: defauts.brand,
    localesDefaut: [...defauts.locales],
    formatsDefaut: [...defauts.formats],
  };
}

export const dynamic = "force-dynamic";

/**
 * NOUVEAU LIVRE — le wizard (docs/14 §2, « 3 étapes, 60 secondes »).
 *
 * Exigence UX 1 : « lancer un livre depuis zéro : ≤ 4 clics + saisie du titre ». Le
 * compte tenu ici : Bibliothèque → « Nouveau livre » (1), saisie du titre, « Suivant »
 * (2), « Suivant » (3) puisque tous les choix ont un défaut pré-sélectionné, puis
 * « Générer » (4). Aucun champ obligatoire hors le titre.
 */
export default async function NouveauLivre(): Promise<ReactNode> {
  let moules: MouleChoisissable[];
  let personas: { id: string; penName: string }[];
  let narrations: { id: string; name: string }[];
  try {
    const db = prisma();
    const [lignesMoules, lignesPersonas, lignesNarrations] = await Promise.all([
      // `Mold` porte sa description DANS sa config (docs/10 §4) : la sortir ici évite
      // que chaque écran aille la repêcher à sa façon.
      db.mold.findMany({
        orderBy: { name: "asc" },
        select: { key: true, name: true, config: true },
      }),
      db.authorPersona.findMany({
        where: { deletedAt: null },
        orderBy: { penName: "asc" },
        select: { id: true, penName: true },
      }),
      db.narrationProfile.findMany({
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
    ]);
    moules = lignesMoules.map((moule) => ({
      key: moule.key,
      name: moule.name,
      description:
        typeof (moule.config as { description?: unknown } | null)?.description === "string"
          ? (moule.config as { description: string }).description
          : null,
    }));
    personas = lignesPersonas;
    narrations = lignesNarrations;
  } catch {
    return (
      <BandeauErreur
        cause="Impossible de lire le référentiel des moules et des personas."
        reparation="La base de données ne répond pas : `bookforge up` relance les services."
        action={<Reparer commande="bookforge up" libelle="Copier la commande de réparation" />}
      />
    );
  }

  if (moules.length === 0 || personas.length === 0) {
    return (
      <BandeauErreur
        cause="Le référentiel est vide : aucun moule ou aucun persona."
        reparation="Les seeds n'ont pas encore tourné. `pnpm --filter @bookforge/db seed` les installe."
        action={
          <Reparer
            commande="pnpm --filter @bookforge/db seed"
            libelle="Copier la commande d'installation"
          />
        }
      />
    );
  }

  return (
    <FormulaireNouveauLivre
      moules={moules}
      personas={personas}
      narrations={narrations}
      reglages={reglagesDuWizard()}
    />
  );
}
