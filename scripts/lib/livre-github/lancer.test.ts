import { describe, expect, it } from "vitest";
import { TRIM_FORMAT_IDS } from "@bookforge/fabrication";
import { launchBriefSchema, questionnaireVersLivre } from "@bookforge/shared";
import { briefDepuisLancer } from "./lancer";
import { resumeAvantLancement } from "./resume";

const bio = { texte: "Camille écrit des guides pratiques.", versionFiche: 7 };
const ctx = { biographie: bio };

const lancer = (surcharge: Record<string, unknown> = {}) => ({
  version: 1,
  id: "cmd-lancer-001",
  livre: "livre-001",
  type: "lancer",
  titre: "Dormir mieux, pas plus",
  sousTitre: null,
  auteur: "Camille Exemple",
  sujet: "Retrouver un sommeil réparateur sans médicament",
  lecteur: "Des adultes fatigués, curieux, sans connaissance médicale",
  typeLivre: "guide",
  style: "conversation",
  histoires: ["Une nuit de février où tout a changé."],
  longueurVisee: 40000,
  formatPapier: "6x9",
  paiement: "credits_api",
  plafondCentimes: 6000,
  ...surcharge,
});

const erreurs = (r: ReturnType<typeof briefDepuisLancer>) => (r.ok ? [] : r.erreurs);

