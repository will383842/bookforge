import type { ReactNode } from "react";
import type { Route } from "next";
import Link from "next/link";
import { Check, CircleDashed, Loader, TriangleAlert } from "lucide-react";
import { AppelAAgir, Bouton, EnPanne, EtatVide, HorsLigne, PlafondAtteint } from "@/components/ui";
import { ActualisationDoucePage } from "@/lib/livres/actualisation-ecran";
import { formaterDateHeure } from "@/lib/livres/dates";
import { messageOrigineInvalide, origineLivre } from "@/lib/livres/origine";
import { lireUnLivre, nouvelIdentifiant } from "@/lib/livres/serveur";
import {
  LIBELLES_CHAPITRE,
  jaugeDepense,
  libelleControle,
  lignesEtapes,
  resumeChapitres,
  type EtatLigne,
} from "@/lib/livres/suivi";
import { formaterDollars } from "@/components/etats";
import { ActionsSuivi } from "./actions-suivi";

export const dynamic = "force-dynamic";

const LIGNE: Record<EtatLigne, { texte: string; icone: typeof Check }> = {
  fait: { texte: "Fait", icone: Check },
  en_cours: { texte: "En cours", icone: Loader },
  a_faire: { texte: "À faire", icone: CircleDashed },
  en_panne: { texte: "En panne", icone: TriangleAlert },
};

const ETAPES_LIBELLES: Record<string, string> = {
  cadrage: "Questionnaire",
  plan: "Sommaire",
  ecriture: "Écriture",
  relecture: "Relecture",
  schemas: "Schémas",
  couverture: "Couverture",
  fabrication: "Fabrication",
};

