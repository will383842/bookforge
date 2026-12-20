import { describe, expect, it } from "vitest";
import type { EtatLivre } from "@bookforge/shared";
import {
  accordDebut,
  accordLivreFini,
  accordSommaire,
  ancien,
  arrete,
  brouillon,
  creditsEpuises,
  enCours,
  enPanne,
  plafondAtteint,
  termine,
} from "../../../packages/shared/src/console/exemples";
import { versCommandeMoteur, MESSAGE_INDISPONIBLE } from "./moteur";

const entete = (type: string, livre: string) => ({
  version: 1,
  id: `cmd-${type}-001`,
  livre,
  type,
});

describe("versCommandeMoteur : accord", () => {
  const accord = (etat: EtatLivre, surcharge: Record<string, unknown> = {}) => ({
    ...entete("accord", etat.id),
    accord: etat.accordAttendu?.accord,
    decision: "continuer",
    empreinte: etat.accordAttendu?.empreinte,
    ...surcharge,
  });

  it.each([accordSommaire, accordDebut])("accepte « continuer » sur $id", (etat) => {
    const r = versCommandeMoteur(accord(etat), { etat });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.commande.commande).toBe("approve-checkpoint");
  });

  it("refuse une empreinte périmée avec la phrase de la console", () => {
    const r = versCommandeMoteur(accord(accordSommaire, { empreinte: "f".repeat(64) }), {
      etat: accordSommaire,
    });
    expect(r).toEqual({
      ok: false,
      message: "Ce texte a changé depuis ta lecture. Recharge la page.",
    });
  });

  it("refuse un accord qui n'est pas celui attendu", () => {
    const r = versCommandeMoteur(accord(accordSommaire, { accord: "debut" }), {
      etat: accordSommaire,
    });
    expect(r.ok).toBe(false);
  });

  it("refuse tout accord quand le livre n'en attend aucun", () => {
    const r = versCommandeMoteur(
      {
        ...entete("accord", enCours.id),
        accord: "sommaire",
        decision: "continuer",
        empreinte: "a".repeat(64),
      },
      { etat: enCours },
    );
    expect(r.ok).toBe(false);
  });

  it("livre fini + continuer avec un défaut non décidé : refus", () => {
    const r = versCommandeMoteur(accord(accordLivreFini), { etat: accordLivreFini });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/défaut/);
  });

  it("livre fini + continuer, le défaut en attente est décidé dans la commande : accepté", () => {
    const r = versCommandeMoteur(
      accord(accordLivreFini, { defauts: [{ id: "def-001", action: "corriger" }] }),
      { etat: accordLivreFini },
    );
    expect(r.ok).toBe(true);
    if (r.ok && r.commande.commande === "approve-checkpoint") {
      expect(r.commande.defauts).toEqual([{ id: "def-001", action: "corriger" }]);
    }
  });

  it("livre fini + « à revoir » ne demande pas de décision sur les défauts", () => {
    const r = versCommandeMoteur(
      accord(accordLivreFini, { decision: "a_revoir", remarque: "Le chapitre 1 est trop long." }),
      { etat: accordLivreFini },
    );
    expect(r.ok).toBe(true);
  });

  it("refuse une commande qui vise un autre livre", () => {
    const r = versCommandeMoteur(
      { ...accord(accordSommaire), livre: "autre-livre" },
      { etat: accordSommaire },
    );
    expect(r.ok).toBe(false);
  });
});