describe("briefDepuisLancer : refus nommés (point 3 à 5)", () => {
  it("auteur de plus de 120 caractères : refus nommant l'auteur", () => {
    const r = briefDepuisLancer(lancer({ auteur: "a".repeat(121) }), ctx);
    expect(r.ok).toBe(false);
    expect(erreurs(r).join(" ")).toMatch(/auteur.*120/i);
    expect(erreurs(r).join(" ")).not.toMatch(/invalide \(champs/);
  });

  it("auteur de 120 caractères : accepté", () => {
    expect(briefDepuisLancer(lancer({ auteur: "a".repeat(120) }), ctx).ok).toBe(true);
  });

  it("style de plus de 80 caractères : refus nommant le style", () => {
    const r = briefDepuisLancer(lancer({ style: "s".repeat(81) }), ctx);
    expect(r.ok).toBe(false);
    expect(erreurs(r).join(" ")).toMatch(/style.*80/i);
  });

  it("biographie de plus de 4 000 caractères : refus nommant la biographie", () => {
    const r = briefDepuisLancer(lancer(), {
      biographie: { texte: "b".repeat(4001), versionFiche: 1 },
    });
    expect(r.ok).toBe(false);
    expect(erreurs(r).join(" ")).toMatch(/biographie.*4 000/i);
  });

  it("biographie de 4 000 caractères : acceptée", () => {
    const r = briefDepuisLancer(lancer(), {
      biographie: { texte: "b".repeat(4000), versionFiche: 1 },
    });
    expect(r.ok).toBe(true);
  });

  it("les refus ne recopient pas le texte de l'auteur", () => {
    const r = briefDepuisLancer(lancer({ auteur: "Z".repeat(121) }), ctx);
    expect(erreurs(r).join(" ")).not.toMatch(/ZZZZ/);
  });

  it.each(["titre", "sousTitre"])("%s avec un caractère NUL : refus nommé", (champ) => {
    const r = briefDepuisLancer(lancer({ [champ]: "Dormir\u0000mieux" }), ctx);
    expect(r.ok).toBe(false);
    expect(erreurs(r).join(" ")).toMatch(/NUL/);
    expect(erreurs(r).join(" ")).toMatch(champ === "titre" ? /titre/i : /sous-titre/i);
  });

  it("type de livre hors liste : refus", () => {
    const r = briefDepuisLancer(lancer({ typeLivre: "roman-inconnu" }), ctx);
    expect(r.ok).toBe(false);
    expect(erreurs(r).join(" ")).toMatch(/type de livre/i);
  });

  it("format hors liste : refus", () => {
    const r = briefDepuisLancer(lancer({ formatPapier: "13x13" }), ctx);
    expect(r.ok).toBe(false);
    expect(erreurs(r).join(" ")).toMatch(/format/i);
  });

  it.each([...TRIM_FORMAT_IDS])("format %s : accepté", (formatPapier) => {
    expect(briefDepuisLancer(lancer({ formatPapier }), ctx).ok).toBe(true);
  });

  it.each([
    "essai",
    "guide",
    "marque",
    "technique",
    "prompts",
    "skills",
    "automatisations",
    "workbook",
    "fiction",
  ])("type de livre %s : accepté", (typeLivre) => {
    expect(briefDepuisLancer(lancer({ typeLivre }), ctx).ok).toBe(true);
  });

  it("texte normalisé une seule fois : le bref garde la forme NFC que l'empreinte a vue", () => {
    const decompose = "Cafe\u0301 du matin";
    const compose = "Caf\u00e9 du matin";
    const r = briefDepuisLancer(lancer({ sujet: decompose, histoires: [decompose] }), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.brief.sujet).toBe(compose);
    expect(r.brief.histoires[0]?.texte).toBe(compose);
    expect(r.options.titre).toBe("Dormir mieux, pas plus");
    const decomposeTitre = briefDepuisLancer(lancer({ titre: "E\u0301te" }), ctx);
    if (decomposeTitre.ok) expect(decomposeTitre.options.titre).toBe("\u00c9te");
  });

  it("la longueur se mesure sur le texte normalisé", () => {
    // 500 « é » décomposés = 1 000 unités, mais 500 caractères une fois normalisés.
    const r = briefDepuisLancer(lancer({ sujet: "e\u0301".repeat(500) }), ctx);
    expect(r.ok).toBe(true);
  });
});

describe("briefDepuisLancer : chaque ligne du tableau d'écarts", () => {
  it("produit un bref valide pour le schéma 2.1", () => {
    const r = briefDepuisLancer(lancer(), ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(launchBriefSchema.safeParse(r.brief).success).toBe(true);
    expect(r.brief.nomAuteur).toBe("Camille Exemple");
    expect(r.brief.biographie).toEqual({ texte: bio.texte, versionFiche: "7" });
  });

  it("refuse 31 histoires (le bref en accepte 30) sans rien tronquer", () => {
    const r = briefDepuisLancer(lancer({ histoires: Array.from({ length: 31 }, () => "x") }), ctx);
    expect(r.ok).toBe(false);
    expect(erreurs(r).join(" ")).toMatch(/accepte 30/);
  });

  it("accepte exactement 30 histoires", () => {
    const r = briefDepuisLancer(lancer({ histoires: Array.from({ length: 30 }, () => "x") }), ctx);
    expect(r.ok).toBe(true);
  });

  it("refuse une histoire de plus de 2 000 caractères en la nommant", () => {
    const r = briefDepuisLancer(lancer({ histoires: ["court", "a".repeat(2001), "b"] }), ctx);
    expect(r.ok).toBe(false);
    expect(erreurs(r).join(" ")).toMatch(/histoire n° 2/i);
    expect(erreurs(r).join(" ")).toMatch(/2 000/);
  });

  it("accepte une histoire d'exactement 2 000 caractères, intacte", () => {
    const longue = "é".repeat(2000);
    const r = briefDepuisLancer(lancer({ histoires: [longue] }), ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.brief.histoires[0]?.texte).toBe(longue);
  });

  it.each(["sujet", "lecteur"])("refuse %s de plus de 500 caractères", (champ) => {
    const r = briefDepuisLancer(lancer({ [champ]: "a".repeat(501) }), ctx);
    expect(r.ok).toBe(false);
    expect(erreurs(r).join(" ")).toMatch(new RegExp(champ));
    expect(erreurs(r).join(" ")).toMatch(/500/);
  });

  it("sujet et lecteur de 2 000 caractères : refus clair, pas de troncature", () => {
    const r = briefDepuisLancer(
      lancer({ sujet: "a".repeat(2000), lecteur: "b".repeat(2000) }),
      ctx,
    );
    expect(r.ok).toBe(false);
    expect(erreurs(r)).toHaveLength(2);
  });

  it("sans promesse : reprend le sujet et le signale", () => {
    const r = briefDepuisLancer(lancer(), ctx);
    if (!r.ok) throw new Error("attendu : ok");
    expect(r.brief.promesse).toBe(r.brief.sujet);
    expect(r.avis.join(" ")).toMatch(/promesse/i);
  });

  it("chaque histoire devient un texte d'origine « auteur »", () => {
    const r = briefDepuisLancer(lancer({ histoires: ["un", "deux"] }), ctx);
    if (!r.ok) throw new Error("attendu : ok");
    expect(r.brief.histoires).toEqual([
      { texte: "un", origine: "auteur" },
      { texte: "deux", origine: "auteur" },
    ]);
  });

  it.each([
    ["credits_api", "api"],
    ["forfait_max", "forfait"],
  ])("paiement %s devient mode %s", (paiement, mode) => {
    const r = briefDepuisLancer(lancer({ paiement }), ctx);
    if (!r.ok) throw new Error("attendu : ok");
    expect(r.brief.mode).toBe(mode);
    expect(r.options.paiement).toBe(mode);
  });

  it("paiement inconnu : refus", () => {
    expect(briefDepuisLancer(lancer({ paiement: "carte" }), ctx).ok).toBe(false);
  });

  it.each([
    [true, "mention-discrete"],
    [false, "aucune"],
    [undefined, "aucune"],
  ])("mentionAxionIa %s devient brand %s", (mention, brand) => {
    const r = briefDepuisLancer(lancer({ mentionAxionIa: mention }), ctx);
    if (!r.ok) throw new Error("attendu : ok");
    expect(r.options.brand).toBe(brand);
  });

  it("versionFiche nombre devient texte", () => {
    const r = briefDepuisLancer(lancer(), { biographie: { texte: "bio", versionFiche: 12 } });
    if (!r.ok) throw new Error("attendu : ok");
    expect(r.brief.biographie.versionFiche).toBe("12");
  });

  it("style et livre modèle passent dans le bref", () => {
    const r = briefDepuisLancer(
      lancer({ styleModele: { titre: "Un livre", auteur: "Quelqu'un" } }),
      ctx,
    );
    if (!r.ok) throw new Error("attendu : ok");
    expect(r.brief.style).toEqual({
      cle: "conversation",
      livreModele: { titre: "Un livre", auteur: "Quelqu'un" },
    });
  });
});

describe("briefDepuisLancer : plafond", () => {
  it.each([
    [6000, "60.00"],
    [1, "0.01"],
    [99, "0.99"],
    [100, "1.00"],
    [12345, "123.45"],
    [100_000_000, "1000000.00"],
  ])("%i centimes devient %s", (c, usd) => {
    const r = briefDepuisLancer(lancer({ plafondCentimes: c }), ctx);
    if (!r.ok) throw new Error("attendu : ok");
    expect(r.options.plafondUsd).toBe(usd);
    expect(r.options.plafondCentimes).toBe(c);
  });

  it("plafond absent : 60 $ par défaut", () => {
    const sans = lancer();
    delete (sans as Record<string, unknown>).plafondCentimes;
    const r = briefDepuisLancer(sans, ctx);
    if (!r.ok) throw new Error("attendu : ok");
    expect(r.options.plafondUsd).toBe("60.00");
  });

  it("plafond 0 refusé", () => {
    const r = briefDepuisLancer(lancer({ plafondCentimes: 0 }), ctx);
    expect(r.ok).toBe(false);
    expect(erreurs(r).join(" ")).toMatch(/plafond/i);
  });

  it("plafond décimal ou négatif refusé", () => {
    expect(briefDepuisLancer(lancer({ plafondCentimes: 10.5 }), ctx).ok).toBe(false);
    expect(briefDepuisLancer(lancer({ plafondCentimes: -5 }), ctx).ok).toBe(false);
  });
});

describe("briefDepuisLancer : entrées hostiles", () => {
  it("refuse ce qui n'est pas une commande lancer", () => {
    expect(briefDepuisLancer(null, ctx).ok).toBe(false);
    expect(briefDepuisLancer({ type: "arreter" }, ctx).ok).toBe(false);
    expect(briefDepuisLancer("texte", ctx).ok).toBe(false);
  });

  it("garde accents, guillemets et apostrophes à l'identique", () => {
    const sujet = "L'art de « bien dormir » : à l'écoute d'Éloïse, ça marche";
    const r = briefDepuisLancer(
      lancer({ sujet, histoires: ["Elle dit : « Ça m'a sauvée »."] }),
      ctx,
    );
    if (!r.ok) throw new Error("attendu : ok");
    expect(r.brief.sujet).toBe(sujet);
    expect(r.brief.histoires[0]?.texte).toBe("Elle dit : « Ça m'a sauvée ».");
  });

  it("n'écrit jamais d'erreur reprenant le texte de l'auteur", () => {
    const secret = "histoire-très-personnelle-" + "z".repeat(2100);
    const r = briefDepuisLancer(lancer({ histoires: [secret] }), ctx);
    expect(erreurs(r).join(" ")).not.toContain("très-personnelle");
  });
});

describe("resumeAvantLancement", () => {
  const r = briefDepuisLancer(lancer(), ctx);
  if (!r.ok) throw new Error("attendu : ok");
  const resume = resumeAvantLancement(lancer(), r);

  it("porte titre, longueur, paiement, plafond, nombre d'histoires et points de validation", () => {
    expect(resume.titre).toBe("Dormir mieux, pas plus");
    expect(resume.longueurVisee).toBe(40000);
    expect(resume.paiement).toBe("api");
    expect(resume.plafondUsd).toBe("60.00");
    expect(resume.nombreHistoires).toBe(1);
    expect(resume.pointsValidation).toEqual(["sommaire", "debut", "livre_fini"]);
  });

  it("l'empreinte fait 12 caractères hexadécimaux", () => {
    expect(resume.empreinteDemande).toMatch(/^[0-9a-f]{12}$/);
  });

  it("l'empreinte ne dépend ni de l'identifiant ni de l'ordre des clés", () => {
    const a = resumeAvantLancement(lancer(), r).empreinteDemande;
    const b = resumeAvantLancement(lancer({ id: "cmd-autre-002" }), r).empreinteDemande;
    const melangee = Object.fromEntries(Object.entries(lancer()).reverse());
    const c = resumeAvantLancement(melangee, r).empreinteDemande;
    expect(b).toBe(a);
    expect(c).toBe(a);
  });

  it("l'empreinte change dès qu'une histoire change d'une lettre", () => {
    const a = resume.empreinteDemande;
    const b = resumeAvantLancement(
      lancer({ histoires: ["Une nuit de février où tout a changé!"] }),
      r,
    );
    expect(b.empreinteDemande).not.toBe(a);
  });

  it("l'empreinte est stable pour les formes Unicode équivalentes", () => {
    const nfc = lancer({ sujet: "Café" });
    const nfd = lancer({ sujet: "Cafe\u0301" });
    expect(resumeAvantLancement(nfc, r).empreinteDemande).toBe(
      resumeAvantLancement(nfd, r).empreinteDemande,
    );
  });

  it("le résumé ne contient pas le texte des histoires", () => {
    expect(JSON.stringify(resume)).not.toContain("Une nuit de février");
  });
});

describe("place d'Axion-IA.com et promesse (3.3-c, D-189)", () => {
  const brief = (extra: Record<string, unknown>) => {
    const r = briefDepuisLancer(lancer(extra), ctx);
    if (!r.ok) throw new Error(`attendu : ok (${r.erreurs.join(" ")})`);
    return r;
  };

  it.each<[Record<string, unknown>, string, number | undefined]>([
    [{ placeMarque: "aucune" }, "aucune", undefined],
    [{ placeMarque: "fin" }, "mention-discrete", 0],
    [{ placeMarque: "livre" }, "livre-de-marque", undefined],
    [{ mentionAxionIa: true }, "mention-discrete", 0],
    [{ mentionAxionIa: false }, "aucune", undefined],
    [{}, "aucune", undefined],
  ])("%j : brand %s, brandMentions %s, comme le questionnaire", (extra, brand, mentions) => {
    const r = brief(extra);
    expect(r.options.brand).toBe(brand);
    expect(r.options.brandMentions).toBe(mentions);
    expect(r.brief.placeMarque).toBe(
      "placeMarque" in extra ? extra.placeMarque : extra.mentionAxionIa === true ? "fin" : "aucune",
    );
  });

  it.each(["aucune", "fin", "livre"] as const)(
    "la correspondance place %s est celle de questionnaireVersLivre",
    (placeMarque) => {
      const q = questionnaireVersLivre({
        titre: "Un titre",
        type: "guide-pratique",
        style: { cle: "voix-de-l-auteur" },
        sujet: "Un sujet",
        lecteur: "Un lecteur",
        promesse: "Une promesse",
        mode: "api",
        nomAuteur: "Camille",
        biographie: { texte: "Bio", versionFiche: "1" },
        placeMarque,
      } as never);
      const r = brief({ placeMarque });
      expect(r.options.brand).toBe(q.options.brand);
      expect(r.options.brandMentions).toBe(q.options.brandMentions);
    },
  );

  it("place et case contraires : refus clair", () => {
    const r = briefDepuisLancer(lancer({ placeMarque: "fin", mentionAxionIa: false }), ctx);
    expect(r.ok).toBe(false);
    expect(erreurs(r).join(" ")).toMatch(/Axion-IA/);
  });

  it("sans promesse : le sujet sert de promesse, l'avis reste", () => {
    const r = brief({});
    expect(r.brief.promesse).toBe(r.brief.sujet);
    expect(r.avis.join(" ")).toMatch(/promesse/i);
  });

  it("promesse donnée : passe telle quelle au bref, sans avis", () => {
    const r = brief({ promesse: "Négocier un tarif sans s'excuser." });
    expect(r.brief.promesse).toBe("Négocier un tarif sans s'excuser.");
    expect(r.avis.join(" ")).not.toMatch(/promesse/i);
  });

  it("promesse de 500 caractères acceptée, 501 refusée avant le bref", () => {
    expect(briefDepuisLancer(lancer({ promesse: "p".repeat(500) }), ctx).ok).toBe(true);
    expect(briefDepuisLancer(lancer({ promesse: "p".repeat(501) }), ctx).ok).toBe(false);
  });

  it("ancienne commande sans promesse ni place : toujours lue", () => {
    expect(briefDepuisLancer(lancer(), ctx).ok).toBe(true);
  });
});

describe("type de livre : le moteur lit aussi les six types de l'assistant (3.3-c, D-189)", () => {
  it.each([
    ["guide-pratique", "guide"],
    ["business-direct", "guide"],
    ["histoires-et-lecons", "essai"],
    ["principes-de-vie", "essai"],
    ["changer-sa-facon-de-voir", "essai"],
    ["histoire-vraie", "essai"],
    ["guide", "guide"],
    ["essai", "essai"],
  ])("%s devient le moule %s", (typeLivre, moule) => {
    const r = briefDepuisLancer(lancer({ typeLivre }), ctx);
    if (!r.ok) throw new Error(`attendu : ok (${r.erreurs.join(" ")})`);
    expect(r.options.typeLivre).toBe(moule);
  });
  it("un type inconnu reste refusé", () => {
    expect(briefDepuisLancer(lancer({ typeLivre: "roman" }), ctx).ok).toBe(false);
  });
});
