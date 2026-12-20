import { describe, expect, it } from "vitest";
import { factCheckReportSchema, type FactCheckReport, type FactFinding } from "@bookforge/shared";
import { appliquerEditions, extraireEditions } from "../edits.js";
import type { FaitPourPrompt } from "./faits.js";
import {
  datesDe,
  preparerCorrections,
  verifierCorrections,
  type PieceACorriger,
} from "./corrections-faits.js";

const piece = (
  position: number,
  content: string,
  title = `Chapitre ${position}`,
): PieceACorriger => ({
  position,
  kind: "chapitre",
  title,
  content,
});

const fait = (id: string, claim: string, date?: string): FaitPourPrompt => ({
  id,
  claim,
  sourceUrl: `https://exemple.test/${id}`,
  ...(date === undefined ? {} : { date }),
});

const constat = (surcharge: Partial<FactFinding> & { claim: string }): FactFinding => ({
  location: "chapitre 1",
  kind: "nombre",
  status: "contredite",
  severity: "important",
  recommendation: "attenuer",
  note: "note",
  ...surcharge,
});

const rapport = (
  findings: FactFinding[],
  surcharge: Partial<FactCheckReport> = {},
): FactCheckReport => ({
  wordCountBefore: 100,
  wordCountAfter: 100,
  findings,
  unverifiable: [],
  totals: {
    claimsChecked: findings.length,
    sourced: findings.filter((f) => f.status === "sourcee").length,
    orphan: findings.filter((f) => f.status === "orpheline").length,
    contradicted: findings.filter((f) => f.status === "contredite").length,
    imprecise: findings.filter((f) => f.status === "imprecise").length,
  },
  ...surcharge,
});

const FAITS = [fait("f1", "La tour mesure 237 mètres de haut.", "2021-03-04")];
const LIVRE = [
  piece(1, "Introduction du bazar. La tour mesure 273 mètres de haut. Suite du paragraphe."),
];

describe("preparerCorrections : le défaut de W5", () => {
  it("témoin : extraireEditions ignore le rapport, preparerCorrections le corrige", () => {
    const r = factCheckReportSchema.parse(
      rapport([
        constat({
          claim: "La tour mesure 273 mètres de haut.",
          factId: "f1",
          suggestedText: "La tour mesure 237 mètres de haut.",
        }),
      ]),
    );
    expect(extraireEditions(r)).toEqual([]);
    const plan = preparerCorrections(r, LIVRE, FAITS, "fr");
    expect(plan.corrections).toHaveLength(1);
    expect(plan.corrections[0]?.edition.chapterId).toBe("1");
    expect(plan.nonCorriges).toEqual([]);
  });
});