describe("versCommandeMoteur : refaire un chapitre", () => {
  const chapDe = (e: EtatLivre) => e.chapitres[0];
  const cmdPour = (e: EtatLivre, surcharge: Record<string, unknown> = {}) => ({
    ...entete("refaire_chapitre", e.id),
    chapitre: chapDe(e)?.numero,
    remarque: "Plus d'exemples concrets.",
    empreinte: chapDe(e)?.empreinte,
    ...surcharge,
  });
  const cmd = (surcharge: Record<string, unknown> = {}) => cmdPour(termine, surcharge);

  it("accepté avec le numéro du chapitre (jamais Chapter.position)", () => {
    const r = versCommandeMoteur(cmd(), { etat: termine });
    expect(r.ok).toBe(true);
    if (r.ok && r.commande.commande === "regenerate-chapter") {
      expect(r.commande.numeroChapitre).toBe(chapDe(termine)?.numero);
      expect(r.commande.remarque).toBe("Plus d'exemples concrets.");
    }
  });

  it.each([
    ["terminé", termine],
    ["arrêté", arrete],
    ["crédits épuisés", creditsEpuises],
    ["plafond atteint", plafondAtteint],
    ["en panne", enPanne],
  ])("livre %s : accepté", (_nom, e) => {
    expect(chapDe(e)).toBeDefined();
    expect(versCommandeMoteur(cmdPour(e), { etat: e }).ok).toBe(true);
  });

  it.each([
    ["en cours d'écriture", enCours],
    ["en brouillon", brouillon],
    ["ancien", ancien],
  ])("livre %s : refusé avec une phrase claire", (_nom, e) => {
    const chap = chapDe(e) ?? { numero: 0, empreinte: "a".repeat(64) };
    const r = versCommandeMoteur(
      { ...cmdPour(e), chapitre: chap.numero, empreinte: chap.empreinte },
      { etat: e },
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/chapitre/i);
  });

  it("empreinte périmée ou chapitre inconnu : refus", () => {
    expect(versCommandeMoteur(cmd({ empreinte: "0".repeat(64) }), { etat: termine }).ok).toBe(
      false,
    );
    expect(versCommandeMoteur(cmd({ chapitre: 99 }), { etat: termine }).ok).toBe(false);
  });

  it("la remarque de 5 000 caractères passe intacte", () => {
    const longue = "é".repeat(5000);
    const r = versCommandeMoteur(cmd({ remarque: longue }), { etat: termine });
    expect(r.ok).toBe(true);
    if (r.ok && r.commande.commande === "regenerate-chapter")
      expect(r.commande.remarque).toBe(longue);
  });
});

