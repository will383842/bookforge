"use client";

import type { FormEvent, ReactNode } from "react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { Route } from "next";
import Link from "next/link";
import { Bouton, Carte, formaterDollars } from "@/components/ui";
import {
  ECRANS,
  LIMITES,
  conseilTitre,
  ecranBloquant,
  erreursEcran,
  type Brouillon,
  type CleEcran,
} from "@/lib/nouveau/brouillon";
import { lancementBranche, MESSAGE_LANCEMENT_ABSENT } from "@/lib/nouveau/lancement";
import { estimerCout, resumeReponses } from "@/lib/nouveau/recap";
import {
  BORNES_LONGUEUR,
  CLE_STYLE_MODELE,
  FORMATS_PAPIER,
  PAIEMENTS,
  PLACES_AXION,
  STYLES_PRETS,
  TYPES_LIVRE,
} from "@/lib/nouveau/registres";
import { sauvegarderReponses } from "../brouillons";

const DELAI_MS = 600;

type Statut = "propre" | "attente" | "enregistrement" | "enregistre" | "erreur" | "conflit";

const TEXTES_STATUT: Record<Statut, string> = {
  propre: "Rien à enregistrer",
  attente: "Modifications en attente…",
  enregistrement: "Enregistrement…",
  enregistre: "Enregistré sur ce PC",
  erreur: "Pas enregistré : réessaie dans un instant",
  conflit: "Pas enregistré : ce brouillon a été modifié dans un autre onglet",
};

const classeChamp =
  "mt-1 min-h-12 w-full rounded-lg border border-bord bg-fond-carte px-3 py-2 text-base";
const classeChoix =
  "flex min-h-12 cursor-pointer items-start gap-3 rounded-[var(--radius-carte)] border border-bord-doux bg-fond-carte p-4 has-[:checked]:border-accent has-[:checked]:bg-accent-doux has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2";

function Erreur({ id, texte }: { id: string; texte: string | undefined }): ReactNode {
  if (texte === undefined) return null;
  return (
    <p
      id={id}
      role="alert"
      data-testid="erreur"
      className="mt-1 break-words font-medium text-danger"
    >
      {texte}
    </p>
  );
}

function dollarsEnTexte(centimes: number): string {
  const entier = Math.floor(centimes / 100);
  const reste = centimes % 100;
  return reste === 0 ? String(entier) : `${entier},${String(reste).padStart(2, "0")}`;
}

/** « 12,5 » ou « 12.50 » → 1250 centimes ; autre chose → nul. Jamais de flottant gardé. */
function centimesDepuisTexte(texte: string): number | null {
  const t = texte.trim().replace(",", ".");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(t)) return null;
  const [entier = "0", reste = ""] = t.split(".");
  return Number(entier) * 100 + Number(reste.padEnd(2, "0"));
}