describe("valeurs", () => {
  const avec = (suggestedText: string, faits = FAITS, extra: Partial<FactFinding> = {}) =>
    preparerCorrections(
      rapport([constat({ claim: "La tour mesure 273 mètres de haut.", suggestedText, ...extra })]),
      LIVRE,
      faits,
      "fr",
    );

  it("accepte 237 présent dans le fait", () => {
    expect(avec("La tour mesure 237 mètres de haut.").corrections).toHaveLength(1);
  });
  it("refuse 237 absent de tous les faits", () => {
    const plan = avec("La tour mesure 237 mètres de haut.", [fait("f9", "Rien de chiffré ici.")]);
    expect(plan.corrections).toEqual([]);
    expect(plan.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it("refuse 10 quand le fait dit 100", () => {
    const plan = avec("La tour mesure 10 mètres de haut.", [fait("f2", "Elle mesure 100 mètres.")]);
    expect(plan.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it.each([" ", "\u00a0", "\u202f"])("accepte 1 200 avec l'espace %j", (espace) => {
    const plan = avec(`La tour mesure 1${espace}200 mètres de haut.`, [
      fait("f3", "Elle mesure 1 200 mètres."),
    ]);
    expect(plan.corrections).toHaveLength(1);
  });
  it("traite virgule et point décimaux comme équivalents", () => {
    const plan = avec("La tour mesure 12,5 mètres de haut.", [
      fait("f4", "Elle mesure 12.5 mètres."),
    ]);
    expect(plan.corrections).toHaveLength(1);
  });
  it("se limite au fait désigné par factId", () => {
    const faits = [fait("f1", "Valeur 5."), fait("f2", "La tour mesure 237 mètres.")];
    expect(
      avec("La tour mesure 237 mètres de haut.", faits, { factId: "f1" }).nonCorriges[0]?.motif,
    ).toBe("valeur-absente-des-faits");
    expect(
      avec("La tour mesure 237 mètres de haut.", faits, { factId: "f2" }).corrections,
    ).toHaveLength(1);
  });
  it("refuse un factId inconnu", () => {
    expect(
      avec("La tour mesure 237 mètres de haut.", FAITS, { factId: "zzz" }).nonCorriges[0]?.motif,
    ).toBe("valeur-absente-des-faits");
  });
  it("refuse un mot à majuscule absent des faits et du passage", () => {
    const plan = avec("La tour de Zarbi mesure 237 mètres de haut.");
    expect(plan.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it("accepte un mot à majuscule présent dans le passage d'origine", () => {
    const livre = [piece(1, "Intro. La tour Aldo mesure 273 mètres. Suite.")];
    const plan = preparerCorrections(
      rapport([
        constat({
          claim: "La tour Aldo mesure 273 mètres.",
          suggestedText: "La tour Aldo mesure 237 mètres.",
        }),
      ]),
      livre,
      FAITS,
      "fr",
    );
    expect(plan.corrections).toHaveLength(1);
  });
  it("pour un nom propre, n'accepte que les faits", () => {
    const livre = [piece(1, "Intro. La tour Aldo se visite. Suite.")];
    const r = (s: string) =>
      preparerCorrections(
        rapport([
          constat({ claim: "La tour Aldo se visite.", kind: "nom-propre", suggestedText: s }),
        ]),
        livre,
        [fait("f5", "La tour Berto se visite.")],
        "fr",
      );
    // Troisième passage : « Aldo » est déjà dans le passage, donc jamais nouveau ; un nom
    // inventé reste refusé.
    expect(r("La tour Carlo se visite.").nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
    expect(r("La tour Berto se visite.").corrections).toHaveLength(1);
  });
  it("pose `$&` tel quel", () => {
    const plan = avec("La tour mesure 237 mètres $& de haut.");
    const sortie = appliquerEditions(
      LIVRE as never,
      plan.corrections.map((c) => c.edition),
      { langue: "fr" },
    );
    expect(sortie.updated[0]?.content).toContain("237 mètres $& de haut.");
  });
});

describe("suppression", () => {
  const livre = [piece(1, "Première phrase ici. Phrase fausse du livre. Dernière phrase là.")];
  const supprimer = (claim: string, contenu = livre) =>
    preparerCorrections(
      rapport([constat({ claim, recommendation: "supprimer" })]),
      contenu,
      FAITS,
      "fr",
    );

  it("retire proprement une phrase entière", () => {
    const plan = supprimer("Phrase fausse du livre.");
    expect(plan.corrections).toHaveLength(1);
    const e = plan.corrections[0]!.edition;
    expect(e.after).toBe("");
    const sortie = appliquerEditions(livre as never, [e], { langue: "fr" });
    expect(sortie.updated[0]?.content).toBe("Première phrase ici. Dernière phrase là.");
  });
  it("retire la dernière phrase sans espace traînante", () => {
    const plan = supprimer("Dernière phrase là.");
    const sortie = appliquerEditions(livre as never, [plan.corrections[0]!.edition], {
      langue: "fr",
    });
    expect(sortie.updated[0]?.content).toBe("Première phrase ici. Phrase fausse du livre.");
  });
  it("ne retire pas la moitié d'une phrase", () => {
    const plan = supprimer("fausse du livre.");
    expect(plan.corrections).toEqual([]);
    expect(plan.nonCorriges[0]?.motif).toBe("phrase-incomplete");
  });
  it("ne retire pas la seule phrase d'un paragraphe", () => {
    const seul = [piece(1, "Un.\n\nSeule phrase du paragraphe.\n\nTrois.")];
    expect(supprimer("Seule phrase du paragraphe.", seul).nonCorriges[0]?.motif).toBe(
      "phrase-incomplete",
    );
  });
});

describe("localisation", () => {
  const deux = [
    piece(1, "Intro. Le chiffre 5 revient. Suite.", "Alpha"),
    piece(2, "Autre intro. Le chiffre 5 revient. Suite.", "Beta"),
  ];
  const f = (location: string) =>
    constat({
      claim: "Le chiffre 5 revient.",
      location,
      suggestedText: "Le chiffre 6 revient.",
    });
  const faits = [fait("f6", "Le chiffre 6 revient.")];

  it("choisit la pièce par location quand le passage est en double", () => {
    const plan = preparerCorrections(rapport([f("chapitre 2, paragraphe 1")]), deux, faits, "fr");
    expect(plan.corrections[0]?.position).toBe(2);
  });
  it("signale l'ambiguïté sinon", () => {
    const plan = preparerCorrections(rapport([f("quelque part")]), deux, faits, "fr");
    expect(plan.nonCorriges[0]?.motif).toBe("passage-ambigu");
  });
  it("une occurrence unique l'emporte sur location", () => {
    const plan = preparerCorrections(
      rapport([{ ...f("chapitre 1"), claim: "Autre intro.", suggestedText: "Autre intro bis." }]),
      deux,
      faits,
      "fr",
    );
    expect(plan.nonCorriges).toEqual([]);
    expect(plan.corrections).toHaveLength(1);
    expect(plan.corrections[0]?.position).toBe(2);
    expect(plan.corrections[0]?.edition.chapterId).toBe("2");
  });
  it("passage introuvable", () => {
    const plan = preparerCorrections(
      rapport([constat({ claim: "Rien de tel.", suggestedText: "x" })]),
      deux,
      faits,
      "fr",
    );
    expect(plan.nonCorriges[0]?.motif).toBe("passage-introuvable");
  });
  it("trouve une apostrophe droite dans claim face à une courbe dans le livre", () => {
    const livre = [piece(1, "Intro. L’éditeur a 5 salariés. Suite.")];
    const plan = preparerCorrections(
      rapport([
        constat({ claim: "L'éditeur a 5 salariés.", suggestedText: "L'éditeur a 6 salariés." }),
      ]),
      livre,
      [fait("f7", "Il a 6 salariés.")],
      "fr",
    );
    expect(plan.corrections).toHaveLength(1);
  });
});

describe("autres refus", () => {
  it("sourcee + conserver : rien", () => {
    const plan = preparerCorrections(
      rapport([
        constat({
          claim: "La tour mesure 273 mètres de haut.",
          status: "sourcee",
          recommendation: "conserver",
        }),
      ]),
      LIVRE,
      FAITS,
      "fr",
    );
    expect(plan).toEqual({ corrections: [], nonCorriges: [], avertissements: [] });
  });
  it("sourcee + supprimer, ou autre statut + conserver : contradictoire", () => {
    const plan = preparerCorrections(
      rapport([
        constat({
          claim: "La tour mesure 273 mètres de haut.",
          status: "sourcee",
          recommendation: "supprimer",
        }),
        constat({
          claim: "Suite du paragraphe.",
          status: "orpheline",
          recommendation: "conserver",
        }),
      ]),
      LIVRE,
      FAITS,
      "fr",
    );
    expect(plan.nonCorriges.map((n) => n.motif)).toEqual([
      "constat-contradictoire",
      "constat-contradictoire",
    ]);
  });
  it("sourcer et attenuer sans proposition", () => {
    const plan = preparerCorrections(
      rapport([
        constat({ claim: "Suite du paragraphe.", recommendation: "sourcer" }),
        constat({ claim: "Introduction du bazar.", recommendation: "attenuer" }),
      ]),
      LIVRE,
      FAITS,
      "fr",
    );
    expect(plan.nonCorriges.map((n) => n.motif)).toEqual(["sans-proposition", "sans-proposition"]);
  });
  it.each([
    ["titre", "# Un titre de 273 pages\n\nTexte."],
    ["tableau", "Texte.\n\n| a | 273 pages |\n| - | - |"],
    ["liste", "Texte.\n\n- Il y a 273 pages"],
    ["citation", "Texte.\n\n> Il y a 273 pages"],
    ["balise", "Texte. Il y a 273 pages {{fig:carte}} ici."],
  ])("zone protégée : %s", (_nom, contenu) => {
    const claim = contenu.includes("{{") ? "Il y a 273 pages {{fig:carte}}" : "273 pages";
    const plan = preparerCorrections(
      rapport([constat({ claim, suggestedText: claim.replace("273", "237") })]),
      [piece(1, contenu)],
      [fait("f8", "Il y a 237 pages.")],
      "fr",
    );
    expect(plan.corrections).toEqual([]);
    expect(plan.nonCorriges[0]?.motif).toBe("zone-protegee");
  });
  it("chevauchement : garde la plus grave, à égalité la première", () => {
    const livre = [piece(1, "Intro. Le total est de 273 pages au cœur du livre. Suite.")];
    const faits = [fait("f9", "Le total est de 237 pages.")];
    const a = constat({
      claim: "Le total est de 273 pages",
      suggestedText: "Le total est de 237 pages",
      severity: "mineur",
    });
    const b = constat({
      claim: "273 pages au cœur du livre",
      suggestedText: "237 pages au cœur du livre",
      severity: "majeur",
    });
    const plan = preparerCorrections(rapport([a, b]), livre, faits, "fr");
    expect(plan.corrections).toHaveLength(1);
    expect(plan.corrections[0]?.constat.severity).toBe("majeur");
    expect(plan.nonCorriges[0]?.motif).toBe("chevauchement");

    const egal = preparerCorrections(
      rapport([
        { ...a, severity: "important" },
        { ...b, severity: "important" },
      ]),
      livre,
      faits,
      "fr",
    );
    expect(egal.corrections[0]?.constat.claim).toBe(a.claim);
  });
  it("unverifiable : non-tranche", () => {
    const plan = preparerCorrections(
      rapport([], { unverifiable: [{ claim: "Truc.", location: "chapitre 1", reason: "flou" }] }),
      LIVRE,
      FAITS,
      "fr",
    );
    expect(plan.nonCorriges).toEqual([
      { claim: "Truc.", location: "chapitre 1", motif: "non-tranche", detail: "flou" },
    ]);
  });
  it("totaux incohérents : avertissement, rien d'autre ne change", () => {
    const r = rapport([], {
      totals: { claimsChecked: 3, sourced: 0, orphan: 2, contradicted: 0, imprecise: 0 },
    });
    const plan = preparerCorrections(r, LIVRE, FAITS, "fr");
    expect(plan.avertissements).toHaveLength(1);
    expect(plan.corrections).toEqual([]);
    expect(plan.nonCorriges).toEqual([]);
  });
  it("ne modifie pas ses entrées", () => {
    const r = rapport([
      constat({
        claim: "La tour mesure 273 mètres de haut.",
        suggestedText: "La tour mesure 237 mètres de haut.",
      }),
    ]);
    const avant = JSON.stringify([r, LIVRE, FAITS]);
    preparerCorrections(r, LIVRE, FAITS, "fr");
    expect(JSON.stringify([r, LIVRE, FAITS])).toBe(avant);
  });
});

describe("verifierCorrections", () => {
  it("plan nul : non_fait", () => {
    expect(verifierCorrections(null, LIVRE, "fr")).toEqual({
      etat: "non_fait",
      restants: [],
      positionsARelire: [],
    });
  });
  it("rapport vide : reussi", () => {
    const plan = preparerCorrections(rapport([]), LIVRE, FAITS, "fr");
    expect(verifierCorrections(plan, LIVRE, "fr")).toEqual({
      etat: "reussi",
      restants: [],
      positionsARelire: [],
    });
  });
  it("bout en bout : préparer, appliquer, vérifier", () => {
    const livre = [
      piece(2, "Autre. Suite."),
      piece(1, "Introduction. La tour mesure 273 mètres de haut. Phrase fausse. Suite."),
    ];
    const r = rapport([
      constat({
        claim: "La tour mesure 273 mètres de haut.",
        suggestedText: "La tour mesure 237 mètres de haut.",
      }),
      constat({ claim: "Phrase fausse.", recommendation: "supprimer", severity: "mineur" }),
    ]);
    const plan = preparerCorrections(r, livre, FAITS, "fr");
    expect(plan.corrections).toHaveLength(2);
    const sortie = appliquerEditions(
      livre as never,
      plan.corrections.map((c) => c.edition),
      { langue: "fr" },
    );
    const apres = livre.map((p) => ({
      ...p,
      content: sortie.updated.find((u) => u.position === p.position)?.content ?? p.content,
    }));
    expect(apres[1]?.content).toBe("Introduction. La tour mesure 237 mètres de haut. Suite.");
    expect(verifierCorrections(plan, apres, "fr")).toEqual({
      etat: "reussi",
      restants: [],
      positionsARelire: [1],
    });
  });
  it("correction absente : echoue", () => {
    const r = rapport([
      constat({
        claim: "La tour mesure 273 mètres de haut.",
        suggestedText: "La tour mesure 237 mètres de haut.",
      }),
    ]);
    const plan = preparerCorrections(r, LIVRE, FAITS, "fr");
    const res = verifierCorrections(plan, LIVRE, "fr");
    expect(res.etat).toBe("echoue");
    expect(res.restants).toHaveLength(1);
    expect(res.positionsARelire).toEqual([]);
  });
  it("un constat non corrigé : echoue", () => {
    const plan = preparerCorrections(
      rapport([], { unverifiable: [{ claim: "x", location: "y", reason: "z" }] }),
      LIVRE,
      FAITS,
      "fr",
    );
    const res = verifierCorrections(plan, LIVRE, "fr");
    expect(res.etat).toBe("echoue");
    expect(res.restants).toHaveLength(1);
  });
  it("nouveau texte contenant l'ancien : seule la présence du nouveau compte", () => {
    const livre = [piece(1, "Intro. Il a 5 chats. Suite.")];
    const r = rapport([constat({ claim: "Il a 5 chats", suggestedText: "Il a 5 chats noirs" })]);
    const plan = preparerCorrections(r, livre, [fait("f", "Il a 5 chats noirs.")], "fr");
    const apres = [piece(1, "Intro. Il a 5 chats noirs. Suite.")];
    expect(verifierCorrections(plan, apres, "fr").etat).toBe("reussi");
    expect(verifierCorrections(plan, livre, "fr").etat).toBe("echoue");
  });
});

describe("PR 56 point 1 : une édition sans effet n'est jamais une correction", () => {
  const livre = [piece(1, "Intro. L’éditeur a 5 salariés. La tour mesure 273 mètres. Suite.")];
  const plan = (claim: string, suggestedText: string) =>
    preparerCorrections(
      rapport([constat({ claim, suggestedText })]),
      livre,
      [fait("f1", "La tour mesure 273 mètres. L’éditeur a 5 salariés.")],
      "fr",
    );

  it("proposition identique au passage : non corrigé, motif sans-effet", () => {
    const p = plan("La tour mesure 273 mètres.", "La tour mesure 273 mètres.");
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges.map((n) => n.motif)).toEqual(["sans-effet"]);
  });
  it("proposition qui ne diffère que par la typographie : idem", () => {
    const p = plan("L'éditeur a 5 salariés.", "L'éditeur a 5 salariés.");
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("sans-effet");
  });
  it("verifierCorrections ne rend jamais reussi pour une édition sans effet", () => {
    const sansEffet = {
      corrections: [
        {
          position: 1,
          edition: {
            chapterId: "1",
            before: "La tour mesure 273 mètres.",
            after: "La tour mesure 273 mètres.",
          },
          constat: constat({ claim: "La tour mesure 273 mètres." }),
        },
      ],
      nonCorriges: [],
      avertissements: [],
    };
    const res = verifierCorrections(sansEffet, livre, "fr");
    expect(res.etat).toBe("echoue");
    expect(res.restants[0]?.motif).toBe("sans-effet");
    expect(res.positionsARelire).toEqual([]);
  });
});

describe("PR 56 point 2 : un nom propre inventé n'entre pas dans le livre", () => {
  const livre = [
    piece(
      1,
      "Début du livre. Dupont a fondé cette école en ville. Le maire a salué M. Martin en public. Il est allé à Paris voir la tour hier. Suite.",
    ),
  ];
  const essai = (
    claim: string,
    suggestedText: string,
    kind: FactFinding["kind"],
    faits: FaitPourPrompt[] = [fait("fx", "L'école est ancienne.")],
  ) => preparerCorrections(rapport([constat({ claim, suggestedText, kind })]), livre, faits, "fr");

  it("« Dupont » → « Zarbi » (nom-propre) : refusé, même en début de phrase", () => {
    const p = essai("Dupont", "Zarbi", "nom-propre");
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it("« M. Zarbi » : le point d'abréviation ne commence pas une phrase", () => {
    for (const kind of ["nom-propre", "citation"] as const) {
      const p = essai("M. Martin", "M. Zarbi", kind);
      expect(p.corrections).toEqual([]);
      expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
    }
  });
  it("« Zarbi a fondé cette école. » : premier mot inventé refusé, même hors nom-propre", () => {
    const p = essai(
      "Dupont a fondé cette école en ville.",
      "Zarbi a fondé cette école en ville.",
      "citation",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it("« Paris » → « Lyon » : refusé, accepté si le fait nomme Lyon", () => {
    const refus = essai("Paris", "Lyon", "nom-propre");
    expect(refus.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
    const refusAilleurs = essai("Paris", "Lyon", "citation");
    expect(refusAilleurs.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
    const ok = essai("Paris", "Lyon", "nom-propre", [fait("f9", "L'école est à Lyon.")]);
    expect(ok.corrections).toHaveLength(1);
  });
  it("un mot courant en début de phrase n'est pas un nom propre", () => {
    const p = essai(
      "Il est allé à Paris voir la tour hier.",
      "Elle est allée à Paris voir la tour hier.",
      "citation",
    );
    expect(p.corrections).toHaveLength(1);
    const q = essai(
      "Il est allé à Paris voir la tour hier.",
      "Il y est allé voir la tour hier.",
      "citation",
    );
    expect(q.corrections).toHaveLength(1);
  });
  it("un début de phrase à majuscule déjà dans le passage reste accepté", () => {
    const p = essai(
      "Dupont a fondé cette école en ville.",
      "Dupont a bâti cette école en ville.",
      "citation",
    );
    expect(p.corrections).toHaveLength(1);
  });
});

describe("PR 56 point 3 : une date se compare entière", () => {
  const livre = [piece(1, "Intro. Le pont a ouvert le 3 mars 2020. Suite.")];
  const CLAIM = "Le pont a ouvert le 3 mars 2020.";
  const essai = (suggestedText: string, faits: FaitPourPrompt[], langue = "fr") =>
    preparerCorrections(rapport([constat({ claim: CLAIM, suggestedText })]), livre, faits, langue);
  const F1 = fait("f1", "Ouverture du pont.", "2021-04-03");
  const refuse = (p: ReturnType<typeof essai>) => {
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  };

  it("accepte jour, mois en lettres et année de la même date du fait", () => {
    expect(essai("Le pont a ouvert le 3 avril 2021.", [F1]).corrections).toHaveLength(1);
  });
  it("refuse un jour qui n'est pas celui du fait", () => {
    refuse(essai("Le pont a ouvert le 4 avril 2021.", [F1]));
  });
  it("refuse le mélange de deux dates du fait", () => {
    const deux = [fait("f1", "Ouverture.", "2021-04-03"), fait("f2", "Fermeture.", "2020-05-04")];
    refuse(essai("Le pont a ouvert le 3 mai 2021.", deux));
    refuse(essai("Le pont a ouvert le 4 avril 2020.", deux));
    expect(essai("Le pont a ouvert le 4 mai 2020.", deux).corrections).toHaveLength(1);
  });
  it("« 03 » et « 3 » sont égaux", () => {
    expect(essai("Le pont a ouvert le 03 avril 2021.", [F1]).corrections).toHaveLength(1);
    expect(
      essai("Le pont a ouvert le 3 avril 2021.", [fait("f1", "x", "2021-04-03")]).corrections,
    ).toHaveLength(1);
  });
  it("une date en chiffres n'est jamais une forme acceptée (quatrième passage)", () => {
    refuse(essai("Le pont a ouvert le 03/04/2021.", [F1]));
    refuse(essai("Le pont a ouvert le 04/03/2021.", [F1]));
  });
  it("refuse une date en chiffres, ambiguë ou non, dans une autre langue", () => {
    const en = livre.map((p) => ({ ...p }));
    const f = (txt: string, faits: FaitPourPrompt[]) =>
      preparerCorrections(
        rapport([constat({ claim: CLAIM, suggestedText: txt })]),
        en,
        faits,
        "en",
      );
    refuse(f("Le pont a ouvert le 03/04/2021.", [F1]));
    refuse(f("Le pont a ouvert le 13/04/2021.", [fait("f1", "x", "2021-04-13")]));
  });
  it("lit les mois anglais en lettres (ordre « month day, year »)", () => {
    const en = (apres: string) =>
      preparerCorrections(
        rapport([constat({ claim: "The bridge opened on March 5, 2020.", suggestedText: apres })]),
        [piece(1, "Intro. The bridge opened on March 5, 2020. Suite.")],
        [fait("f1", "Ouverture du pont.", "2021-04-03")],
        "en",
      );
    expect(en("The bridge opened on April 3, 2021.").corrections).toHaveLength(1);
    refuse(en("The bridge opened on April 4, 2021."));
  });
  it("prend aussi les dates écrites dans le texte du fait", () => {
    const f = fait("f1", "Le pont a ouvert le 3 avril 2021.");
    expect(essai("Le pont a ouvert le 3 avril 2021.", [f]).corrections).toHaveLength(1);
    refuse(essai("Le pont a ouvert le 3 avril 2022.", [f]));
  });
});

describe("PR 56 point 4 : pas de suppression avant une suite en minuscule", () => {
  const supprimer = (contenu: string, claim: string) =>
    preparerCorrections(
      rapport([constat({ claim, recommendation: "supprimer" })]),
      [piece(1, contenu)],
      FAITS,
      "fr",
    );
  it.each([
    ["…", "Intro. Il hésita… puis partit. Suite.", "Il hésita…"],
    ["…", "Intro. Il hésita… « puis partit ». Suite.", "Il hésita…"],
    ["!", "Intro. Stop ! cria-t-il. Suite.", "Stop !"],
    ["?", "Intro. Vraiment ? dit-il. Suite.", "Vraiment ?"],
    ["anglais", 'Intro. "Run away!" she said. Suite.', '"Run away!"'],
  ])("refuse quand la suite commence par une minuscule : %s", (_nom, contenu, claim) => {
    const p = supprimer(contenu, claim);
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("phrase-incomplete");
  });
  it("accepte quand la suite commence par une majuscule", () => {
    expect(
      supprimer("Intro. Il hésita… Puis partit. Suite.", "Il hésita…").corrections,
    ).toHaveLength(1);
    expect(
      supprimer('Intro. "Run away!" She said. Suite.', '"Run away!"').corrections,
    ).toHaveLength(1);
  });
});

describe("PR 56 point 5 : guillemet fermant français", () => {
  it.each([
    ["ordinaire", " "],
    ["insécable", "\u00a0"],
    ["fine", "\u202f"],
  ])("espace %s avant « » » : la phrase citée se supprime", (_nom, e) => {
    const claim = `«${e}Il est parti${e}!${e}»`;
    const livre = [piece(1, `Intro. ${claim} Suite.`)];
    const plan = preparerCorrections(
      rapport([constat({ claim, recommendation: "supprimer" })]),
      livre,
      FAITS,
      "fr",
    );
    expect(plan.nonCorriges).toEqual([]);
    const sortie = appliquerEditions(livre as never, [plan.corrections[0]!.edition], {
      langue: "fr",
    });
    expect(sortie.updated[0]?.content).toBe("Intro. Suite.");
  });
  it.each([
    ["ordinaire", " "],
    ["insécable", "\u00a0"],
    ["fine", "\u202f"],
  ])("espace %s : la phrase qui suit une citation fermée se supprime", (_nom, e) => {
    const livre = [piece(1, `Intro. «${e}Oh${e}!${e}» Phrase fausse. Suite.`)];
    const plan = preparerCorrections(
      rapport([constat({ claim: "Phrase fausse.", recommendation: "supprimer" })]),
      livre,
      FAITS,
      "fr",
    );
    expect(plan.nonCorriges).toEqual([]);
    expect(plan.corrections).toHaveLength(1);
  });
});

describe("PR 56 point 8 : début de pièce", () => {
  it("une phrase qui suit un seul caractère n'est pas un début de phrase", () => {
    const p = preparerCorrections(
      rapport([constat({ claim: "Faux.", recommendation: "supprimer" })]),
      [piece(1, "X Faux. Reste du texte.")],
      FAITS,
      "fr",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("phrase-incomplete");
  });
});

describe("PR 56 point 6 : un chiffre ou une lettre qui touche le passage l'écarte", () => {
  const essai = (contenu: string, claim: string, suggestedText: string, fait_: string) =>
    preparerCorrections(
      rapport([constat({ claim, suggestedText })]),
      [piece(1, contenu)],
      [fait("f1", fait_)],
      "fr",
    );
  it.each([
    [
      "nombre plus long (milliers)",
      "Intro. Il gagne 1 200 euros. Suite.",
      "200 euros",
      "300 euros",
    ],
    [
      "nombre plus long (insécable)",
      "Intro. Il gagne 1\u00a0200 euros. Suite.",
      "200 euros",
      "300 euros",
    ],
    ["chiffre collé avant", "Intro. Il a 15 salariés. Suite.", "5 salariés", "6 salariés"],
    ["chiffre collé après", "Intro. Il a 25 salariés. Suite.", "Il a 2", "Il a 3"],
    ["décimale", "Intro. Il mesure 2,5 mètres. Suite.", "5 mètres", "6 mètres"],
    ["lettre collée avant", "Intro. Un achat récent. Suite.", "chat récent", "chien récent"],
    ["lettre collée après", "Intro. Un chatte noire. Suite.", "Un chat", "Un chien"],
  ])("aucun remplacement : %s", (_nom, contenu, claim, nouveau) => {
    const p = essai(contenu, claim, nouveau, "300 euros 6 salariés 3 chien chien récent");
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("passage-introuvable");
  });
  it("une occurrence écartée ne compte pas dans l'unicité, et seule l'autre est remplacée", () => {
    const livre = [piece(1, "Intro. Il gagne 1 200 euros. Elle gagne 200 euros. Suite.")];
    const p = preparerCorrections(
      rapport([constat({ claim: "200 euros", suggestedText: "300 euros" })]),
      livre,
      [fait("f1", "Elle gagne 300 euros.")],
      "fr",
    );
    expect(p.nonCorriges).toEqual([]);
    const sortie = appliquerEditions(livre as never, [p.corrections[0]!.edition], { langue: "fr" });
    expect(sortie.rejected).toEqual([]);
    expect(sortie.updated[0]?.content).toBe(
      "Intro. Il gagne 1 200 euros. Elle gagne 300 euros. Suite.",
    );
  });
});

describe("PR 56 point 7 : la ponctuation finale reste celle du passage", () => {
  const appliquer = (contenu: string, claim: string, suggestedText: string, kind = "citation") => {
    const livre = [piece(1, contenu)];
    const plan = preparerCorrections(
      rapport([constat({ claim, suggestedText, kind: kind as FactFinding["kind"] })]),
      livre,
      [fait("f1", "La tour mesure 237 mètres.")],
      "fr",
    );
    expect(plan.nonCorriges).toEqual([]);
    const sortie = appliquerEditions(livre as never, [plan.corrections[0]!.edition], {
      langue: "fr",
    });
    return sortie.updated[0]?.content;
  };
  it("passage sans point, proposition avec point : jamais « .. »", () => {
    expect(
      appliquer(
        "Intro. La tour mesure 273 mètres. Suite.",
        "La tour mesure 273 mètres",
        "La tour mesure 237 mètres.",
      ),
    ).toBe("Intro. La tour mesure 237 mètres. Suite.");
  });
  it("passage avec point, proposition sans point : le point n'est pas perdu", () => {
    expect(
      appliquer(
        "Intro. La tour mesure 273 mètres. Suite.",
        "La tour mesure 273 mètres.",
        "La tour mesure 237 mètres",
      ),
    ).toBe("Intro. La tour mesure 237 mètres. Suite.");
  });
  it("garde le « … » ou le « ? » du passage", () => {
    expect(appliquer("Intro. Il hésita… Suite.", "Il hésita…", "Il attendit.")).toBe(
      "Intro. Il attendit… Suite.",
    );
    expect(appliquer("Intro. Il hésita\u202f? Suite.", "Il hésita\u202f?", "Il attendit.")).toBe(
      "Intro. Il attendit\u202f? Suite.",
    );
  });
});

describe("PR 56 point 9 : double application", () => {
  const livre = [piece(1, "Intro. Il a 5 chats. Suite.")];
  const r = rapport([constat({ claim: "Il a 5 chats", suggestedText: "Il a 5 chats noirs" })]);
  const faits = [fait("f", "Il a 5 chats noirs.")];

  it("rejouer le même plan ne change rien", () => {
    const plan = preparerCorrections(r, livre, faits, "fr");
    expect(plan.corrections).toHaveLength(1);
    const edits = plan.corrections.map((c) => c.edition);
    const une = appliquerEditions(livre as never, edits, { langue: "fr" });
    expect(une.updated[0]?.content).toBe("Intro. Il a 5 chats noirs. Suite.");
    const apres = livre.map((p) => ({ ...p, content: une.updated[0]!.content }));
    const deux = appliquerEditions(apres as never, edits, { langue: "fr" });
    expect(deux.updated).toEqual([]);
    expect(deux.applied).toBe(0);
    expect(verifierCorrections(plan, apres, "fr").etat).toBe("reussi");
  });
  it("une pièce qui contient déjà le nouveau texte n'est pas modifiée", () => {
    const deja = [piece(1, "Intro. Il a 5 chats noirs. Suite.")];
    const plan = preparerCorrections(r, deja, faits, "fr");
    expect(plan.corrections).toEqual([]);
    expect(plan.nonCorriges[0]?.motif).toBe("sans-effet");
  });
});

describe("PR 56 point 10 : règles prouvées une à une (voir D-190)", () => {
  const un = (
    contenu: string,
    surcharge: Partial<FactFinding> & { claim: string },
    faits: FaitPourPrompt[] = FAITS,
    langue = "fr",
  ) => preparerCorrections(rapport([constat(surcharge)]), [piece(1, contenu)], faits, langue);

  it("balise {{…}} dans le passage : zone protégée ; à côté d'elle, corrigé", () => {
    const dans = un("Intro. Elle compte 273 pages {{fig:carte}} ici. Suite.", {
      claim: "273 pages {{fig:carte}} ici.",
      suggestedText: "237 pages ici.",
    });
    expect(dans.nonCorriges[0]?.motif).toBe("zone-protegee");
    const cote = un(
      "Intro. Elle compte 273 pages. Suite. {{fig:carte}}",
      {
        claim: "Elle compte 273 pages.",
        suggestedText: "Elle compte 237 pages.",
      },
      [fait("f", "Elle compte 237 pages.")],
    );
    expect(cote.corrections).toHaveLength(1);
  });
  it("balise proposée : zone protégée", () => {
    const p = un(
      "Intro. Il y a 273 pages. Suite.",
      {
        claim: "Il y a 273 pages.",
        suggestedText: "Il y a 237 pages {{fig:carte}}.",
      },
      [fait("f", "Il y a 237 pages.")],
    );
    expect(p.nonCorriges[0]?.motif).toBe("zone-protegee");
  });
  it("saut de ligne proposé : refusé", () => {
    const p = un(
      "Intro. Il y a 273 pages. Suite.",
      {
        claim: "Il y a 273 pages.",
        suggestedText: "Il y a 237 pages.\n\nNouveau paragraphe.",
      },
      [fait("f", "Il y a 237 pages. Nouveau paragraphe.")],
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("zone-protegee");
  });
  it("le champ date du fait fournit l'année seule ; une date entière ne prouve pas l'année", () => {
    const faits = [fait("f", "Ouverture du pont.", "2021")];
    const p = un(
      "Intro. Il a ouvert en 2020. Suite.",
      {
        claim: "Il a ouvert en 2020.",
        suggestedText: "Il a ouvert en 2021.",
      },
      faits,
    );
    expect(p.corrections).toHaveLength(1);
    const q = un(
      "Intro. Il a ouvert en 2020. Suite.",
      {
        claim: "Il a ouvert en 2020.",
        suggestedText: "Il a ouvert en 2022.",
      },
      faits,
    );
    expect(q.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it("verifierCorrections : le nouveau texte présent mais l'ancien resté = echoue", () => {
    const plan = {
      corrections: [
        {
          position: 1,
          edition: { chapterId: "1", before: "Il a 5 chats", after: "Il a 6 chats" },
          constat: constat({ claim: "Il a 5 chats" }),
        },
      ],
      nonCorriges: [],
      avertissements: [],
    };
    const res = verifierCorrections(
      plan,
      [piece(1, "Il a 6 chats. Plus loin : Il a 5 chats.")],
      "fr",
    );
    expect(res.etat).toBe("echoue");
    expect(res.restants[0]?.motif).toBe("passage-introuvable");
  });
  it("positionsARelire : triées, sans doublon", () => {
    const mk = (position: number, avant: string, apres: string) => ({
      position,
      edition: { chapterId: String(position), before: avant, after: apres },
      constat: constat({ claim: avant }),
    });
    const plan = {
      corrections: [
        mk(3, "trois a", "trois b"),
        mk(1, "un a", "un b"),
        mk(3, "trois c", "trois d"),
        mk(2, "deux a", "deux b"),
      ],
      nonCorriges: [],
      avertissements: [],
    };
    const apres = [piece(3, "trois b trois d"), piece(1, "un b"), piece(2, "deux b")];
    const res = verifierCorrections(plan, apres, "fr");
    expect(res.etat).toBe("reussi");
    expect(res.positionsARelire).toEqual([1, 2, 3]);
  });
  it("suppression après une abréviation : refusée", () => {
    const p = un("Intro. Il parle à Dr. Une phrase fausse. Suite.", {
      claim: "Une phrase fausse.",
      recommendation: "supprimer",
    });
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.detail).toContain("abréviation");
  });
  it("une abréviation hors « M. » (« Dr. ») ne commence pas non plus une phrase", () => {
    const livre = [piece(1, "Intro. Le maire a salué Dr. Martin hier. Suite.")];
    const p = preparerCorrections(
      rapport([constat({ claim: "Martin", suggestedText: "Il", kind: "citation" })]),
      livre,
      FAITS,
      "fr",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it("suppression d'un passage à initiale minuscule : refusée", () => {
    const p = un("Intro. une phrase fausse. Suite.", {
      claim: "une phrase fausse.",
      recommendation: "supprimer",
    });
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.detail).toContain("majuscule");
  });
  it("suppression de plusieurs phrases à la fois : refusée", () => {
    const p = un("Intro. Phrase une. Phrase deux. Suite.", {
      claim: "Phrase une. Phrase deux.",
      recommendation: "supprimer",
    });
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.detail).toContain("plusieurs phrases");
  });
  it("passage présent deux fois dans la même pièce : ambigu", () => {
    const p = un(
      "Intro. Il a 5 chats. Milieu. Il a 5 chats. Suite.",
      {
        claim: "Il a 5 chats.",
        suggestedText: "Il a 6 chats.",
      },
      [fait("f", "Il a 6 chats.")],
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("passage-ambigu");
  });
  it("le before posé est unique dans la pièce, même si le passage est une sous-chaîne répétée", () => {
    const livre = [piece(1, "Intro. Il a 15 chats. Il a 5 chats. Suite.")];
    const plan = preparerCorrections(
      rapport([constat({ claim: "5 chats.", suggestedText: "6 chats." })]),
      livre,
      [fait("f", "Il a 6 chats.")],
      "fr",
    );
    expect(plan.corrections).toHaveLength(1);
    const edition = plan.corrections[0]!.edition;
    expect(livre[0]!.content.split(edition.before)).toHaveLength(2);
  });
});

/* ------------------------------------------------- PR 56, second passage */

const sur = (
  contenu: string,
  surcharge: Partial<FactFinding> & { claim: string },
  faits: FaitPourPrompt[],
  langue = "fr",
) => preparerCorrections(rapport([constat(surcharge)]), [piece(1, contenu)], faits, langue);

describe("PR 56 second passage, point 1 : une date inventée ne passe pas", () => {
  const OUVERTE = [fait("d", "Ouverte le 4 mars 2021.")];

  it("« Ouverte en juin » ne devient pas « Ouverte en avril »", () => {
    const p = sur(
      "Intro. Ouverte en juin. Suite.",
      { claim: "Ouverte en juin.", suggestedText: "Ouverte en avril." },
      OUVERTE,
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it("« 4 juin 2020 » réduit à « 2020 » ne devient pas « 4 juin 2021 »", () => {
    const p = sur(
      "Intro. Ouverte le 4 juin 2020. Suite.",
      { claim: "2020", suggestedText: "2021" },
      OUVERTE,
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it("« 4 juin 2019 » avec un passage « 4 juin » ne devient pas « 4 mars 2019 »", () => {
    const p = sur(
      "Intro. Ouverte le 4 juin 2019. Suite.",
      { claim: "4 juin", suggestedText: "4 mars" },
      OUVERTE,
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it("la date entière des faits passe ; un mois seul, même celui des faits, est refusé (troisième passage)", () => {
    const entiere = sur(
      "Intro. Ouverte le 4 juin 2020. Suite.",
      { claim: "4 juin 2020", suggestedText: "4 mars 2021" },
      OUVERTE,
    );
    expect(entiere.corrections).toHaveLength(1);
    const mois = sur(
      "Intro. Ouverte en juin. Suite.",
      { claim: "Ouverte en juin.", suggestedText: "Ouverte en mars." },
      [fait("m", "Ouverte en mars.")],
    );
    expect(mois.corrections).toEqual([]);
    expect(mois.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it.each(["Ouverte en avr.", "Ouverte en Avr.", "Ouverte en janv."])(
    "mois abrégé : « %s » refusé",
    (proposition) => {
      const p = sur(
        "Intro. Ouverte en juin. Suite.",
        { claim: "Ouverte en juin.", suggestedText: proposition },
        OUVERTE,
      );
      expect(p.corrections).toEqual([]);
    },
  );
  it("mois et année seuls : « avril 2021 » refusé quand le fait dit mars 2021", () => {
    const p = sur(
      "Intro. Ouverte en juin 2021. Suite.",
      { claim: "Ouverte en juin 2021.", suggestedText: "Ouverte en avril 2021." },
      OUVERTE,
    );
    expect(p.corrections).toEqual([]);
  });
  it("anglais : « in May » et « in Apr. » comptent, « may » modal non", () => {
    const faits = [fait("e", "It opened on March 4, 2021.")];
    const may = sur(
      "Start. It opened in May. End.",
      { claim: "It opened in May.", suggestedText: "It opened in April." },
      faits,
      "en",
    );
    expect(may.corrections).toEqual([]);
    const apr = sur(
      "Start. It opened in May. End.",
      { claim: "It opened in May.", suggestedText: "It opened in Apr." },
      faits,
      "en",
    );
    expect(apr.corrections).toEqual([]);
    const modal = sur(
      "Start. He may leave, said the old doctor. End.",
      {
        claim: "He may leave, said the old doctor.",
        suggestedText: "He may leave, said the old nurse.",
      },
      [fait("s", "The nurse spoke.")],
      "en",
    );
    expect(modal.corrections).toHaveLength(1);
  });
  it("« Mars » seul, hors contexte de date, n'est pas une date", () => {
    const p = sur(
      "Intro. Mars attaque la Terre avec des rayons verts. Suite.",
      {
        claim: "Mars attaque la Terre avec des rayons verts.",
        suggestedText: "Mars attaque la Terre avec des rayons rouges.",
      },
      [fait("v", "Des rayons rouges.")],
    );
    expect(p.corrections).toHaveLength(1);
  });
  it("un nombre d'une date des faits ne prouve pas un autre nombre", () => {
    const p = sur(
      "Intro. Il a 3 salariés. Suite.",
      { claim: "Il a 3 salariés.", suggestedText: "Il a 4 salariés." },
      OUVERTE,
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it("autre langue : jour ou année à côté d'un mot nouveau, refusé", () => {
    const faits = [fait("a", "Eröffnet am 4. März 2021.")];
    const p = sur(
      "Start. Eröffnet am 4. Juni. Ende.",
      { claim: "Eröffnet am 4. Juni.", suggestedText: "Eröffnet am 4. März." },
      faits,
      "de",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
    const ok = sur(
      "Start. Es gibt 5 Katzen. Ende.",
      { claim: "Es gibt 5 Katzen.", suggestedText: "Es gibt 6 Katzen." },
      [fait("k", "Es gibt 6 Katzen.")],
      "de",
    );
    expect(ok.corrections).toHaveLength(1);
  });
});

describe("PR 56 second passage, point 2 : une atténuation qui raccourcit est posée", () => {
  it("« …, un record mondial » devient « … mètres » (le nouveau texte est un début de l'ancien)", () => {
    const contenu = "Intro. La tour mesure 273 mètres, un record mondial. Suite.";
    const p = sur(
      contenu,
      {
        claim: "La tour mesure 273 mètres, un record mondial",
        suggestedText: "La tour mesure 273 mètres",
      },
      [fait("t", "La tour mesure 273 mètres.")],
    );
    expect(p.nonCorriges).toEqual([]);
    expect(p.corrections).toHaveLength(1);
    const res = appliquerEditions(
      [
        {
          position: 1,
          kind: "chapitre",
          title: "C",
          content: contenu,
          wordCount: 0,
          summary: null,
        },
      ],
      p.corrections.map((c) => c.edition),
    );
    expect(res.updated[0]?.content).toBe("Intro. La tour mesure 273 mètres. Suite.");
  });
  it("le texte déjà en place plus long reste refusé", () => {
    const p = sur(
      "Intro. Il a 5 chats noirs. Suite.",
      { claim: "5 chats", suggestedText: "5 chats noirs" },
      [fait("c", "Il a 5 chats noirs.")],
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("sans-effet");
  });
});

describe("PR 56 second passage, point 3 : guillemets et parenthèses équilibrés dans une suppression", () => {
  const livre = "Intro. « Phrase fausse. Suite saine. » Suite.";
  const supprimer = (contenu: string, claim: string) =>
    sur(contenu, { claim, recommendation: "supprimer" }, FAITS);
  it("guillemet ouvrant seul : refusé", () => {
    const p = supprimer(livre, "« Phrase fausse.");
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("phrase-incomplete");
  });
  it("guillemet fermant seul : refusé", () => {
    const p = supprimer(livre, "Suite saine. »");
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("phrase-incomplete");
  });
  it("guillemets anglais et droits : refusés de même", () => {
    expect(
      supprimer("Intro. “Phrase fausse. Suite saine.” Suite.", "“Phrase fausse.").nonCorriges[0]
        ?.motif,
    ).toBe("phrase-incomplete");
    expect(
      supprimer('Intro. "Phrase fausse. Suite saine." Suite.', '"Phrase fausse.').nonCorriges[0]
        ?.motif,
    ).toBe("phrase-incomplete");
  });
  it("parenthèse ouvrante seule : refusée", () => {
    const p = supprimer("Intro. (Phrase fausse. Suite saine.) Suite.", "(Phrase fausse.");
    expect(p.nonCorriges[0]?.motif).toBe("phrase-incomplete");
  });
  it("une phrase entre guillemets complets reste supprimable", () => {
    const p = supprimer("Intro. « Phrase fausse. » Fin saine.", "« Phrase fausse. »");
    expect(p.corrections).toHaveLength(1);
  });
});

describe("PR 56 second passage, point 4 : mots courants et élisions en début de phrase", () => {
  const F6 = [fait("c", "Il a 6 chats.")];
  const remplacer = (proposition: string) =>
    sur("Intro. Il a 5 chats. Suite.", { claim: "Il a 5 chats.", suggestedText: proposition }, F6);
  it.each(["C'a 6 chats.", "S'il a 6 chats.", "J'ai 6 chats.", "M'a 6 chats.", "T'a 6 chats."])(
    "élision admise : %s",
    (proposition) => {
      expect(remplacer(proposition).corrections).toHaveLength(1);
    },
  );
  it.each(["Qu'il a 6 chats.", "D'abord, 6 chats.", "L'un a 6 chats.", "N'a 6 chats."])(
    "élision admise : %s",
    (proposition) => {
      expect(remplacer(proposition).corrections).toHaveLength(1);
    },
  );
  it.each([
    "Zarbi a 6 chats.",
    "Il a 6 chats et Zarbi.",
    "L'Zarbi a 6 chats.",
    "Qu'Zarbi a 6 chats.",
  ])("« Zarbi » reste refusé : %s", (proposition) => {
    const p = remplacer(proposition);
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
});

describe("PR 56 second passage, point 5 : pas de suppression avant une incise", () => {
  const supprimer = (contenu: string, claim: string, langue = "fr") =>
    sur(contenu, { claim, recommendation: "supprimer" }, FAITS, langue);
  it.each(["—", "–", "-"])("la suite commence par un tiret « %s » : refusé", (tiret) => {
    const p = supprimer(`Intro. Phrase fausse. ${tiret} dit-il. Suite.`, "Phrase fausse.");
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("phrase-incomplete");
  });
  it("citation finissant par « ! » ou « ? » hors français : refusée", () => {
    for (const fin of ["!", "?"]) {
      const p = supprimer(`Start. "Is it false${fin}" She left. End.`, `"Is it false${fin}"`, "en");
      expect(p.corrections).toEqual([]);
      expect(p.nonCorriges[0]?.motif).toBe("phrase-incomplete");
    }
  });
  it("en français, la même citation entre guillemets est supprimable", () => {
    const p = supprimer("Intro. « Est-ce faux ? » Elle partit. Suite.", "« Est-ce faux ? »");
    expect(p.corrections).toHaveLength(1);
  });
  it("hors français, une phrase sans guillemets finissant par « ! » reste supprimable", () => {
    const p = supprimer("Start. It is false! She left. End.", "It is false!", "en");
    expect(p.corrections).toHaveLength(1);
  });
});

describe("PR 56 second passage, point 6 : ponctuation finale ni double ni perdue", () => {
  const faits = [fait("t", "La tour mesure 237 mètres. Il naquit en 45 av. J.-C.")];
  const remplacer = (contenu: string, claim: string, suggestedText: string) =>
    sur(contenu, { claim, suggestedText }, faits);
  it("« 237 mètres. » » suivi d'un point : refusé", () => {
    const p = remplacer(
      "Intro. Il dit « La tour mesure 273 mètres ». Suite.",
      "La tour mesure 273 mètres ».",
      "La tour mesure 237 mètres. »",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("phrase-incomplete");
  });
  it("« J.-C. » dont le point serait perdu : refusé", () => {
    const p = remplacer(
      "Intro. Il naquit en 44 av. J.-C, dit-on. Suite.",
      "Il naquit en 44 av. J.-C",
      "Il naquit en 45 av. J.-C.",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("phrase-incomplete");
  });
  it("une abréviation (« etc. ») conservée quand le passage la finissait déjà", () => {
    const p = sur(
      "Intro. Il a 273 pages, 5 cartes, etc. Suite.",
      { claim: "Il a 273 pages, 5 cartes, etc.", suggestedText: "Il a 237 pages, 5 cartes, etc." },
      [fait("e", "Il a 237 pages, 5 cartes, etc.")],
    );
    expect(p.corrections).toHaveLength(1);
    expect(p.corrections[0]?.edition.after).toContain("etc.");
  });
  it("proposition qui finit par » sans point alors que le passage en avait un : refusée", () => {
    const p = remplacer(
      "Intro. Il dit « La tour mesure 273 mètres. » Suite.",
      "La tour mesure 273 mètres. »",
      "La tour mesure 237 mètres »",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("phrase-incomplete");
  });
  it("même ponctuation et mêmes fermants : posée telle quelle", () => {
    const p = remplacer(
      "Intro. Il dit « La tour mesure 273 mètres. » Suite.",
      "La tour mesure 273 mètres. »",
      "La tour mesure 237 mètres. »",
    );
    expect(p.corrections).toHaveLength(1);
    expect(p.corrections[0]?.edition.after).toMatch(/^La tour mesure 237 mètres\.\s»$/u);
  });
  it("point déjà présent après le passage : pas de double point", () => {
    const p = remplacer(
      "Intro. Il dit La tour mesure 273 mètres.. Suite.",
      "La tour mesure 273 mètres.",
      "La tour mesure 237 mètres.",
    );
    expect(p.corrections).toEqual([]);
  });
});

describe("PR 56 second passage, point 7 : mots composés et intervalles", () => {
  it("« Dupont » n'est pas trouvé dans « Dupont-Martin »", () => {
    const p = sur(
      "Intro. Dupont-Martin a ouvert. Suite.",
      { claim: "Dupont", kind: "nom-propre", suggestedText: "Durand" },
      [fait("n", "Durand a ouvert.")],
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("passage-introuvable");
  });
  it("« 1939 » n'est pas trouvé dans « 1939-1945 »", () => {
    const p = sur(
      "Intro. La guerre de 1939-1945 fut longue. Suite.",
      { claim: "1939", suggestedText: "1940" },
      [fait("g", "La guerre de 1940 fut longue.")],
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("passage-introuvable");
  });
  it("un mot ou un nombre seul, ou séparé par des espaces, reste trouvé", () => {
    const p = sur(
      "Intro. En 1939 - puis en 1945. Suite.",
      { claim: "1939", suggestedText: "1940" },
      [fait("g", "En 1940.")],
    );
    expect(p.corrections).toHaveLength(1);
  });
});

describe("PR 56 second passage, point 8 : bords du passage et date ISO avec heure", () => {
  it("les espaces au début et à la fin du passage cité sont ignorés", () => {
    for (const claim of [" Il a 5 chats. ", "\u00a0Il a 5 chats.\u202f", "\tIl a 5 chats.\n"]) {
      const p = sur("Intro. Il a 5 chats. Suite.", { claim, suggestedText: "Il a 6 chats." }, [
        fait("c", "Il a 6 chats."),
      ]);
      expect(p.nonCorriges).toEqual([]);
      expect(p.corrections).toHaveLength(1);
    }
  });
  it("une date de fait « 2021-03-04T00:00:00Z » est lue", () => {
    const faits = [fait("d", "Ouverture du pont.", "2021-03-04T00:00:00Z")];
    const ok = sur(
      "Intro. Ouvert le 3 mai 2020. Suite.",
      { claim: "3 mai 2020", suggestedText: "4 mars 2021" },
      faits,
    );
    expect(ok.corrections).toHaveLength(1);
    const faux = sur(
      "Intro. Ouvert le 3 mai 2020. Suite.",
      { claim: "3 mai 2020", suggestedText: "4 avril 2021" },
      faits,
    );
    expect(faux.corrections).toEqual([]);
  });
  it("date ISO avec heure et fuseau écrite dans la phrase du fait", () => {
    const faits = [fait("d", "Ouvert le 2021-03-04T10:00:00+01:00.")];
    const ok = sur(
      "Intro. Ouvert le 3 mai 2020. Suite.",
      { claim: "3 mai 2020", suggestedText: "4 mars 2021" },
      faits,
    );
    expect(ok.corrections).toHaveLength(1);
  });
});

describe("PR 56 second passage, point 9 : deux corrections voisines", () => {
  const mk = (claim: string, suggestedText: string) =>
    constat({ claim, suggestedText, kind: "nombre" });
  const livre = [piece(1, "Intro. Il a 5 chats 15 chats. Suite.")];
  const faits = [fait("f", "Il a 6 chats 16 chats.")];

  it("zones élargies qui se touchent : la seconde n'est pas posée, elle est signalée", () => {
    const plan = preparerCorrections(
      rapport([mk("5 chats", "6 chats"), mk("15 chats", "16 chats")]),
      livre,
      faits,
      "fr",
    );
    expect(plan.corrections).toHaveLength(1);
    expect(plan.corrections[0]?.constat.claim).toBe("5 chats");
    expect(plan.nonCorriges).toHaveLength(1);
    expect(plan.nonCorriges[0]?.claim).toBe("15 chats");
    expect(plan.nonCorriges[0]?.motif).toBe("chevauchement");
  });
  it("le plan posé s'applique sans échec et se vérifie « reussi » pour ce qui est posé", () => {
    const plan = preparerCorrections(
      rapport([mk("5 chats", "6 chats"), mk("15 chats", "16 chats")]),
      livre,
      faits,
      "fr",
    );
    const res = appliquerEditions(
      [{ ...livre[0]!, wordCount: 0, summary: null }],
      plan.corrections.map((c) => c.edition),
    );
    expect(res.rejected).toEqual([]);
  });
  it("deux corrections éloignées sont posées toutes les deux", () => {
    const plan = preparerCorrections(
      rapport([mk("5 chats", "6 chats"), mk("15 chiens", "16 chiens")]),
      [
        piece(
          1,
          "Intro. Il a 5 chats. Plus loin, au milieu de rien du tout, il a 15 chiens. Suite.",
        ),
      ],
      [fait("f", "Il a 6 chats et 16 chiens.")],
      "fr",
    );
    expect(plan.corrections).toHaveLength(2);
  });
});

describe("PR 56 second passage, point 10 : tests qui rougissent quand on retire leur règle", () => {
  it("date en chiffres ambiguë (03/04/2021) hors français : refusée, motif valeur-absente", () => {
    const faits = [fait("d", "The bridge opened on 3 April 2021.")];
    const p = sur(
      "Start. The bridge opened on 05/06/2020. End.",
      { claim: "05/06/2020", suggestedText: "03/04/2021" },
      faits,
      "en",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
    expect(p.nonCorriges[0]?.detail).toContain("date ou durée à vérifier à la main");
  });
  it("nombre prolongé à droite : « 1 » dans « 1 200 » n'est pas trouvé", () => {
    const p = sur("Intro. Il gagne 1 200 euros. Suite.", { claim: "1", suggestedText: "2" }, [
      fait("g", "Il gagne 2 euros."),
    ]);
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("passage-introuvable");
  });
  it("nombre prolongé à droite par une décimale : « 5 » dans « 5,5 »", () => {
    const p = sur("Intro. Il mesure 5,5 mètres. Suite.", { claim: "5", suggestedText: "6" }, [
      fait("g", "Il mesure 6 mètres."),
    ]);
    expect(p.corrections).toEqual([]);
  });
});

describe("PR 56 troisième passage, point 1 : une seule règle pour les dates", () => {
  const OUVERTE = [fait("d", "Ouverte le 4 mars 2021.")];

  it("datesDe rend les expressions entières, chaque partie pouvant manquer", () => {
    const lectures = (t: string, l = "fr") => datesDe(t, l).map((d) => d.lectures);
    expect(lectures("Ouverte le 4 mars 2021.")).toEqual([[{ j: 4, m: 3, a: 2021 }]]);
    expect(lectures("En mars 2021.")).toEqual([[{ m: 3, a: 2021 }]]);
    expect(lectures("Le 4 juin.")).toEqual([[{ j: 4, m: 6 }]]);
    expect(lectures("Ouverte en juin.")).toEqual([[{ m: 6 }]]);
    expect(lectures("Ouverte en 2021.")).toEqual([[{ a: 2021 }]]);
    expect(lectures("Opened on 4 April 2021.", "en")).toEqual([[{ j: 4, m: 4, a: 2021 }]]);
    expect(lectures("Il y a 300 salariés.")).toEqual([]);
  });
  it("une date écrite en chiffres ambiguë a deux lectures hors français", () => {
    expect(datesDe("03/04/2021", "en").map((d) => d.lectures.length)).toEqual([2]);
    expect(datesDe("03/04/2021", "fr").map((d) => d.lectures.length)).toEqual([1]);
  });
  it("« 4 mars » sans année est refusé quand le fait dit « 4 mars 2021 »", () => {
    const p = sur(
      "Intro. Ouverte le 4 juin 2020. Suite.",
      { claim: "4 juin 2020", suggestedText: "4 mars" },
      OUVERTE,
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it("une date mêlant deux faits est refusée ; « en année » passe seulement avec un fait « en année »", () => {
    const deux = [fait("a", "Ouverte le 4 mars 2021."), fait("b", "Fermée le 9 juin 2019.")];
    const melee = sur(
      "Intro. Ouverte le 4 juin 2020. Suite.",
      { claim: "4 juin 2020", suggestedText: "4 juin 2019" },
      deux,
    );
    expect(melee.corrections).toEqual([]);
    const lAnnee = (faits: FaitPourPrompt[]) =>
      sur(
        "Intro. Ouverte en 2020. Suite.",
        { claim: "Ouverte en 2020.", suggestedText: "Ouverte en 2021." },
        faits,
      );
    // Quatrième passage : un fait « 4 mars 2021 » ne prouve pas « en 2021 » (autre forme).
    expect(lAnnee(OUVERTE).corrections).toEqual([]);
    expect(lAnnee([fait("a", "Ouverte en 2021.")]).corrections).toHaveLength(1);
  });
  it("mois + année passe seulement avec un fait « mois année » ; le jour sans l'année non", () => {
    const mars = (faits: FaitPourPrompt[]) =>
      sur(
        "Intro. Ouverte en juin 2020. Suite.",
        { claim: "Ouverte en juin 2020.", suggestedText: "Ouverte en mars 2021." },
        faits,
      );
    expect(mars(OUVERTE).corrections).toEqual([]);
    expect(mars([fait("a", "Ouverte en mars 2021.")]).corrections).toHaveLength(1);
    const jourMois = sur(
      "Intro. Ouverte en juin 2020. Suite.",
      { claim: "Ouverte en juin 2020.", suggestedText: "Ouverte le 4 mars." },
      OUVERTE,
    );
    expect(jourMois.corrections).toEqual([]);
  });
});

describe("PR 56 troisième passage, point 2 : « mars », « mai », « sept », « march », « may »", () => {
  const FAIT = [fait("d", "Ouverte en mars 2021.")];
  it.each([
    ["Il travaille depuis juin.", "Il travaille depuis mars."],
    ["Il travaille depuis juin.", "Il travaille depuis mai."],
    ["Fermé début juin.", "Fermé début mars."],
    ["Ouvert de janvier à juin.", "Ouvert de janvier à mars."],
  ])(
    "en français, « %s » → « %s » : mars et mai minuscules sont toujours un mois",
    (avant, apres) => {
      const p = sur(`Intro. ${avant} Suite.`, { claim: avant, suggestedText: apres }, FAIT);
      expect(p.corrections).toEqual([]);
      expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
    },
  );
  it("« Mars » majuscule compte comme un mois : la porte refuse et signale (quatrième passage)", () => {
    const faits = [fait("m", "Le rayon de Mars vaut 3 390 km.")];
    const ok = sur(
      "Intro. Le rayon de Mars vaut 3 000 km. Suite.",
      {
        claim: "Le rayon de Mars vaut 3 000 km.",
        suggestedText: "Le rayon de Mars vaut 3 390 km.",
      },
      faits,
    );
    expect(ok.corrections).toEqual([]);
    expect(ok.nonCorriges[0]?.detail).toContain("date ou durée à vérifier à la main");
    const mois = sur(
      "Intro. Ouverte le 4 juin 2020. Suite.",
      { claim: "4 juin 2020", suggestedText: "4 Mars 2020" },
      [fait("d", "Ouverte le 4 mars 2021.")],
    );
    expect(mois.corrections).toEqual([]);
  });
  it("« sept » est un mois abrégé, même sans point : « six » vers « sept » est refusé et signalé", () => {
    const amis = sur(
      "Intro. Ils partent en six groupes. Suite.",
      { claim: "en six groupes", suggestedText: "en sept groupes" },
      [fait("g", "Ils partent en sept groupes.")],
    );
    expect(amis.corrections).toEqual([]);
    expect(amis.nonCorriges[0]?.detail).toContain("date ou durée à vérifier à la main");
    const mois = sur(
      "Intro. Ouverte en juin 2020. Suite.",
      { claim: "Ouverte en juin 2020.", suggestedText: "Ouverte en sept 2020." },
      [fait("d", "Ouverte en mars 2021.")],
    );
    expect(mois.corrections).toEqual([]);
  });
  it("en anglais, « march » et « may » comptent aussi comme des mois : refusé et signalé", () => {
    const sans = sur(
      "Start. The army can walk. End.",
      { claim: "The army can walk.", suggestedText: "The army may march." },
      [fait("a", "The army may march.")],
      "en",
    );
    expect(sans.corrections).toEqual([]);
    expect(sans.nonCorriges[0]?.detail).toContain("date ou durée à vérifier à la main");
    for (const mot of ["March", "May"]) {
      const mois = sur(
        "Start. It opened in June. End.",
        { claim: "It opened in June.", suggestedText: `It opened in ${mot}.` },
        [fait("d", "It opened in April 2021.")],
        "en",
      );
      expect(mois.corrections).toEqual([]);
    }
  });
});

describe("PR 56 troisième passage, point 3 : langues autres que le français et l'anglais", () => {
  it("un constat de type date est refusé", () => {
    const p = sur(
      "Start. Die Brücke ist alt. Ende.",
      { claim: "Die Brücke ist alt.", suggestedText: "Die Brücke ist neu.", kind: "date" },
      [fait("d", "Die Brücke ist neu.")],
      "de",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it.each([
    [
      "de",
      "Die Brücke steht seit Juni.",
      "Die Brücke steht seit März.",
      "Die Brücke steht seit März.",
    ],
    ["es", "El puente abre en junio.", "El puente abre en marzo.", "El puente abre en marzo."],
    ["it", "Il ponte apre a giugno.", "Il ponte apre a marzo.", "Il ponte apre a marzo."],
    ["nl", "De brug opent in juni.", "De brug opent in maart.", "De brug opent in maart."],
    ["pt", "A ponte abre em junho.", "A ponte abre em março.", "A ponte abre em março."],
    ["nb", "Brua åpner i juni.", "Brua åpner i mars.", "Brua åpner i mars."],
  ])(
    "%s : un nom de mois dans le passage ou la proposition est refusé",
    (langue, avant, apres, fe) => {
      const p = sur(
        `Start. ${avant} End.`,
        { claim: avant, suggestedText: apres },
        [fait("d", fe)],
        langue,
      );
      expect(p.corrections).toEqual([]);
    },
  );
  it("un mois voisin de la zone remplacée est refusé", () => {
    const p = sur(
      "Start. Im Juni dauerte es 5 Tage. Ende.",
      { claim: "5 Tage", suggestedText: "6 Tage" },
      [fait("d", "Es dauerte 6 Tage.")],
      "de",
    );
    expect(p.corrections).toEqual([]);
  });
  it("une année qui apparaît ou disparaît est refusée, une quantité reste acceptée", () => {
    const annee = sur(
      "Start. Die Brücke wurde 1990 gebaut. Ende.",
      { claim: "Die Brücke wurde 1990 gebaut.", suggestedText: "Die Brücke wurde 2021 gebaut." },
      [fait("d", "Die Brücke wurde 2021 gebaut.")],
      "de",
    );
    expect(annee.corrections).toEqual([]);
    const disparait = sur(
      "Start. Die Brücke wurde 1990 gebaut. Ende.",
      { claim: "Die Brücke wurde 1990 gebaut.", suggestedText: "Die Brücke wurde gebaut." },
      [fait("d", "Die Brücke wurde gebaut.")],
      "de",
    );
    expect(disparait.corrections).toEqual([]);
    expect(
      sur(
        "Start. Wir haben 5 Katzen. Ende.",
        { claim: "5 Katzen", suggestedText: "6 Katzen" },
        [fait("d", "Wir haben 6 Katzen.")],
        "de",
      ).corrections,
    ).toHaveLength(1);
    expect(
      sur(
        "Start. Hay 12 pisos. Suite.",
        { claim: "12 pisos", suggestedText: "15 pisos" },
        [fait("d", "Hay 15 pisos.")],
        "es",
      ).corrections,
    ).toHaveLength(1);
  });
  it("langue inconnue de la table : tout mot nouveau voisin d'un nombre est refusé", () => {
    const nouveau = sur(
      "Start. Han har 5 katter. Slut.",
      { claim: "5 katter", suggestedText: "6 hundar" },
      [fait("d", "Han har 6 hundar.")],
      "sv",
    );
    expect(nouveau.corrections).toEqual([]);
    const meme = sur(
      "Start. Han har 5 katter. Slut.",
      { claim: "5 katter", suggestedText: "6 katter" },
      [fait("d", "Han har 6 katter.")],
      "sv",
    );
    expect(meme.corrections).toHaveLength(1);
    const annee = sur(
      "Start. Han har 5 katter. Slut.",
      { claim: "Han har 5 katter.", suggestedText: "Han har 5 katter sedan 2021." },
      [fait("d", "Han har 5 katter sedan 2021.")],
      "sv",
    );
    expect(annee.corrections).toEqual([]);
  });
});

describe("PR 56 troisième passage, point 4 : une année n'est pas une quantité", () => {
  const OUVERTE = [fait("d", "Ouverte le 4 mars 2021.")];
  it("« 300 salariés » ne devient pas « 2021 salariés »", () => {
    const p = sur(
      "Intro. L'usine compte 300 salariés. Suite.",
      { claim: "300 salariés", suggestedText: "2021 salariés" },
      OUVERTE,
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it("« 4 salariés » n'est pas prouvé par « 4 mars »", () => {
    const p = sur(
      "Intro. L'usine compte 300 salariés. Suite.",
      { claim: "300 salariés", suggestedText: "4 salariés" },
      OUVERTE,
    );
    expect(p.corrections).toEqual([]);
  });
  it("une année qui remplace une année de date est refusée sans fait « en année »", () => {
    const p = sur(
      "Intro. Ouverte en 2020. Suite.",
      { claim: "Ouverte en 2020.", suggestedText: "Ouverte en 2021." },
      OUVERTE,
    );
    expect(p.corrections).toEqual([]);
    const q = sur(
      "Intro. Ouverte en 2020. Suite.",
      { claim: "Ouverte en 2020.", suggestedText: "Ouverte en 2021." },
      [fait("a", "Ouverte en 2021.")],
    );
    expect(q.corrections).toHaveLength(1);
  });
});

describe("PR 56 troisième passage, point 5 : nombres comparés entiers, selon la langue", () => {
  const ville = (claim: string, suggestedText: string, fe: string, langue = "en") =>
    sur(
      "Start. The city has 900,000 residents. End.",
      { claim, suggestedText },
      [fait("v", fe)],
      langue,
    );
  it("« 1,200,000 » est lu d'un seul bloc en anglais", () => {
    const ok = ville(
      "The city has 900,000 residents.",
      "The city has 1,200,000 residents.",
      "The city has 1,200,000 residents.",
    );
    expect(ok.corrections).toHaveLength(1);
  });
  it("« 1,200 residents » ne correspond pas à « 1,200,000 »", () => {
    const p = ville(
      "The city has 900,000 residents.",
      "The city has 1,200 residents.",
      "The city has 1,200,000 residents.",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it("« 1.200 » n'est pas « 1,200 » en anglais", () => {
    const p = ville(
      "The city has 900,000 residents.",
      "The city has 1.200 residents.",
      "The city has 1,200 residents.",
    );
    expect(p.corrections).toEqual([]);
  });
  it("l'espace fine U+2009 est admise entre milliers", () => {
    const p = sur(
      "Intro. La ville compte 900 000 habitants. Suite.",
      { claim: "900 000 habitants", suggestedText: "1\u2009200 habitants" },
      [fait("v", "La ville compte 1 200 habitants.")],
    );
    expect(p.corrections).toHaveLength(1);
  });
});

describe("PR 56 troisième passage, point 6 : un mot déjà dans le passage n'est jamais nouveau", () => {
  it("« Cette école fut fondée par Dupont. » → « …par Durand. » passe, constat nom-propre compris", () => {
    const p = sur(
      "Intro. Cette école fut fondée par Dupont. Suite.",
      {
        claim: "Cette école fut fondée par Dupont.",
        suggestedText: "Cette école fut fondée par Durand.",
        kind: "nom-propre",
      },
      [fait("e", "L'école fut fondée par Durand.")],
    );
    expect(p.corrections).toHaveLength(1);
  });
  it("la majuscule ne compte pas dans la comparaison", () => {
    const p = sur(
      "Intro. Le fondateur, dupont, partit. Suite.",
      {
        claim: "Le fondateur, dupont, partit.",
        suggestedText: "Le fondateur, Dupont, partit.",
        kind: "nom-propre",
      },
      [fait("e", "Rien de pertinent.")],
    );
    expect(p.nonCorriges.map((n) => n.motif)).not.toContain("valeur-absente-des-faits");
  });
  it("« Zarbi » reste refusé partout, nom-propre ou non", () => {
    for (const kind of ["nom-propre", "nombre"] as const) {
      const p = sur(
        "Intro. Cette école fut fondée par Dupont. Suite.",
        {
          claim: "Cette école fut fondée par Dupont.",
          suggestedText: "Cette école fut fondée par Zarbi.",
          kind,
        },
        [fait("e", "L'école fut fondée par Durand.")],
      );
      expect(p.corrections).toEqual([]);
    }
  });
});

describe("PR 56 troisième passage, point 7 : signe et unité", () => {
  const prix = (avant: string, apres: string, fe: string) =>
    sur(`Intro. ${avant} Suite.`, { claim: avant, suggestedText: apres }, [fait("p", fe)]);
  it("un « % » retiré ou ajouté contre un nombre remplacé est refusé s'il n'est pas dans le fait", () => {
    const retire = prix(
      "Le prix a augmenté de 3 %.",
      "Le prix a augmenté de 5.",
      "Le prix a augmenté de 5 %.",
    );
    expect(retire.corrections).toEqual([]);
    expect(retire.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
    const ajoute = prix(
      "Le prix a augmenté de 3 euros.",
      "Le prix a augmenté de 5 %.",
      "Le prix a augmenté de 5 euros.",
    );
    expect(ajoute.corrections).toEqual([]);
  });
  it("le « % » du fait, collé ou séparé, est reconnu", () => {
    for (const ecrit of ["5 %", "5%", "5\u00a0%"]) {
      const p = prix(
        "Le prix a augmenté de 3 %.",
        `Le prix a augmenté de ${ecrit}.`,
        "Le prix a augmenté de 5 %.",
      );
      expect(p.corrections).toHaveLength(1);
    }
  });
  it("un « - » ajouté ou retiré contre un nombre remplacé est refusé s'il n'est pas dans le fait", () => {
    const ajoute = prix("Il fait 5 degrés.", "Il fait -5 degrés.", "Il fait 5 degrés.");
    expect(ajoute.corrections).toEqual([]);
    const retire = prix("Il fait -5 degrés.", "Il fait 5 degrés.", "Il fait -5 degrés.");
    expect(retire.corrections).toEqual([]);
    const garde = prix("Il fait -3 degrés.", "Il fait -5 degrés.", "Il fait -5 degrés.");
    expect(garde.corrections).toHaveLength(1);
  });
  it("le trait d'union d'un intervalle n'est pas un signe", () => {
    const p = sur(
      "Intro. La guerre dura de 1939 à 1945. Suite.",
      { claim: "1939 à 1945", suggestedText: "1939-1945" },
      [fait("g", "La guerre dura de 1939-1945.")],
    );
    expect(p.corrections).toHaveLength(1);
  });
});

describe("PR 56 troisième passage, point 8 : petits défauts", () => {
  it("un point gardé au milieu d'une phrase est refusé : jamais « . et »", () => {
    const p = sur(
      "Intro. Il a eu 273 voix. et de plus beaucoup d'autres. Suite.",
      { claim: "Il a eu 273 voix.", suggestedText: "Il a eu 237 voix." },
      [fait("v", "Il a eu 237 voix.")],
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("phrase-incomplete");
  });
  it("le point d'une abréviation reste admis au milieu d'une phrase", () => {
    const p = sur(
      "Intro. César mourut en 45 av. J.-C. et laissa un empire. Suite.",
      { claim: "en 45 av. J.-C.", suggestedText: "en 44 av. J.-C." },
      [fait("c", "César mourut en 44 av. J.-C.")],
    );
    expect(p.corrections.map((c) => c.edition.after).join()).not.toContain(". et");
  });
  it("guillemets et parenthèses restent équilibrés après un remplacement", () => {
    for (const proposition of ["Il a eu (237 voix.", "Il a eu « 237 voix."]) {
      const p = sur(
        "Intro. Il a eu 273 voix. Suite.",
        { claim: "Il a eu 273 voix.", suggestedText: proposition },
        [fait("v", "Il a eu 237 voix.")],
      );
      expect(p.corrections).toEqual([]);
    }
  });
  it("un mois écrit en forme décomposée (NFD) est lu comme en NFC", () => {
    const nfd = "Ouverte le 4 f\u0065\u0301vrier 2021.";
    expect(datesDe(nfd, "fr").map((d) => d.lectures)).toEqual([[{ j: 4, m: 2, a: 2021 }]]);
    const p = sur(
      "Intro. Ouverte le 4 juin 2020. Suite.",
      { claim: "4 juin 2020", suggestedText: "4 f\u0065\u0301vrier 2021" },
      [fait("d", "Ouverte le 4 février 2021.")],
    );
    expect(p.corrections).toHaveLength(1);
  });
});

describe("PR 56 troisième passage, point 9 : tests de garde", () => {
  it("« Martin » n'est pas trouvé dans « Dupont-Martin »", () => {
    const p = sur(
      "Intro. Il rencontra Dupont-Martin hier. Suite.",
      { claim: "Martin", suggestedText: "Durand" },
      [fait("m", "Durand existe.")],
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("passage-introuvable");
  });
  it("deux corrections dont les zones se recouvrent d'un mot : la seconde n'est pas posée", () => {
    const livre = "Intro. Il a 5 chats noirs et 7 chiens blancs. Suite.";
    const r = rapport([
      constat({ claim: "5 chats noirs", suggestedText: "6 chats noirs", severity: "mineur" }),
      constat({
        claim: "noirs et 7 chiens",
        suggestedText: "noirs et 8 chiens",
        severity: "mineur",
      }),
    ]);
    const p = preparerCorrections(
      r,
      [piece(1, livre)],
      [fait("a", "6 chats noirs et 8 chiens.")],
      "fr",
    );
    expect(p.corrections).toHaveLength(1);
    expect(p.nonCorriges.map((n) => n.motif)).toContain("chevauchement");
  });
});

describe("PR 56 troisième passage, point 10 : saisons et jours en lettres", () => {
  it.each([
    ["Ouverte en hiver.", "Ouverte au printemps."],
    ["Ouverte un lundi.", "Ouverte un mardi."],
    ["Opened in winter.", "Opened in summer."],
    ["Opened on Monday.", "Opened on Tuesday."],
  ])("« %s » → « %s » : nouveau dans la proposition, refusé", (avant, apres) => {
    const langue = /^Opened/.test(avant) ? "en" : "fr";
    const p = sur(
      `Intro. ${avant} Suite.`,
      { claim: avant, suggestedText: apres },
      [fait("d", apres)],
      langue,
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
  });
  it("une saison ou un jour déjà dans le passage reste admis", () => {
    const p = sur(
      "Intro. Ouverte en hiver, le 5 mars 2021. Suite.",
      {
        claim: "Ouverte en hiver, le 5 mars 2021.",
        suggestedText: "Ouverte en hiver, le 4 mars 2021.",
      },
      [fait("d", "Ouverte le 4 mars 2021.")],
    );
    expect(p.corrections).toHaveLength(1);
  });
});

describe("PR 56 quatrième passage : la porte du temps (D-190)", () => {
  const MSG = "date ou durée à vérifier à la main";
  const essai = (avant: string, apres: string, faits: FaitPourPrompt[], langue = "fr") =>
    preparerCorrections(
      rapport([constat({ claim: avant, suggestedText: apres, kind: "nombre" })]),
      [piece(1, avant)],
      faits,
      langue,
    );
  const OUVERT = [fait("o", "Ouvert le 4 mars 2021.")];

  const refus: [string, string, string, FaitPourPrompt[], string?][] = [
    ["le trois mars", "Ouverte le 3 mars 2020.", "Ouverte le trois mars 2021.", OUVERT],
    ["le premier mars", "Ouverte le 3 mars 2020.", "Ouverte le premier mars 2021.", OUVERT],
    ["la veille du", "Ouverte le 3 mars 2020.", "Ouverte la veille du 4 mars 2021.", OUVERT],
    ["fin 2021", "Ouverte le 3 mars 2020.", "Ouverte fin 2021.", OUVERT],
    ["second semestre", "Ouverte le 3 mars 2020.", "Ouverte au second semestre 2021.", OUVERT],
    ["avant 2021", "Ouverte le 3 mars 2020.", "Ouverte avant 2021.", OUVERT],
    ["l'an dernier", "Ouverte le 3 mars 2020.", "Ouverte l'an dernier.", OUVERT],
    ["deux mille vingt", "Ouverte le 3 mars 2020.", "Ouverte en deux mille vingt.", OUVERT],
    [
      "the fifth of March",
      "Opened on March 3, 2020.",
      "Opened on the fifth of March 2021.",
      OUVERT,
      "en",
    ],
    ["late 2021", "Opened on March 3, 2020.", "Opened late 2021.", OUVERT, "en"],
    ["juill. 2021", "Ouverte le 3 mars 2020.", "Ouverte en juill. 2021.", OUVERT],
    ["fév. 2021", "Ouverte le 3 mars 2020.", "Ouverte en fév. 2021.", OUVERT],
    ["in may 2021", "Opened on March 3, 2020.", "Opened in may 2021.", OUVERT, "en"],
    ["début vers fin, sans fait", "Ouverte début 2021.", "Ouverte fin 2021.", [fait("x", "Rien.")]],
    [
      "le 3 et le 5 mai",
      "Ouverte le 5 mai 2020.",
      "Ouverte le 3 et le 5 mai 2021.",
      [fait("s", "3 salles, le 5 mai 2021.")],
    ],
    [
      "du 3 au 5 mai",
      "Ouverte le 5 mai 2020.",
      "Ouverte du 3 au 5 mai 2021.",
      [fait("s", "3 salles, le 5 mai 2021.")],
    ],
    [
      "3-5 mai",
      "Ouverte le 5 mai 2020.",
      "Ouverte le 3-5 mai 2021.",
      [fait("s", "3 salles, le 5 mai 2021.")],
    ],
    ["12/2021", "Elle a 10 salles.", "Elle a 12/2021.", [fait("s", "12 salles.")]],
    [
      "ouvert en 1950",
      "Elle compte 1500 élèves.",
      "Elle est ouverte en 1950.",
      [fait("e", "1950 élèves.")],
    ],
    [
      "2021 élèves",
      "Elle compte 1500 élèves.",
      "Elle compte 2021 élèves.",
      [fait("e", "En 2021.")],
    ],
    [
      "inversées",
      "Ouverte en 1990, fermée en 2001.",
      "Ouverte en 2001, fermée en 1990.",
      [fait("a", "Ouverte en 2001, fermée en 1990.")],
    ],
    [
      "03/04/2021 en avril",
      "Opened on May 5, 2020.",
      "Opened on April 3, 2021.",
      [fait("n", "Opened 03/04/2021.")],
      "en",
    ],
    [
      "03/04/2021 en mars",
      "Opened on May 5, 2020.",
      "Opened on March 4, 2021.",
      [fait("n", "Opened 03/04/2021.")],
      "en",
    ],
    [
      "17e vers 18e siècle",
      "Bâti au 17e siècle.",
      "Bâti au 18e siècle.",
      [fait("s", "Bâti au 18e siècle.")],
    ],
    [
      "xviiie siècle",
      "Bâti au xviie siècle.",
      "Bâti au xviiie siècle.",
      [fait("s", "Bâti au xviiie siècle.")],
    ],
    [
      "1200 av. J.-C.",
      "Fondée en 1200 av. J.-C.",
      "Fondée en 1200.",
      [fait("a", "Fondée en 1200.")],
    ],
    [
      "années 80",
      "Bâti dans les années 70.",
      "Bâti dans les années 80.",
      [fait("a", "80 salles.")],
    ],
    ["il y a 4 ans", "Ouverte il y a 5 ans.", "Ouverte il y a 4 ans.", [fait("a", "4 ans.")]],
    ["en 476", "Fondée en 400.", "Fondée en 476.", [fait("t", "476 tours.")]],
    [
      "oct. vers dic. (es)",
      "Abrió en oct. de 2020.",
      "Abrió en dic. de 2020.",
      [fait("a", "Abrió en dic. de 2020.")],
      "es",
    ],
    [
      "Okt. vers Dez. (de)",
      "Eröffnet im Okt. 2020.",
      "Eröffnet im Dez. 2020.",
      [fait("a", "Eröffnet im Dez. 2020.")],
      "de",
    ],
  ];
  it.each(refus)("refusé : %s", (_nom, avant, apres, faits, langue = "fr") => {
    const p = essai(avant, apres, faits, langue);
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges).toHaveLength(1);
    expect(p.nonCorriges[0]?.motif).toBe("valeur-absente-des-faits");
    expect(p.nonCorriges[0]?.detail).toContain(MSG);
  });

  it("« Mar 9, 2021 » mêle deux faits : un seul morceau change, le détail le dit", () => {
    const p = essai(
      "Opened Mar 4, 2021.",
      "Opened Mar 9, 2021.",
      [fait("a", "Opened Mar 4, 2021."), fait("b", "Closed Mar 9, 2018.")],
      "en",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.detail).toContain("n'est pas entièrement celle d'un fait");
  });

  const accepte: [string, string, string, FaitPourPrompt[], string?][] = [
    [
      "jour mois année",
      "Ouverte le 3 mars 2021.",
      "Ouverte le 4 mars 2021.",
      [fait("o", "Ouverte le 4 mars 2021.")],
    ],
    ["en année", "Ouverte en 2019.", "Ouverte en 2021.", [fait("o", "Ouverte en 2021.")]],
    [
      "mois année",
      "Ouverte en mars 2019.",
      "Ouverte en mars 2021.",
      [fait("o", "Ouverte en mars 2021.")],
    ],
    [
      "ordre anglais",
      "Opened on March 3, 2021.",
      "Opened on March 4, 2021.",
      [fait("o", "Opened on March 4, 2021.")],
      "en",
    ],
    [
      "quantité sans date, même mot",
      "Elle compte 500 élèves.",
      "Elle compte 950 élèves.",
      [fait("e", "950 élèves.")],
    ],
    [
      "nom propre loin d'une date inchangée",
      "Dupont a ouvert l'école à Lyon puis a longtemps attendu, le 3 mars 2021.",
      "Dupont a ouvert l'école à Paris puis a longtemps attendu, le 3 mars 2021.",
      [fait("p", "L'école est à Paris.")],
    ],
  ];
  it.each(accepte)("accepté : %s", (_nom, avant, apres, faits, langue = "fr") => {
    const p = essai(avant, apres, faits, langue);
    expect(p.nonCorriges).toEqual([]);
    expect(p.corrections).toHaveLength(1);
  });
});

describe("PR 56 quatrième passage : borne du chevauchement (point 9 du troisième passage)", () => {
  const livre = [piece(1, "Intro. (5 chats)(15 chiens) Suite.")];
  const faits = [fait("f", "Il a 6 chats et 16 chiens.")];
  const chats = (severity: FactFinding["severity"]) =>
    constat({ claim: "(5 chats)", suggestedText: "(6 chats)", kind: "nombre", severity });
  const chiens = (severity: FactFinding["severity"]) =>
    constat({ claim: "(15 chiens)", suggestedText: "(16 chiens)", kind: "nombre", severity });

  it("zone gardée avant celle qui la suit sans espace : la seconde n'est pas posée", () => {
    const p = preparerCorrections(
      rapport([chats("important"), chiens("mineur")]),
      livre,
      faits,
      "fr",
    );
    expect(p.corrections.map((c) => c.constat.claim)).toEqual(["(5 chats)"]);
    expect(p.nonCorriges.map((n) => n.motif)).toEqual(["chevauchement"]);
  });
  it("zone gardée après celle qui la précède sans espace : la seconde n'est pas posée", () => {
    const p = preparerCorrections(
      rapport([chats("mineur"), chiens("important")]),
      livre,
      faits,
      "fr",
    );
    expect(p.corrections.map((c) => c.constat.claim)).toEqual(["(15 chiens)"]);
    expect(p.nonCorriges.map((n) => n.motif)).toEqual(["chevauchement"]);
  });
});
