import { describe, expect, it } from "vitest";
import { PHRASE_ARBITRAGE, PHRASE_VALIDATION_HUMAINE } from "@bookforge/shared";
import { enCoursDeFabrication, heureDeReprise, statutDuLivre } from "./etat";

/**
 * L'HEURE DE REPRISE touche au quota Claude (CLAUDE.md : tests obligatoires AVANT
 * implémentation sur ces zones). Elle est affichée telle quelle à l'utilisateur, qui
 * organise sa journée dessus — une heure fausse est pire qu'une absence d'heure.
 */
describe("heureDeReprise — l'heure ANNONCÉE par le service, pas celle de l'incident", () => {
  const maintenant = new Date("2026-08-06T09:20:00Z");

  it("lit l'heure de reprise annoncée, même quand le message porte d'abord l'heure de l'incident", () => {
    // Le message réel du service porte DEUX dates : celle de l'incident, puis celle de la
    // reprise. La version précédente prenait la PREMIÈRE trouvée par une regex maison et
    // annonçait donc « reprise à 09:12 » pour une reprise réelle à 14:30 — l'utilisateur
    // revenait cinq heures trop tôt.
    const motif =
      "429 rate_limit_error at 2026-08-06T09:12:44.512Z — usage limit reached, resets at 2026-08-06T14:30:00Z";
    expect(heureDeReprise(motif, maintenant)?.toISOString()).toBe("2026-08-06T14:30:00.000Z");
  });

  it("n'annonce AUCUNE heure quand elle est déjà passée", () => {
    // Un run figé annonçait chaque jour la reprise de la veille.
    const motif = "usage limit reached, resets at 2026-08-05T14:30:00Z";
    expect(heureDeReprise(motif, maintenant)).toBeNull();
  });

  it("n'annonce aucune heure quand le message n'en porte pas", () => {
    expect(heureDeReprise(null, maintenant)).toBeNull();
    expect(heureDeReprise("Claude usage limit reached.", maintenant)).toBeNull();
    expect(heureDeReprise("resets at bientôt", maintenant)).toBeNull();
  });

  it("refuse une heure absurdement lointaine plutôt que d'endormir le livre", () => {
    // « resets at 9999 » est une date valide pour le langage : sans plafond, l'écran
    // annoncerait une reprise dans huit mille ans avec le plus grand sérieux.
    expect(heureDeReprise("resets at 9999", maintenant)).toBeNull();
  });
});

