import type { ReactNode } from "react";
import { BandeauErreur, Bouton } from "@/components/ui";
import { FormulaireNouveauLivre } from "./formulaire";
import { prisma } from "@/lib/donnees";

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
  let moules: { key: string; name: string; description: string | null }[];
  let personas: { id: string; penName: string }[];
  try {
    const db = prisma();
    const [lignesMoules, lignesPersonas] = await Promise.all([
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
  } catch {
    return (
      <BandeauErreur
        cause="Impossible de lire le référentiel des moules et des personas."
        reparation="La base de données ne répond pas : `bookforge up` relance les services."
        action={
          <Bouton variante="secondaire" disabled>
            Lancer « bookforge up » dans un terminal
          </Bouton>
        }
      />
    );
  }

  if (moules.length === 0 || personas.length === 0) {
    return (
      <BandeauErreur
        cause="Le référentiel est vide : aucun moule ou aucun persona."
        reparation="Les seeds n'ont pas encore tourné. `pnpm --filter @bookforge/db seed` les installe."
        action={
          <Bouton variante="secondaire" disabled>
            Lancer les seeds dans un terminal
          </Bouton>
        }
      />
    );
  }

  return <FormulaireNouveauLivre moules={moules} personas={personas} />;
}