/** SUIVI d'un livre (3.8e) : où il en est, ce qui t'attend, ce qu'il coûte. */
export default async function SuiviPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  const origine = origineLivre(id);
  if (origine === "invalide") {
    const m = messageOrigineInvalide();
    return <EtatVide titre={m.titre} explication={m.explication} />;
  }
  if (origine !== "github") {
    return (
      <EtatVide
        titre="Ancien livre"
        explication="Ce livre vient d'avant la console. Son suivi reste dans l'ancien écran."
        action={
          <Link href={`/livre/${id}` as Route}>
            <Bouton variante="secondaire">Ouvrir l'ancien écran</Bouton>
          </Link>
        }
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
        <ActualisationDoucePage lueLe={null} livreEnCours={false} depuisCache={false} />
      </section>
    );
  }
  const e = lecture.etat;
  const jauge = jaugeDepense(e.depense);
  const chapitres = resumeChapitres(e.chapitres);
  const actions = (
    <ActionsSuivi
      key={`${e.etat}-${e.depense.plafondCentimes}`}
      livre={e.id}
      peutArreter={e.etat === "en_cours" || e.etat === "a_toi_de_jouer"}
      peutReprendre={["arrete", "credits_epuises", "plafond_atteint", "en_panne"].includes(e.etat)}
      peutPlafond={!["brouillon", "ancien", "termine"].includes(e.etat)}
      totalCentimes={e.depense.totalCentimes}
      plafondCentimes={e.depense.plafondCentimes}
      depuisCache={lecture.depuisCache || lecture.horsLigne}
      ids={{
        arreter: nouvelIdentifiant(),
        reprendre: nouvelIdentifiant(),
        plafond: nouvelIdentifiant(),
      }}
    />
  );

  return (
    <div className="space-y-8" data-testid="suivi">
      {lecture.horsLigne && (
        <HorsLigne derniereMiseAJour={`à ${formaterDateHeure(lecture.lueLe)}`} />
      )}
      <ActualisationDoucePage
        lueLe={lecture.lueLe}
        livreEnCours={e.etat === "en_cours"}
        depuisCache={lecture.depuisCache || lecture.horsLigne}
      />

      {e.etat === "a_toi_de_jouer" && (
        <AppelAAgir
          titre="À toi de jouer"
          testid="appel-accord"
          action={
            <Link href={`/livre/${e.id}/accord` as Route}>
              <Bouton data-testid="aller-accord">Lire et répondre</Bouton>
            </Link>
          }
        >
          <p>{e.phraseEtat}</p>
        </AppelAAgir>
      )}
      {e.etat === "arrete" && (
        <AppelAAgir titre="Arrêté par toi" ton="stop" testid="etat-arrete-par-toi">
          <p>Rien n'est perdu.</p>
        </AppelAAgir>
      )}
      {e.etat === "credits_epuises" && (
        <AppelAAgir titre="Les trois comptes sont vides" ton="stop" testid="etat-credits-epuises">
          <p>Le livre est sauvegardé.</p>
        </AppelAAgir>
      )}
      {e.etat === "plafond_atteint" && (
        <PlafondAtteint depenseCentimes={e.depense.totalCentimes}>
          <p>Choisis un nouveau plafond pour continuer.</p>
        </PlafondAtteint>
      )}
      {e.etat === "en_panne" && <EnPanne cause={e.causePanne ?? "Le livre s'est arrêté."} />}
      {e.etat === "ancien" && (
        <AppelAAgir titre="Ancien livre" ton="calme" testid="etat-ancien">
          <p>{e.phraseEtat}</p>
        </AppelAAgir>
      )}

      <section aria-labelledby="t-etapes" className="space-y-3">
        <h2 id="t-etapes" className="font-edition text-2xl font-semibold">
          Où en est le livre
        </h2>
        <ol className="space-y-2" data-testid="etapes">
          {lignesEtapes(e).map((l, i) => {
            const { texte, icone: Icone } = LIGNE[l.etat];
            return (
              <li
                key={l.libelle}
                data-etat={l.etat}
                className="flex items-center gap-3 rounded-xl border border-bord-doux bg-fond-carte px-4 py-3 text-base"
              >
                <Icone aria-hidden className="size-5 shrink-0" />
                <span className="flex-1 font-bold">
                  {i + 1}. {l.libelle}
                </span>
                <span>{texte}</span>
              </li>
            );
          })}
        </ol>
      </section>

      <section aria-labelledby="t-chapitres" className="space-y-3">
        <h2 id="t-chapitres" className="font-edition text-2xl font-semibold">
          Chapitres
        </h2>
        {e.chapitres.length === 0 ? (
          <p className="text-base text-encre-douce">Le sommaire n'est pas encore écrit.</p>
        ) : (
          <>
            <p className="text-base" data-testid="resume-chapitres">
              {Object.entries(chapitres)
                .filter(([, n]) => n > 0)
                .map(
                  ([k, n]) =>
                    `${n} ${LIBELLES_CHAPITRE[k as keyof typeof LIBELLES_CHAPITRE].toLowerCase()}`,
                )
                .join(" · ")}
            </p>
            <ul className="grid gap-2 sm:grid-cols-2" data-testid="chapitres">
              {e.chapitres.map((c) => (
                <li
                  key={c.numero}
                  className="flex items-center justify-between gap-3 rounded-xl border border-bord-doux bg-fond-carte px-4 py-3 text-base"
                >
                  <span className="min-w-0">
                    <span className="font-bold">
                      {c.numero === 0 ? "Intro" : `Ch. ${c.numero}`}
                    </span>{" "}
                    {c.titre}
                  </span>
                  <span className="shrink-0 font-bold">{LIBELLES_CHAPITRE[c.etat]}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section aria-labelledby="t-nouvelle" className="space-y-2">
        <h2 id="t-nouvelle" className="font-edition text-2xl font-semibold">
          Dernière nouvelle
        </h2>
        <p className="text-base" data-testid="derniere-nouvelle">
          {e.derniereNouvelle === null
            ? "Rien de nouveau pour le moment."
            : `${e.derniereNouvelle.texte} — ${formaterDateHeure(e.derniereNouvelle.le)}`}
        </p>
      </section>

      <section aria-labelledby="t-depense" className="space-y-2">
        <h2 id="t-depense" className="font-edition text-2xl font-semibold">
          Dépense
        </h2>
        <p className="text-base" data-testid="depense">
          {jauge.texte}
        </p>
        {jauge.fraction !== null && (
          <div
            role="progressbar"
            aria-label="Dépense sur le plafond"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(jauge.fraction * 100)}
            className="h-3 w-full overflow-hidden rounded-full bg-bord-doux"
          >
            <div
              className={jauge.atteint ? "h-full bg-alerte" : "h-full bg-accent"}
              style={{ width: `${Math.round(jauge.fraction * 100)}%` }}
            />
          </div>
        )}
      </section>

      {actions}

      <details
        className="rounded-xl border border-bord-doux bg-fond-carte p-4"
        data-testid="details"
      >
        <summary className="min-h-11 cursor-pointer text-base font-bold">Détails</summary>
        <div className="mt-3 space-y-5 text-base">
          <div>
            <h3 className="font-bold">Journal</h3>
            <p className="text-encre-douce">
              Le moteur n'envoie pas encore son journal : non mesuré.
            </p>
          </div>
          <div>
            <h3 className="font-bold">Contrôles</h3>
            {e.controles.length === 0 ? (
              <p className="text-encre-douce">Aucun contrôle encore : non fait.</p>
            ) : (
              <ul data-testid="controles">
                {e.controles.map((c) => (
                  <li key={c.nom}>
                    {c.nom} : {libelleControle(c.resultat)}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="font-bold">Dépense par étape</h3>
            <ul data-testid="depense-par-etape">
              {Object.keys(ETAPES_LIBELLES).map((nom) => {
                const ligne = e.depense.parEtape.find((x) => x.etape === nom);
                return (
                  <li key={nom}>
                    {ETAPES_LIBELLES[nom]} :{" "}
                    {ligne === undefined ? "non mesuré" : formaterDollars(ligne.centimes)}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </details>
    </div>
  );
}