describe("statutDuLivre — le badge de la bibliothèque", () => {
  const run = (patch: Partial<Parameters<typeof statutDuLivre>[0]["run"] & object> = {}) => ({
    status: "running",
    pausedReason: null,
    progression: 0.42,
    steps: [{ stepKey: "E3:chapitre:2", status: "running" }],
    ...patch,
  });

  it("annonce la génération avec sa progression et l'étape en cours", () => {
    const statut = statutDuLivre({ statutLivre: "generating", run: run(), statutEdition: null });
    expect(statut).toEqual({ kind: "generation", progression: 0.42, etape: "E3:chapitre:2" });
  });

  it("distingue les deux pauses, et ne montre l'heure que si le motif en porte une", () => {
    const quota = statutDuLivre({
      statutLivre: "generating",
      run: run({
        status: "paused_quota",
        pausedReason: "usage limit reached, resets at 2099-01-01T10:00:00Z",
      }),
      statutEdition: null,
      maintenant: new Date("2098-12-31T23:00:00Z"),
    });
    expect(quota.kind).toBe("pause-quota");
    expect(
      statutDuLivre({ statutLivre: "x", run: run({ status: "paused_user" }), statutEdition: null })
        .kind,
    ).toBe("pause-utilisateur");
  });

  /**
   * LE DÉFAUT SIGNALÉ PAR L'UTILISATEUR (2026-08-09), sur le premier livre complet du
   * produit : un livre TERMINÉ, arrêté au point de contrôle, s'affichait « En pause —
   * reprise au clic ». C'est l'inverse exact de la vérité : rien n'était en pause, et
   * personne n'avait cliqué — le pipeline était allé au bout et attendait SON auteur.
   *
   * Les motifs de ces tests sont composés avec les phrases de `@bookforge/shared`, celles
   * que le worker écrit vraiment : un test sur une prose recopiée à la main passerait au
   * vert le jour où le worker changerait la sienne.
   */
  it("un point de contrôle atteint se dit « à valider », jamais « en pause »", () => {
    const statut = statutDuLivre({
      statutLivre: "generating",
      run: run({
        status: "paused_user",
        pausedReason: `L'étape CHECKPOINT-FINAL ${PHRASE_VALIDATION_HUMAINE} (ADR-9, docs/06 §2).`,
      }),
      statutEdition: null,
    });
    expect(statut.kind).toBe("a-valider");
  });

  it("une non-convergence du Tribunal se dit « arbitrage », pas « à valider »", () => {
    // Deux attentes humaines, deux gestes : trancher un verdict (écran Qualité) n'est pas
    // valider un livre (point de contrôle). Les confondre envoie sur le mauvais écran.
    const statut = statutDuLivre({
      statutLivre: "generating",
      run: run({
        status: "paused_user",
        pausedReason: `Double jury : J4, J7 refusent le manuscrit assemblé (docs/08 §2.4). ${PHRASE_ARBITRAGE}.`,
      }),
      statutEdition: null,
    });
    expect(statut.kind).toBe("arbitrage");
  });

  it("une pause SANS motif reconnu reste une pause utilisateur", () => {
    // Le repli le moins alarmant : annoncer une validation qui n'est pas demandée
    // enverrait l'auteur chercher un bouton qui n'existe pas.
    const statut = statutDuLivre({
      statutLivre: "generating",
      run: run({ status: "paused_user", pausedReason: "mise en pause depuis la bibliothèque" }),
      statutEdition: null,
    });
    expect(statut.kind).toBe("pause-utilisateur");
  });

  it("un échec porte sa cause, jamais un statut muet", () => {
    const statut = statutDuLivre({
      statutLivre: "generating",
      run: run({ status: "failed", pausedReason: "epubcheck a refusé le fichier" }),
      statutEdition: null,
    });
    expect(statut).toEqual({ kind: "echec", message: "epubcheck a refusé le fichier" });
  });

  it("l'édition qui attend une décision prime sur le brouillon", () => {
    expect(
      statutDuLivre({ statutLivre: "draft", run: null, statutEdition: "awaiting_review" }).kind,
    ).toBe("a-valider");
    expect(statutDuLivre({ statutLivre: "published", run: null, statutEdition: null }).kind).toBe(
      "publie",
    );
    expect(statutDuLivre({ statutLivre: "draft", run: null, statutEdition: null }).kind).toBe(
      "brouillon",
    );
  });
});

describe("enCoursDeFabrication — quand une barre de progression a un sens", () => {
  /**
   * Le défaut d'origine : la barre s'affichait dès que les mots écrits n'atteignaient pas
   * la cible. Un livre TERMINÉ sorti à 5 278 mots pour 8 000 visés annonçait donc « 66 % »
   * sous son badge — « la fabrication est aux deux tiers » d'un livre fini.
   */
  it("montre la barre tant que le livre est EN ROUTE, pause quota comprise", () => {
    // La pause quota n'arrête pas le livre : elle l'attend. Retirer sa barre ferait
    // disparaître l'avancement au moment précis où l'utilisateur se demande où il en est.
    expect(enCoursDeFabrication({ kind: "generation", progression: 0.4, etape: "E3" })).toBe(true);
    expect(enCoursDeFabrication({ kind: "pause-quota", reprise: null })).toBe(true);
    expect(enCoursDeFabrication({ kind: "pause-utilisateur" })).toBe(true);
    expect(enCoursDeFabrication({ kind: "arbitrage" })).toBe(true);
  });

  it("la retire dès que le livre n'avance plus — fini, prêt, publié, en échec", () => {
    // « À valider » veut dire que le pipeline est allé au bout : une barre y annoncerait
    // un travail restant qui n'existe pas.
    expect(enCoursDeFabrication({ kind: "a-valider" })).toBe(false);
    expect(enCoursDeFabrication({ kind: "pret" })).toBe(false);
    expect(enCoursDeFabrication({ kind: "publie" })).toBe(false);
    expect(enCoursDeFabrication({ kind: "brouillon" })).toBe(false);
    // Un échec ne progresse plus : c'est sa CAUSE qui informe, pas un pourcentage figé.
    expect(enCoursDeFabrication({ kind: "echec", message: "epubcheck a refusé" })).toBe(false);
  });
});