export function Assistant({
  brouillonInitial,
  auteurs,
}: {
  brouillonInitial: Brouillon;
  auteurs: { id: string; nom: string }[];
}): ReactNode {
  const [b, setB] = useState<Brouillon>(brouillonInitial);
  const [statut, setStatut] = useState<Statut>("propre");
  const [montrer, setMontrer] = useState(false);
  const [plafondTexte, setPlafondTexte] = useState(
    dollarsEnTexte(brouillonInitial.plafondCentimes),
  );
  const [plafondInvalide, setPlafondInvalide] = useState(false);
  /** Vrai une fois la page « vivante » : ce que tu tapes avant serait perdu à l'hydratation. */
  const [pret, setPret] = useState(false);
  useEffect(() => setPret(true), []);

  const idRef = useRef(brouillonInitial.id);
  const versionRef = useRef(brouillonInitial.version);
  const aEnvoyer = useRef<Partial<Brouillon>>({});
  const file = useRef<Promise<void>>(Promise.resolve());
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titreRef = useRef<HTMLHeadingElement>(null);
  const premierRendu = useRef(true);
  const idErreur = useId();

  /** Envoie ce qui attend, à la suite de ce qui est déjà parti (les versions se suivent). */
  const vider = useCallback((): Promise<void> => {
    if (minuterie.current !== null) {
      clearTimeout(minuterie.current);
      minuterie.current = null;
    }
    file.current = file.current.then(async () => {
      const lot = aEnvoyer.current;
      if (Object.keys(lot).length === 0) return;
      aEnvoyer.current = {};
      setStatut("enregistrement");
      try {
        const r = await sauvegarderReponses(idRef.current, versionRef.current, lot);
        if (r.ok) {
          versionRef.current = r.brouillon.version;
          setStatut(Object.keys(aEnvoyer.current).length > 0 ? "attente" : "enregistre");
        } else {
          aEnvoyer.current = { ...lot, ...aEnvoyer.current };
          if (r.conflit) versionRef.current = r.versionActuelle;
          setStatut(r.conflit ? "conflit" : "erreur");
        }
      } catch {
        aEnvoyer.current = { ...lot, ...aEnvoyer.current };
        setStatut("erreur");
      }
    });
    return file.current;
  }, []);

  const noter = useCallback(
    (patch: Partial<Brouillon>): void => {
      setB((precedent) => ({ ...precedent, ...patch }));
      aEnvoyer.current = { ...aEnvoyer.current, ...patch };
      setStatut("attente");
      if (minuterie.current !== null) clearTimeout(minuterie.current);
      minuterie.current = setTimeout(() => void vider(), DELAI_MS);
    },
    [vider],
  );

  useEffect(() => {
    const auDepart = (): void => void vider();
    window.addEventListener("pagehide", auDepart);
    return () => {
      window.removeEventListener("pagehide", auDepart);
      void vider();
    };
  }, [vider]);

  useEffect(() => {
    if (premierRendu.current) {
      premierRendu.current = false;
      return;
    }
    titreRef.current?.focus();
  }, [b.etape]);

  const ecran = ECRANS[b.etape] ?? ECRANS[0];
  const cle: CleEcran = ecran.cle;
  const erreurs: Record<string, string> = erreursEcran(b, cle);
  if (cle === "paiement" && plafondInvalide) {
    erreurs.plafondCentimes = "Écris un montant en dollars, par exemple 60 ou 12,50.";
  }
  const affichees = montrer ? erreurs : {};

  function aller(etape: number): void {
    setMontrer(false);
    noter({ etape });
    void vider();
  }

  function continuer(): void {
    if (Object.keys(erreurs).length > 0) {
      setMontrer(true);
      return;
    }
    aller(Math.min(b.etape + 1, ECRANS.length - 1));
  }

  function soumettre(evenement: FormEvent): void {
    evenement.preventDefault();
    if (cle !== "recap") continuer();
  }

  const nomAuteurConnu = auteurs.find((a) => a.nom === b.auteurNom.trim());
  const lienFiche = nomAuteurConnu ? `/auteurs/${nomAuteurConnu.id}` : "/auteurs/nouveau";

  function champTexte(
    cleChamp: "titre" | "sousTitre" | "sujet" | "lecteur",
    libelle: string,
    options: { long?: boolean; aide?: string } = {},
  ): ReactNode {
    const id = `${idErreur}-${cleChamp}`;
    const erreur = affichees[cleChamp];
    const commun = {
      id,
      value: b[cleChamp],
      "aria-invalid": erreur !== undefined,
      "aria-describedby": `${id}-erreur${options.aide ? ` ${id}-aide` : ""}`,
      className: classeChamp,
      onChange: (e: { target: { value: string } }) => noter({ [cleChamp]: e.target.value }),
    };
    return (
      <div>
        <label htmlFor={id} className="font-bold">
          {libelle}
        </label>
        {options.aide !== undefined && (
          <p id={`${id}-aide`} className="text-sm text-encre-douce">
            {options.aide}
          </p>
        )}
        {options.long ? <textarea rows={5} {...commun} /> : <input type="text" {...commun} />}
        <Erreur id={`${id}-erreur`} texte={erreur} />
      </div>
    );
  }

  let contenu: ReactNode = null;
  switch (cle) {
    case "titre": {
      const conseil = conseilTitre(b.titre);
      contenu = (
        <>
          {champTexte("titre", "Titre du livre", {
            aide: "Il sera gardé exactement comme tu l'écris.",
          })}
          {conseil !== null && (
            <p data-testid="conseil-titre" className="text-encre-douce">
              {conseil}
            </p>
          )}
          {champTexte("sousTitre", "Sous-titre (facultatif)")}
          <div>
            <label htmlFor={`${idErreur}-auteur`} className="font-bold">
              Nom de l'auteur
            </label>
            <input
              id={`${idErreur}-auteur`}
              type="text"
              value={b.auteurNom}
              aria-invalid={affichees.auteurNom !== undefined}
              aria-describedby={`${idErreur}-auteur-erreur`}
              className={classeChamp}
              onChange={(e) => {
                const valeur = e.target.value;
                const fiche = auteurs.find((a) => a.nom === valeur.trim());
                noter({ auteurNom: valeur, auteurId: fiche?.id ?? null });
              }}
            />
            <Erreur id={`${idErreur}-auteur-erreur`} texte={affichees.auteurNom} />
            {auteurs.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-sm text-encre-douce">Fiches existantes :</span>
                {auteurs.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={b.auteurId === a.id}
                    aria-label={`Choisir la fiche ${a.nom}`}
                    onClick={() => noter({ auteurNom: a.nom, auteurId: a.id })}
                    className="min-h-11 rounded-full border-2 border-encre px-4 text-sm font-bold aria-pressed:bg-encre aria-pressed:text-fond-carte"
                  >
                    {a.nom}
                  </button>
                ))}
              </div>
            )}
            <p className="mt-2 text-sm">
              <Link href={lienFiche as Route} className="underline">
                Compléter la fiche
              </Link>{" "}
              <span className="text-encre-douce">(page Auteurs : le brouillon reste gardé)</span>
            </p>
          </div>
        </>
      );
      break;
    }
    case "sujet":
      contenu = (
        <>
          {champTexte("sujet", "De quoi parle le livre ?", {
            long: true,
            aide: "Quelques phrases, avec tes mots.",
          })}
          {champTexte("lecteur", "Pour qui est ce livre ?", {
            long: true,
            aide: "Qui va le lire, et ce qu'il cherche.",
          })}
        </>
      );
      break;
    case "type":
      contenu = (
        <fieldset aria-describedby={`${idErreur}-type-erreur`} className="space-y-3">
          <legend className="sr-only">Type de livre</legend>
          {TYPES_LIVRE.map((t) => (
            <label key={t.cle} className={classeChoix}>
              <input
                type="radio"
                name="type"
                className="mt-1 size-5 accent-accent"
                checked={b.typeCle === t.cle}
                onChange={() => noter({ typeCle: t.cle })}
              />
              <span>
                <span className="block font-bold">{t.libelle}</span>
                <span className="block text-encre-douce">{t.description}</span>
                <span className="block text-sm text-encre-douce">{t.exemple}</span>
              </span>
            </label>
          ))}
          <Erreur id={`${idErreur}-type-erreur`} texte={affichees.typeCle} />
        </fieldset>
      );
      break;
    case "style": {
      const choisi = STYLES_PRETS.find((s) => s.cle === b.styleCle);
      contenu = (
        <>
          <fieldset aria-describedby={`${idErreur}-style-erreur`} className="space-y-3">
            <legend className="sr-only">Style d'écriture</legend>
            {STYLES_PRETS.map((s) => (
              <label key={s.cle} className={classeChoix}>
                <input
                  type="radio"
                  name="style"
                  className="mt-1 size-5 accent-accent"
                  checked={b.styleCle === s.cle}
                  onChange={() => noter({ styleCle: s.cle })}
                />
                <span>
                  <span className="block font-bold">{s.libelle}</span>
                  <span className="block text-encre-douce">{s.description}</span>
                </span>
              </label>
            ))}
            <label className={classeChoix}>
              <input
                type="radio"
                name="style"
                className="mt-1 size-5 accent-accent"
                checked={b.styleCle === CLE_STYLE_MODELE}
                onChange={() => noter({ styleCle: CLE_STYLE_MODELE })}
              />
              <span>
                <span className="block font-bold">D'après un livre</span>
                <span className="block text-encre-douce">
                  Tu donnes le titre et l'auteur d'un livre dont tu aimes le ton.
                </span>
              </span>
            </label>
            <Erreur id={`${idErreur}-style-erreur`} texte={affichees.styleCle} />
          </fieldset>
          {choisi !== undefined && (
            <blockquote className="border-l-4 border-accent pl-4">
              <p className="text-sm text-encre-douce">Exemple, écrit pour l'outil :</p>
              <p className="break-words">{choisi.exemple}</p>
            </blockquote>
          )}
          {b.styleCle === CLE_STYLE_MODELE && (
            <div className="space-y-4">
              <p
                data-testid="avertissement-style"
                className="rounded-lg border border-or bg-fond-doux p-4 font-medium"
              >
                Ni l'auteur ni le livre ne seront cités dans ton livre : ils servent seulement à
                trouver le ton.
              </p>
              <div>
                <label htmlFor={`${idErreur}-mt`} className="font-bold">
                  Titre du livre modèle
                </label>
                <input
                  id={`${idErreur}-mt`}
                  type="text"
                  className={classeChamp}
                  value={b.styleModele.titre}
                  aria-invalid={affichees["styleModele.titre"] !== undefined}
                  onChange={(e) =>
                    noter({ styleModele: { ...b.styleModele, titre: e.target.value } })
                  }
                />
                <Erreur id={`${idErreur}-mt-erreur`} texte={affichees["styleModele.titre"]} />
              </div>
              <div>
                <label htmlFor={`${idErreur}-ma`} className="font-bold">
                  Auteur du livre modèle
                </label>
                <input
                  id={`${idErreur}-ma`}
                  type="text"
                  className={classeChamp}
                  value={b.styleModele.auteur}
                  aria-invalid={affichees["styleModele.auteur"] !== undefined}
                  onChange={(e) =>
                    noter({ styleModele: { ...b.styleModele, auteur: e.target.value } })
                  }
                />
                <Erreur id={`${idErreur}-ma-erreur`} texte={affichees["styleModele.auteur"]} />
              </div>
            </div>
          )}
        </>
      );
      break;
    }
    case "histoires": {
      const nonVides = b.histoires.filter((h) => h.trim() !== "").length;
      contenu = (
        <>
          <p className="text-encre-douce">
            Des souvenirs ou des faits vrais que le livre peut raconter. Rien n'est obligatoire.
          </p>
          {b.histoires.map((h, i) => (
            <div key={i}>
              <label htmlFor={`${idErreur}-h${i}`} className="font-bold">
                {`Histoire ${i + 1}`}
              </label>
              <textarea
                id={`${idErreur}-h${i}`}
                rows={4}
                className={classeChamp}
                value={h}
                aria-invalid={affichees[`histoires.${i}`] !== undefined}
                onChange={(e) =>
                  noter({ histoires: b.histoires.map((x, j) => (j === i ? e.target.value : x)) })
                }
              />
              <Erreur id={`${idErreur}-h${i}-erreur`} texte={affichees[`histoires.${i}`]} />
              <Bouton
                variante="discret"
                taille="petit"
                aria-label={`Supprimer l'histoire n°${i + 1}`}
                onClick={() => noter({ histoires: b.histoires.filter((_, j) => j !== i) })}
              >
                Supprimer cette histoire
              </Bouton>
            </div>
          ))}
          <Erreur id={`${idErreur}-hs-erreur`} texte={affichees.histoires} />
          {nonVides === 0 && (
            <p data-testid="histoires-vide" className="rounded-lg bg-fond-doux p-4">
              Sans histoire de ta part, le livre n'inventera pas de souvenir : il racontera
              seulement des faits qu'il peut vérifier.
            </p>
          )}
          {b.histoires.length < LIMITES.histoires && (
            <Bouton
              variante="secondaire"
              onClick={() => noter({ histoires: [...b.histoires, ""] })}
            >
              Ajouter une histoire
            </Bouton>
          )}
        </>
      );
      break;
    }
    case "axion":
      contenu = (
        <>
          <label className={classeChoix}>
            <input
              type="checkbox"
              className="mt-1 size-5 accent-accent"
              checked={b.axion.actif}
              onChange={(e) => noter({ axion: { ...b.axion, actif: e.target.checked } })}
            />
            <span>
              <span className="block font-bold">Parler d'Axion-IA.com dans le livre</span>
              <span className="block text-encre-douce">
                Éteint par défaut : le livre n'en parle pas.
              </span>
            </span>
          </label>
          {b.axion.actif && (
            <fieldset aria-describedby={`${idErreur}-ax-erreur`} className="space-y-3">
              <legend className="font-bold">Où en parler ?</legend>
              {PLACES_AXION.map((p) => (
                <label key={p.cle} className={classeChoix}>
                  <input
                    type="radio"
                    name="place"
                    className="mt-1 size-5 accent-accent"
                    checked={b.axion.place === p.cle}
                    onChange={() => noter({ axion: { ...b.axion, place: p.cle } })}
                  />
                  <span className="font-bold">{p.libelle}</span>
                </label>
              ))}
              <Erreur id={`${idErreur}-ax-erreur`} texte={affichees.axionPlace} />
            </fieldset>
          )}
        </>
      );
      break;
    case "longueur":
      contenu = (
        <>
          <div>
            <label htmlFor={`${idErreur}-mots`} className="font-bold">
              Nombre de mots visé
            </label>
            <p className="text-sm text-encre-douce">
              Entre {BORNES_LONGUEUR.min.toLocaleString("fr-FR")} et{" "}
              {BORNES_LONGUEUR.max.toLocaleString("fr-FR")} mots.
            </p>
            <input
              id={`${idErreur}-mots`}
              type="number"
              inputMode="numeric"
              step={1000}
              className={classeChamp}
              value={b.longueur === 0 ? "" : b.longueur}
              aria-invalid={affichees.longueur !== undefined}
              onChange={(e) => noter({ longueur: Math.round(Number(e.target.value) || 0) })}
            />
            <Erreur id={`${idErreur}-mots-erreur`} texte={affichees.longueur} />
          </div>
          <div>
            <label htmlFor={`${idErreur}-papier`} className="font-bold">
              Taille du papier
            </label>
            <select
              id={`${idErreur}-papier`}
              className={classeChamp}
              value={b.formatPapier}
              onChange={(e) => noter({ formatPapier: e.target.value })}
            >
              {FORMATS_PAPIER.map((f) => (
                <option key={f.cle} value={f.cle}>
                  {f.libelle}
                </option>
              ))}
            </select>
            <Erreur id={`${idErreur}-papier-erreur`} texte={affichees.formatPapier} />
          </div>
        </>
      );
      break;
    case "paiement":
      contenu = (
        <>
          <fieldset className="space-y-3">
            <legend className="sr-only">Mode de paiement</legend>
            {PAIEMENTS.map((p) => (
              <label key={p.cle} className={classeChoix}>
                <input
                  type="radio"
                  name="paiement"
                  className="mt-1 size-5 accent-accent"
                  checked={b.paiement === p.cle}
                  onChange={() => noter({ paiement: p.cle })}
                />
                <span>
                  <span className="block font-bold">{p.libelle}</span>
                  <span className="block text-encre-douce">{p.aide}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div>
            <label htmlFor={`${idErreur}-plafond`} className="font-bold">
              Plafond de dépense (en dollars)
            </label>
            <p className="text-sm text-encre-douce">
              Le livre s'arrête avant de le dépasser. Tu peux le changer plus tard.
            </p>
            <input
              id={`${idErreur}-plafond`}
              type="text"
              inputMode="decimal"
              className={classeChamp}
              value={plafondTexte}
              aria-invalid={affichees.plafondCentimes !== undefined}
              onChange={(e) => {
                setPlafondTexte(e.target.value);
                const c = centimesDepuisTexte(e.target.value);
                setPlafondInvalide(c === null);
                if (c !== null) noter({ plafondCentimes: c });
              }}
            />
            <Erreur id={`${idErreur}-plafond-erreur`} texte={affichees.plafondCentimes} />
          </div>
        </>
      );
      break;
    case "recap": {
      const lignes = resumeReponses(b);
      const estimation = estimerCout(b.longueur);
      const bloquant = ecranBloquant(b);
      const titreBloquant = ECRANS.find((e) => e.cle === bloquant)?.titre;
      contenu = (
        <>
          <dl data-testid="recapitulatif" className="space-y-3">
            {lignes.map((l) => (
              <div
                key={l.cle}
                className="flex flex-wrap items-start justify-between gap-2 border-b border-bord-doux pb-3"
              >
                <div className="min-w-0 flex-1 basis-60">
                  <dt className="text-sm text-encre-douce">{l.etiquette}</dt>
                  <dd className="break-words font-medium">{l.valeur}</dd>
                </div>
                <Bouton
                  variante="discret"
                  taille="petit"
                  aria-label={`Modifier : ${l.etiquette}`}
                  onClick={() => aller(ECRANS.findIndex((e) => e.cle === l.ecran))}
                >
                  Modifier
                </Bouton>
              </div>
            ))}
          </dl>
          <Carte data-testid="estimation" className="space-y-1">
            <p className="font-bold">
              Coût : de {formaterDollars(estimation.minCentimes)} à{" "}
              {formaterDollars(estimation.maxCentimes)} (estimation)
            </p>
            <p className="text-encre-douce">
              Ce n'est pas un prix. Ton plafond de {formaterDollars(b.plafondCentimes)} reste la
              limite : le livre s'arrête avant de le dépasser.
            </p>
            {b.plafondCentimes < estimation.maxCentimes && (
              <p className="font-medium">
                Ton plafond est plus bas que le haut de l'estimation : le livre pourrait s'arrêter
                avant la fin.
              </p>
            )}
          </Carte>
          {bloquant !== null ? (
            <Carte className="space-y-2">
              <p className="font-bold">Il reste une réponse à corriger.</p>
              <p className="text-encre-douce">Écran à reprendre : « {titreBloquant} »</p>
              <Bouton
                variante="secondaire"
                onClick={() => aller(ECRANS.findIndex((e) => e.cle === bloquant))}
              >
                Aller à cette question
              </Bouton>
            </Carte>
          ) : (
            !lancementBranche() && (
              <p
                data-testid="lancement-absent"
                role="status"
                className="rounded-lg bg-fond-doux p-4 font-bold"
              >
                {MESSAGE_LANCEMENT_ABSENT}
              </p>
            )
          )}
        </>
      );
      break;
    }
  }

  return (
    <form
      onSubmit={soumettre}
      noValidate
      data-pret={pret ? "oui" : "non"}
      className="mx-auto max-w-2xl space-y-6"
    >
      <div className="space-y-2">
        <p className="text-sm text-encre-douce">
          Question {b.etape + 1} sur {ECRANS.length}
        </p>
        <div
          role="progressbar"
          aria-label="Avancement des questions"
          aria-valuemin={1}
          aria-valuemax={ECRANS.length}
          aria-valuenow={b.etape + 1}
          aria-valuetext={`Question ${b.etape + 1} sur ${ECRANS.length}`}
          className="h-2 w-full overflow-hidden rounded-full bg-fond-doux"
        >
          <div
            className="h-full bg-accent"
            style={{ width: `${((b.etape + 1) / ECRANS.length) * 100}%` }}
          />
        </div>
      </div>

      <h1
        ref={titreRef}
        tabIndex={-1}
        className="font-edition text-3xl font-semibold tracking-tight outline-none"
      >
        {ecran.titre}
      </h1>

      <div className="space-y-6">{contenu}</div>

      {statut === "conflit" && (
        <div className="space-y-2 rounded-lg border border-danger/40 bg-danger-doux p-4">
          <p className="font-medium text-danger">
            Ce brouillon a été modifié dans un autre onglet. Ton texte est toujours là.
          </p>
          <Bouton variante="secondaire" taille="petit" onClick={() => void vider()}>
            Garder mon texte
          </Bouton>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-bord-doux pt-4">
        {b.etape > 0 ? (
          <Bouton variante="secondaire" onClick={() => aller(b.etape - 1)}>
            Retour
          </Bouton>
        ) : (
          <span />
        )}
        <p
          role="status"
          data-testid="statut-sauvegarde"
          data-statut={statut}
          className={`text-sm ${statut === "erreur" || statut === "conflit" ? "font-medium text-danger" : "text-encre-douce"}`}
        >
          {TEXTES_STATUT[statut]}
        </p>
        {cle !== "recap" ? <Bouton type="submit">Continuer</Bouton> : <span />}
      </div>

      <p className="text-sm">
        <Link href="/nouveau" className="underline">
          Voir mes brouillons
        </Link>
      </p>
    </form>
  );
}