describe("versCommandeMoteur : arrêter, reprendre, plafond", () => {
  it("arrêter un livre en cours", () => {
    const r = versCommandeMoteur(entete("arreter", enCours.id), { etat: enCours });
    expect(r.ok && r.commande.commande).toBe("pause-run");
  });

  it("arrêter un livre déjà arrêté ou terminé : refus", () => {
    expect(versCommandeMoteur(entete("arreter", arrete.id), { etat: arrete }).ok).toBe(false);
    expect(versCommandeMoteur(entete("arreter", termine.id), { etat: termine }).ok).toBe(false);
  });

  it("reprendre un livre arrêté ou sans crédits", () => {
    expect(versCommandeMoteur(entete("reprendre", arrete.id), { etat: arrete }).ok).toBe(true);
    expect(
      versCommandeMoteur(entete("reprendre", creditsEpuises.id), { etat: creditsEpuises }).ok,
    ).toBe(true);
  });

  it("reprendre un livre qui avance déjà : refus", () => {
    expect(versCommandeMoteur(entete("reprendre", enCours.id), { etat: enCours }).ok).toBe(false);
  });

  it("changer le plafond : conversion exacte en dollars", () => {
    const r = versCommandeMoteur(
      { ...entete("changer_plafond", enCours.id), plafondCentimes: 7505 },
      { etat: enCours },
    );
    expect(r.ok).toBe(true);
    if (r.ok && r.commande.commande === "changer-plafond") {
      expect(r.commande.plafondUsd).toBe("75.05");
      expect(r.commande.langue).toBeNull();
    }
  });

  it("arrêter est une PAUSE, jamais une annulation (D-184, D-194)", () => {
    const r = versCommandeMoteur(entete("arreter", enCours.id), { etat: enCours });
    expect(r.ok && r.commande.commande).not.toBe("cancel-run");
  });

  it("plafond total au-dessus de 1 000 $ refusé ; 1 000 $ pile accepté", () => {
    const trop = versCommandeMoteur(
      { ...entete("changer_plafond", enCours.id), plafondCentimes: 100_001 },
      { etat: enCours },
    );
    expect(trop.ok).toBe(false);
    if (!trop.ok) expect(trop.message).toMatch(/maximum permis/);
    expect(
      versCommandeMoteur(
        { ...entete("changer_plafond", enCours.id), plafondCentimes: 100_000 },
        { etat: enCours },
      ).ok,
    ).toBe(true);
  });

  it("plafond d'une langue au-dessus de 200 $ refusé, 200 $ pile accepté", () => {
    const avecEn = {
      ...enCours,
      langues: [
        {
          code: "en",
          nom: "Anglais",
          etat: "en_cours",
          titreTraduit: null,
          empreinteFrancaisTraduit: null,
          avancement: 0,
          plafondCentimes: 2000,
          depenseCentimes: 0,
          estimationMiseAJourCentimes: null,
          ficheAmazon: null,
        },
      ],
    } as unknown as typeof enCours;
    const demande = (plafondCentimes: number) =>
      versCommandeMoteur(
        { ...entete("changer_plafond", avecEn.id), plafondCentimes, langue: "en" },
        { etat: avecEn },
      );
    expect(demande(20_001).ok).toBe(false);
    expect(demande(20_000).ok).toBe(true);
  });

  it("plafond total plus petit que celui des autres langues : refusé", () => {
    const avecEn = {
      ...enCours,
      langues: [{ code: "en", plafondCentimes: 3000 }],
    } as unknown as typeof enCours;
    const r = versCommandeMoteur(
      { ...entete("changer_plafond", avecEn.id), plafondCentimes: 3000 },
      { etat: avecEn },
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/plus petit que celui des autres langues/);
  });

  it("plafond 0 refusé", () => {
    const r = versCommandeMoteur(
      { ...entete("changer_plafond", enCours.id), plafondCentimes: 0 },
      { etat: enCours },
    );
    expect(r.ok).toBe(false);
  });

  it("plafond d'une langue absente du livre : refus", () => {
    const r = versCommandeMoteur(
      { ...entete("changer_plafond", enCours.id), plafondCentimes: 500, langue: "de" },
      { etat: enCours },
    );
    expect(r.ok).toBe(false);
  });
});

describe("versCommandeMoteur : le reste n'est pas disponible", () => {
  const e = enCours;
  it.each([
    {
      ...entete("commenter", e.id),
      chapitre: 0,
      passage: "p",
      commentaire: "c",
      empreinte: "a".repeat(64),
    },
    {
      ...entete("remplacer_phrase", e.id),
      chapitre: 0,
      avant: "a",
      apres: "b",
      empreinte: "a".repeat(64),
    },
    {
      ...entete("refaire_schema", e.id),
      schema: "sch-001",
      remarque: "r",
      empreinte: "a".repeat(64),
    },
    {
      ...entete("ajouter_langues", e.id),
      langues: [{ code: "en", titreTraduit: null, plafondCentimes: 100 }],
    },
    { ...entete("mettre_langue_a_jour", e.id), langue: "en", empreinte: "a".repeat(64) },
    { ...entete("mettre_biographie_a_jour", e.id), versionFiche: 2 },
    { ...entete("declarer_publication", e.id), lien: "https://exemple.org/livre" },
    { version: 1, id: "cmd-reglages-001", type: "changer_reglages", auteurParDefaut: "Camille" },
  ])("$type répond sans rien lancer", (commande) => {
    const r = versCommandeMoteur(commande, { etat: e });
    expect(r).toEqual({ ok: false, message: MESSAGE_INDISPONIBLE });
    expect(MESSAGE_INDISPONIBLE).toBe("Cette action n'est pas encore disponible.");
  });

  it("une commande invalide ou inconnue est refusée", () => {
    expect(versCommandeMoteur({ type: "n'importe quoi" }, { etat: e }).ok).toBe(false);
    expect(versCommandeMoteur(null, { etat: e }).ok).toBe(false);
  });
});
