import { describe, expect, it } from "vitest";
import { heureDeReprise, statutDuLivre } from "./etat";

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
