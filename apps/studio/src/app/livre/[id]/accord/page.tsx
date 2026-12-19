import type { ReactNode } from "react";
import type { Route } from "next";
import Link from "next/link";
import { Bouton, EtatVide, HorsLigne } from "@/components/ui";
import { ActualisationDoucePage } from "@/lib/livres/actualisation-ecran";
import { formaterDateHeure } from "@/lib/livres/dates";
import { messageOrigineInvalide, origineLivre } from "@/lib/livres/origine";
import { lireTexte, lireUnLivre, nouvelIdentifiant } from "@/lib/livres/serveur";
import { TexteLisible } from "@/lib/livres/texte-lisible";
import { FormulaireAccord } from "./formulaire-accord";

export const dynamic = "force-dynamic";

const TITRES = {
  sommaire: {
    titre: "Accord : le sommaire",
    intro: "Le livre en 1 minute. Lis la promesse et le sommaire, puis réponds.",
  },
  debut: {
    titre: "Accord : le début du livre",
    intro: "L'introduction et le chapitre 1, en entier. Lis-les puis réponds.",
  },
  livre_fini: {
    titre: "Accord : le livre fini",
    intro: "Chaque défaut se corrige, se retire ou s'accepte avec une raison.",
  },
} as const;

/** ACCORD (3.8e) : un écran dédié aux trois accords. Texte à gauche, réponse à droite. */
export default async function AccordPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const retour = (
    <Link href={`/livre/${id}/suivi` as Route}>
      <Bouton variante="secondaire">Retour au suivi</Bouton>
    </Link>
  );
  const origine = origineLivre(id);
  if (origine === "invalide") {
    const m = messageOrigineInvalide();
    return <EtatVide titre={m.titre} explication={m.explication} action={retour} />;
  }
  if (origine !== "github") {
    return (
      <EtatVide
        titre="Ancien livre"
        explication="Ce livre vient d'avant la console : il n'a pas d'accord ici."
        action={retour}
      />
    );
  }
  const lecture = await lireUnLivre(id);
  if (!lecture.ok) {
    return (
      <section
        role="alert"
        data-testid="lecture-impossible"
        className="space-y-2 rounded-[var(--radius-carte)] border-2 border-danger bg-danger-doux p-5"
      >
        <h2 className="text-xl font-bold text-danger">Je n'arrive pas à lire ce livre</h2>
        <p>{lecture.message}</p>
        <p className="text-encre-douce">Rien n'est perdu. Réessaie dans un instant.</p>
        {retour}
      </section>
    );
  }
  const e = lecture.etat;
  const a = e.accordAttendu;
  if (a === null) {
    return (
      <EtatVide
        titre="Rien à décider pour le moment"
        explication="Le livre n'attend aucune réponse de ta part. Tu seras prévenu quand ce sera à toi."
        action={retour}
      />
    );
  }

  const textes = await Promise.all(
    a.parties.map(async (p) => ({
      partie: p,
      texte: await lireTexte(e.id, "partie", p.cle),
    })),
  );
  const ids = {
    continuer: nouvelIdentifiant(),
    revoir: nouvelIdentifiant(),
    parties: Object.fromEntries(a.parties.map((p) => [p.cle, nouvelIdentifiant()])),
  };
  const t = TITRES[a.accord];

  return (
    <div className="space-y-6" data-testid={`accord-${a.accord}`}>
      {lecture.horsLigne && (
        <HorsLigne derniereMiseAJour={`à ${formaterDateHeure(lecture.lueLe)}`} />
      )}
      <ActualisationDoucePage
        lueLe={lecture.lueLe}
        livreEnCours={false}
        depuisCache={lecture.depuisCache || lecture.horsLigne}
      />
      <header className="space-y-1">
        <h2 className="font-edition text-3xl font-semibold">{t.titre}</h2>
        <p className="text-base text-encre-douce">{t.intro}</p>
      </header>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="space-y-8" data-testid="texte-accord">
          {textes.length === 0 && a.accord !== "livre_fini" && (
            <p className="text-base text-encre-douce">Rien à lire pour cet accord.</p>
          )}
          {textes.map(({ partie, texte }) => (
            <article
              key={partie.cle}
              aria-labelledby={`p-${partie.cle}`}
              data-testid={`partie-${partie.cle}`}
              className="space-y-3 rounded-[var(--radius-carte)] border border-bord-doux bg-fond-carte p-5"
            >
              <h3 id={`p-${partie.cle}`} className="font-edition text-2xl font-semibold">
                {partie.titre}
              </h3>
              {texte === null ? (
                <p role="status" className="text-base text-encre-douce">
                  Ce texte n'est pas lisible pour le moment. Tu peux réessayer avec Actualiser.
                </p>
              ) : (
                <TexteLisible texte={texte} />
              )}
            </article>
          ))}
        </div>
        <FormulaireAccord
          etat={e}
          accord={a.accord}
          parties={
            a.accord === "sommaire"
              ? a.parties.map((p) => ({ cle: p.cle, titre: p.titre, empreinte: p.empreinte }))
              : []
          }
          lisible={textes.every((t) => t.texte !== null)}
          depuisCache={lecture.depuisCache || lecture.horsLigne}
          ids={ids}
        />
      </div>
    </div>
  );
}
