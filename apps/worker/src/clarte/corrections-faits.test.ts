import { describe, expect, it } from "vitest";
import { factCheckReportSchema, type FactCheckReport, type FactFinding } from "@bookforge/shared";
import { appliquerEditions, extraireEditions } from "../edits.js";
import type { FaitPourPrompt } from "./faits.js";
import {
  ancrerSansAmbiguite,
  preparerCorrections,
  verifierCorrections,
  type PieceACorriger,
  type PlanCorrections,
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

/**
 * Depuis le sixième passage, seul le fait CITÉ (`factId`) compte : ces anciens tests citent
 * implicitement le premier fait fourni. Les tests sur « aucun fait cité » appellent
 * `preparerCorrections` directement.
 */
const prep = (
  r: FactCheckReport,
  pieces: readonly PieceACorriger[],
  faits: readonly FaitPourPrompt[],
  langue: string,
) =>
  preparerCorrections(
    { ...r, findings: r.findings.map((f) => ({ factId: faits[0]?.id, ...f })) } as FactCheckReport,
    pieces,
    faits,
    langue,
  );

/** Plan écrit à la main : `verifierCorrections` ne dépend pas de la façon dont le plan est fait. */
const planManuel = (
  position: number,
  before: string,
  after: string,
  claim = before,
): PlanCorrections => ({
  corrections: [
    {
      position,
      edition: { chapterId: String(position), before, after },
      constat: constat({ claim, suggestedText: after }),
    },
  ],
  nonCorriges: [],
  avertissements: [],
});

const FAITS = [fait("f1", "La tour mesure Dupont mètres de haut.", "2021-03-04")];
const LIVRE = [
  piece(1, "Introduction du bazar. La tour mesure Dupont  mètres de haut. Suite du paragraphe."),
];

describe("preparerCorrections : le défaut de W5", () => {
  it("témoin : extraireEditions ignore le rapport, preparerCorrections le corrige", () => {
    const r = factCheckReportSchema.parse(
      rapport([
        constat({
          claim: "La tour mesure Dupont  mètres de haut.",
          factId: "f1",
          suggestedText: "La tour mesure Dupont mètres de haut.",
        }),
      ]),
    );
    expect(extraireEditions(r)).toEqual([]);
    const plan = prep(r, LIVRE, FAITS, "fr");
    expect(plan.corrections).toHaveLength(1);
    expect(plan.corrections[0]?.edition.chapterId).toBe("1");
    expect(plan.nonCorriges).toEqual([]);
  });
});

describe("valeurs : ce qui reste automatique et ce qui part à l'auteur (D-190, huitième passage)", () => {
  // Une espace en double : de la typographie pure, seule correction de ce bloc posée sans l'auteur.
  const livreNom = [piece(1, "Introduction. La tour  Dupond est célèbre. Suite du paragraphe.")];
  const avec = (
    claim: string,
    suggestedText: string,
    faits = [fait("f1", "La tour Dupont est célèbre.")],
    extra: Partial<FactFinding> = {},
  ) =>
    preparerCorrections(
      rapport([constat({ claim, kind: "nom-propre", factId: "f1", suggestedText, ...extra })]),
      livreNom,
      faits,
      "fr",
    );
  const NOM = "La tour  Dupond est célèbre.";

  it("la typographie pure est posée seule", () => {
    const plan = avec(NOM, "La tour Dupond est célèbre.");
    expect(plan.corrections).toHaveLength(1);
    expect(plan.nonCorriges).toEqual([]);
  });
  it("un nom propre corrigé d'une lettre, même cité par le fait, part à l'auteur", () => {
    const plan = avec(NOM, "La tour Dupont est célèbre.");
    expect(plan.corrections).toEqual([]);
    expect(plan.nonCorriges[0]?.motif).toBe("a-valider");
  });
  it("un nombre change : à valider, même présent dans le fait cité", () => {
    const plan = preparerCorrections(
      rapport([
        constat({
          claim: "La tour mesure 273 mètres de haut.",
          factId: "f1",
          suggestedText: "La tour mesure 237 mètres de haut.",
        }),
      ]),
      [piece(1, "Introduction du bazar. La tour mesure 273 mètres de haut. Suite.")],
      [fait("f1", "La tour mesure 237 mètres de haut.", "2021-03-04")],
      "fr",
    );
    expect(plan.corrections).toEqual([]);
    expect(plan.nonCorriges).toHaveLength(1);
    expect(plan.nonCorriges[0]?.motif).toBe("a-valider");
  });
  it("aucun fait cité : un nom propre est à valider, phrase du fait « aucun »", () => {
    const plan = preparerCorrections(
      rapport([
        constat({ claim: NOM, kind: "nom-propre", suggestedText: "La tour Dupont est célèbre." }),
      ]),
      livreNom,
      [fait("f1", "La tour Dupont est célèbre.")],
      "fr",
    );
    expect(plan.nonCorriges[0]?.motif).toBe("a-valider");
    expect(plan.nonCorriges[0]?.aValider?.phraseFait).toBe("aucun");
    expect(plan.nonCorriges[0]?.aValider?.factId).toBeUndefined();
  });
  it("aucun fait cité : la typographie reste posée seule", () => {
    const plan = preparerCorrections(
      rapport([constat({ claim: NOM, suggestedText: "La tour Dupond est célèbre." })]),
      livreNom,
      [],
      "fr",
    );
    expect(plan.corrections).toHaveLength(1);
  });
  it("un identifiant de fait inconnu : à valider, aucun fait", () => {
    const plan = avec(NOM, "La tour Dupont est célèbre.", undefined, { factId: "zzz" });
    expect(plan.nonCorriges[0]?.motif).toBe("a-valider");
    expect(plan.nonCorriges[0]?.aValider?.phraseFait).toBe("aucun");
  });
  it("« Dupond » → « Dupont » est à valider, quel que soit le fait désigné", () => {
    const faits = [fait("f1", "Rien ici."), fait("f2", "La tour Dupont est célèbre.")];
    for (const factId of ["f1", "f2"]) {
      expect(
        avec(NOM, "La tour Dupont est célèbre.", faits, { factId }).nonCorriges[0]?.motif,
      ).toBe("a-valider");
    }
  });
  it("langue autre que le français et l'anglais : à valider aussi", () => {
    const plan = preparerCorrections(
      rapport([
        constat({
          claim: NOM,
          kind: "nom-propre",
          factId: "f1",
          suggestedText: "La tour Dupont est célèbre.",
        }),
      ]),
      livreNom,
      [fait("f1", "La tour Dupont est célèbre.")],
      "de",
    );
    expect(plan.nonCorriges[0]?.motif).toBe("a-valider");
  });
  it("le constat à valider porte tous les champs d'un écran avant / après / preuve", () => {
    const plan = avec(NOM, "La tour Zarbi est célèbre.");
    expect(plan.nonCorriges[0]).toMatchObject({
      motif: "a-valider",
      aValider: {
        position: 1,
        passage: NOM,
        proposition: "La tour Zarbi est célèbre.",
        factId: "f1",
        phraseFait: "La tour Dupont est célèbre.",
        source: "https://exemple.test/f1",
      },
    });
  });
  it("un passage introuvable ou une zone protégée garde son motif, jamais à valider", () => {
    const plan = preparerCorrections(
      rapport([constat({ claim: "Rien de tel.", factId: "f1", suggestedText: "x" })]),
      livreNom,
      FAITS,
      "fr",
    );
    expect(plan.nonCorriges[0]?.motif).toBe("passage-introuvable");
  });
  it("une proposition identique au passage reste sans-effet, jamais à valider", () => {
    const plan = avec(NOM, NOM);
    expect(plan.nonCorriges[0]?.motif).toBe("sans-effet");
  });
  it("pose `$&` tel quel", () => {
    const sortie = appliquerEditions(
      livreNom as never,
      [{ chapterId: "1", before: "Dupond est", after: "Dupont $& est" }],
      { langue: "fr" },
    );
    expect(sortie.updated[0]?.content).toContain("Dupont $& est célèbre.");
  });
});

describe("verifierCorrections : un constat à valider n'est jamais « réussi »", () => {
  it("reste dans restants, l'état est echoue tant qu'il n'est pas tranché", () => {
    const livre = [piece(1, "Introduction. La tour Dupont  est célèbre. Suite.")];
    const plan = preparerCorrections(
      rapport([
        constat({
          claim: "La tour Dupont  est célèbre.",
          factId: "f1",
          suggestedText: "La tour Zarbi est célèbre.",
        }),
      ]),
      livre,
      FAITS,
      "fr",
    );
    const res = verifierCorrections(plan, livre, "fr");
    expect(res.etat).toBe("echoue");
    expect(res.restants.map((r) => r.motif)).toEqual(["a-valider"]);
  });
});

describe("suppression", () => {
  const livre = [piece(1, "Première phrase ici. Phrase fausse du livre. Dernière phrase là.")];
  const supprimer = (claim: string, contenu = livre) =>
    prep(rapport([constat({ claim, recommendation: "supprimer" })]), contenu, FAITS, "fr");

  it("retire proprement une phrase entière", () => {
    const plan = supprimer("Phrase fausse du livre.");
    attendAValider(plan, "Phrase fausse du livre.");
    expect(appliquerAValider(livre[0]!.content, plan)).toBe(
      "Première phrase ici. Dernière phrase là.",
    );
  });
  it("retire la dernière phrase sans espace traînante", () => {
    const plan = supprimer("Dernière phrase là.");
    attendAValider(plan, "Dernière phrase là.");
    expect(appliquerAValider(livre[0]!.content, plan)).toBe(
      "Première phrase ici. Phrase fausse du livre.",
    );
  });
  it("ne retire pas la moitié d'une phrase", () => {
    const plan = supprimer("fausse du livre.");
    attendAValider(plan, "fausse du livre.");
  });
  it("ne retire pas la seule phrase d'un paragraphe", () => {
    const seul = [piece(1, "Un.\n\nSeule phrase du paragraphe.\n\nTrois.")];
    attendAValider(supprimer("Seule phrase du paragraphe.", seul), "Seule phrase du paragraphe.");
  });
});

describe("localisation", () => {
  const deux = [
    piece(1, "Intro. Le chiffre  Aldo revient. Suite.", "Alpha"),
    piece(2, "Autre intro. Le chiffre  Aldo revient. Suite. Et  Boris part.", "Beta"),
  ];
  const f = (location: string) =>
    constat({
      claim: "Le chiffre  Aldo revient.",
      location,
      suggestedText: "Le chiffre Aldo revient.",
    });
  const faits = [fait("f6", "Le chiffre Aldi revient. Et Boria part.")];

  it("choisit la pièce par location quand le passage est en double", () => {
    const plan = prep(rapport([f("chapitre 2, paragraphe 1")]), deux, faits, "fr");
    expect(plan.corrections[0]?.position).toBe(2);
  });
  it("signale l'ambiguïté sinon", () => {
    const plan = prep(rapport([f("quelque part")]), deux, faits, "fr");
    expect(plan.nonCorriges[0]?.motif).toBe("passage-ambigu");
  });
  it("une occurrence unique l'emporte sur location", () => {
    const plan = prep(
      rapport([{ ...f("chapitre 1"), claim: "Et  Boris part.", suggestedText: "Et Boris part." }]),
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
    const plan = prep(
      rapport([constat({ claim: "Rien de tel.", suggestedText: "x" })]),
      deux,
      faits,
      "fr",
    );
    expect(plan.nonCorriges[0]?.motif).toBe("passage-introuvable");
  });
  it("trouve une apostrophe droite dans claim face à une courbe dans le livre", () => {
    const livre = [piece(1, "Intro. L’éditeur  Aldo vient. Suite.")];
    const plan = prep(
      rapport([
        constat({ claim: "L'éditeur  Aldo vient.", suggestedText: "L'éditeur Aldo vient." }),
      ]),
      livre,
      [fait("f7", "Il a Aldi salariés.")],
      "fr",
    );
    expect(plan.corrections).toHaveLength(1);
  });
});

describe("autres refus", () => {
  it("sourcee + conserver : rien", () => {
    const plan = prep(
      rapport([
        constat({
          claim: "La tour mesure Dupont  mètres de haut.",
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
    const plan = prep(
      rapport([
        constat({
          claim: "La tour mesure Dupont  mètres de haut.",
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
    const plan = prep(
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
    ["titre", "# Un titre de Dupont  pages\n\nTexte."],
    ["tableau", "Texte.\n\n| a | Dupont  pages |\n| - | - |"],
    ["liste", "Texte.\n\n- Il y a Dupont  pages"],
    ["citation", "Texte.\n\n> Il y a Dupont  pages"],
    ["balise", "Texte. Il y a Dupont  pages {{fig:carte}} ici."],
  ])("zone protégée : %s", (_nom, contenu) => {
    const claim = contenu.includes("{{") ? "Il y a Dupont  pages {{fig:carte}}" : "Dupont  pages";
    const plan = prep(
      rapport([constat({ claim, suggestedText: claim.replace("Dupond", "Dupont") })]),
      [piece(1, contenu)],
      [fait("f8", "Il y a Dupont pages.")],
      "fr",
    );
    expect(plan.corrections).toEqual([]);
    expect(plan.nonCorriges[0]?.motif).toBe("zone-protegee");
  });
  it("chevauchement : garde la plus grave, à égalité la première", () => {
    const livre = [piece(1, "Intro. Le total est de Dupont  pages au cœur du livre. Suite.")];
    const faits = [fait("f9", "Le total est de Dupont pages.")];
    const a = constat({
      claim: "Le total est de Dupont  pages",
      suggestedText: "Le total est de Dupont pages",
      severity: "mineur",
    });
    const b = constat({
      claim: "Dupont  pages au cœur du livre",
      suggestedText: "Dupont pages au cœur du livre",
      severity: "majeur",
    });
    const plan = prep(rapport([a, b]), livre, faits, "fr");
    expect(plan.corrections).toHaveLength(1);
    expect(plan.corrections[0]?.constat.severity).toBe("majeur");
    expect(plan.nonCorriges[0]?.motif).toBe("chevauchement");

    const egal = prep(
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
    const plan = prep(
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
    const plan = prep(r, LIVRE, FAITS, "fr");
    expect(plan.avertissements).toHaveLength(1);
    expect(plan.corrections).toEqual([]);
    expect(plan.nonCorriges).toEqual([]);
  });
  it("ne modifie pas ses entrées", () => {
    const r = rapport([
      constat({
        claim: "La tour mesure Dupont  mètres de haut.",
        suggestedText: "La tour mesure Dupont mètres de haut.",
      }),
    ]);
    const avant = JSON.stringify([r, LIVRE, FAITS]);
    prep(r, LIVRE, FAITS, "fr");
    expect(JSON.stringify([r, LIVRE, FAITS])).toBe(avant);
  });
});

describe("verifierCorrections", () => {
  it("plan nul : non_fait", () => {
    expect(verifierCorrections(null, LIVRE, "fr")).toEqual({
      etat: "non_fait",
      restants: [],
    });
  });
  it("rapport vide : reussi", () => {
    const plan = prep(rapport([]), LIVRE, FAITS, "fr");
    expect(verifierCorrections(plan, LIVRE, "fr")).toEqual({
      etat: "reussi",
      restants: [],
    });
  });
  it("bout en bout : préparer, appliquer, vérifier", () => {
    const livre = [
      piece(2, "Autre. Suite."),
      piece(1, "Introduction. La tour mesure Dupont  mètres de haut.\n\nPhrase fausse. Suite."),
    ];
    const r = rapport([
      constat({
        claim: "La tour mesure Dupont  mètres de haut.",
        suggestedText: "La tour mesure Dupont mètres de haut.",
      }),
      constat({ claim: "Phrase fausse.", recommendation: "supprimer", severity: "mineur" }),
    ]);
    const plan = prep(r, livre, FAITS, "fr");
    expect(plan.corrections).toHaveLength(1);
    attendAValider({ ...plan, corrections: [] }, "Phrase fausse.");
    const sortie = appliquerEditions(
      livre as never,
      plan.corrections.map((c) => c.edition),
      { langue: "fr" },
    );
    const apres = livre.map((p) => ({
      ...p,
      content: sortie.updated.find((u) => u.position === p.position)?.content ?? p.content,
    }));
    expect(apres[1]?.content).toBe(
      "Introduction. La tour mesure Dupont mètres de haut.\n\nPhrase fausse. Suite.",
    );
    // La suppression reste à valider : le plan n'est pas « reussi ».
    const res = verifierCorrections(plan, apres, "fr");
    expect(res.etat).toBe("echoue");
    expect(res.restants.map((r) => r.motif)).toEqual(["a-valider"]);
  });
  it("correction absente : echoue", () => {
    const r = rapport([
      constat({
        claim: "La tour mesure Dupont  mètres de haut.",
        suggestedText: "La tour mesure Dupont mètres de haut.",
      }),
    ]);
    const plan = prep(r, LIVRE, FAITS, "fr");
    const res = verifierCorrections(plan, LIVRE, "fr");
    expect(res.etat).toBe("echoue");
    expect(res.restants).toHaveLength(1);
  });
  it("un constat non corrigé : echoue", () => {
    const plan = prep(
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
    const plan = planManuel(1, "Il a 5 chats", "Il a 5 chats noirs");
    const apres = [piece(1, "Intro. Il a 5 chats noirs. Suite.")];
    expect(verifierCorrections(plan, apres, "fr").etat).toBe("reussi");
    expect(verifierCorrections(plan, livre, "fr").etat).toBe("echoue");
  });
});

describe("PR 56 point 1 : une édition sans effet n'est jamais une correction", () => {
  const livre = [piece(1, "Intro. L’éditeur Aldo vient. La tour mesure Dupont  mètres. Suite.")];
  const plan = (claim: string, suggestedText: string) =>
    prep(
      rapport([constat({ claim, suggestedText })]),
      livre,
      [fait("f1", "La tour mesure Dupont  mètres. L’éditeur Aldo vient.")],
      "fr",
    );

  it("proposition identique au passage : non corrigé, motif sans-effet", () => {
    const p = plan("La tour mesure Dupont  mètres.", "La tour mesure Dupont  mètres.");
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges.map((n) => n.motif)).toEqual(["sans-effet"]);
  });
  it("proposition qui ne diffère que par la typographie : idem", () => {
    const p = plan("L'éditeur Aldo vient.", "L'éditeur Aldo vient.");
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
            before: "La tour mesure Dupont  mètres.",
            after: "La tour mesure Dupont  mètres.",
          },
          constat: constat({ claim: "La tour mesure Dupont  mètres." }),
        },
      ],
      nonCorriges: [],
      avertissements: [],
    };
    const res = verifierCorrections(sansEffet, livre, "fr");
    expect(res.etat).toBe("echoue");
    expect(res.restants[0]?.motif).toBe("sans-effet");
  });
});

describe("PR 56 point 4 : pas de suppression avant une suite en minuscule", () => {
  const supprimer = (contenu: string, claim: string) =>
    prep(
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
  ])("suite en minuscule : à valider, jamais posée seule : %s", (_nom, contenu, claim) => {
    attendAValider(supprimer(contenu, claim), claim);
  });
  it("suite en majuscule : à valider aussi", () => {
    attendAValider(supprimer("Intro. Il hésita… Puis partit. Suite.", "Il hésita…"), "Il hésita…");
    attendAValider(supprimer('Intro. "Run away!" She said. Suite.', '"Run away!"'), '"Run away!"');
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
    const plan = prep(
      rapport([constat({ claim, recommendation: "supprimer" })]),
      livre,
      FAITS,
      "fr",
    );
    attendAValider(plan, claim);
    expect(appliquerAValider(livre[0]!.content, plan)).toBe("Intro. Suite.");
  });
  it.each([
    ["ordinaire", " "],
    ["insécable", "\u00a0"],
    ["fine", "\u202f"],
  ])("espace %s : la phrase qui suit une citation fermée se supprime", (_nom, e) => {
    const livre = [piece(1, `Intro. «${e}Oh${e}!${e}» Phrase fausse. Suite.`)];
    const plan = prep(
      rapport([constat({ claim: "Phrase fausse.", recommendation: "supprimer" })]),
      livre,
      FAITS,
      "fr",
    );
    attendAValider(plan, "Phrase fausse.");
  });
});

describe("PR 56 point 8 : début de pièce", () => {
  it("une phrase qui suit un seul caractère n'est pas un début de phrase", () => {
    const p = prep(
      rapport([constat({ claim: "Faux.", recommendation: "supprimer" })]),
      [piece(1, "X Faux. Reste du texte.")],
      FAITS,
      "fr",
    );
    attendAValider(p, "Faux.");
  });
});

describe("PR 56 point 6 : un chiffre ou une lettre qui touche le passage l'écarte", () => {
  const essai = (contenu: string, claim: string, suggestedText: string, fait_: string) =>
    prep(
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
    const livre = [piece(1, "Intro. Il vit à Paris-Aldo. Elle vit à  Aldo. Suite.")];
    const p = prep(
      rapport([constat({ claim: "à  Aldo", suggestedText: "à Aldo" })]),
      livre,
      [fait("f1", "Elle vit à Aldo.")],
      "fr",
    );
    expect(p.nonCorriges).toEqual([]);
    const sortie = appliquerEditions(livre as never, [p.corrections[0]!.edition], { langue: "fr" });
    expect(sortie.rejected).toEqual([]);
    expect(sortie.updated[0]?.content).toBe("Intro. Il vit à Paris-Aldo. Elle vit à Aldo. Suite.");
  });
});

describe("PR 56 point 7 : la ponctuation finale du passage (dixième passage : à valider, telle quelle)", () => {
  const proposer = (contenu: string, claim: string, suggestedText: string) => {
    const plan = prep(
      rapport([constat({ claim, suggestedText, kind: "citation" })]),
      [piece(1, contenu)],
      [fait("f1", "La tour mesure Dupont mètres. Elle vit Aldi.")],
      "fr",
    );
    expect(plan.corrections).toEqual([]);
    expect(plan.nonCorriges[0]?.motif).toBe("a-valider");
    return plan.nonCorriges[0]?.aValider?.proposition;
  };
  it("passage sans point, proposition avec point, le livre en a déjà un : double point refusé", () => {
    const plan = prep(
      rapport([
        constat({
          claim: "La tour mesure Dupont  mètres",
          suggestedText: "La tour mesure Dupont mètres.",
        }),
      ]),
      [piece(1, "Intro. La tour mesure Dupont  mètres. Suite.")],
      [fait("f1", "La tour mesure Dupont mètres.")],
      "fr",
    );
    expect(plan.corrections).toEqual([]);
    expect(plan.nonCorriges[0]?.motif).toBe("phrase-incomplete");
  });
  it.each(["?", "!", "…"])(
    "onzième passage, point 3 : proposition avec point, le livre a déjà « %s » : refusé",
    (suite) => {
      const plan = prep(
        rapport([
          constat({
            claim: "La tour mesure Dupont  mètres",
            suggestedText: "La tour mesure Dupont mètres.",
          }),
        ]),
        [piece(1, `Intro. La tour mesure Dupont  mètres${suite} Suite.`)],
        [fait("f1", "La tour mesure Dupont mètres.")],
        "fr",
      );
      expect(plan.corrections).toEqual([]);
      expect(plan.nonCorriges[0]?.motif).toBe("phrase-incomplete");
      expect(plan.nonCorriges[0]?.detail).toContain("double ponctuation");
    },
  );
  it("passage sans point, proposition avec point, rien après : proposée telle quelle", () => {
    expect(
      proposer(
        "Intro. La tour mesure Dupont  mètres de haut",
        "La tour mesure Dupont  mètres",
        "La tour mesure Dupont mètres.",
      ),
    ).toBe("La tour mesure Dupont mètres.");
  });
  it("passage avec point, proposition sans point : proposée telle quelle", () => {
    expect(
      proposer(
        "Intro. La tour mesure Dupont  mètres. Suite.",
        "La tour mesure Dupont  mètres.",
        "La tour mesure Dupont mètres",
      ),
    ).toBe("La tour mesure Dupont mètres");
  });
  it("« … » ou « ? » remplacé par un point : proposé tel quel", () => {
    expect(proposer("Intro. Elle  vit Aldo… Suite.", "Elle  vit Aldo…", "Elle vit Aldo.")).toBe(
      "Elle vit Aldo.",
    );
    expect(
      proposer("Intro. Elle  vit Aldo\u202f? Suite.", "Elle  vit Aldo\u202f?", "Elle vit Aldo."),
    ).toBe("Elle vit Aldo.");
  });
});

describe("PR 56 point 9 : double application", () => {
  const livre = [piece(1, "Intro. Il a 5 chats. Suite.")];
  const plan = planManuel(1, "5 chats.", "5 chats noirs.");

  it("rejouer le même plan ne change rien", () => {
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
    const p = prep(
      rapport([constat({ claim: "Il a 5 chats", suggestedText: "Il a 5 chats noirs" })]),
      deja,
      [fait("f", "Il a 5 chats noirs.")],
      "fr",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("sans-effet");
  });
});

describe("PR 56 point 10 : règles prouvées une à une (voir D-190)", () => {
  const un = (
    contenu: string,
    surcharge: Partial<FactFinding> & { claim: string },
    faits: FaitPourPrompt[] = FAITS,
    langue = "fr",
  ) => prep(rapport([constat(surcharge)]), [piece(1, contenu)], faits, langue);

  it("balise {{…}} dans le passage : zone protégée ; à côté d'elle, corrigé", () => {
    const dans = un("Intro. Elle compte Dupont  pages {{fig:carte}} ici. Suite.", {
      claim: "Dupont  pages {{fig:carte}} ici.",
      suggestedText: "Dupont pages ici.",
    });
    expect(dans.nonCorriges[0]?.motif).toBe("zone-protegee");
    const cote = un(
      "Intro. Elle compte Dupont  pages. Suite. {{fig:carte}}",
      {
        claim: "Elle compte Dupont  pages.",
        suggestedText: "Elle compte Dupont pages.",
      },
      [fait("f", "Elle compte Dupont pages.")],
    );
    expect(cote.corrections).toHaveLength(1);
  });
  it("balise proposée : zone protégée", () => {
    const p = un(
      "Intro. Il y a Dupont  pages. Suite.",
      {
        claim: "Il y a Dupont  pages.",
        suggestedText: "Il y a Dupont pages {{fig:carte}}.",
      },
      [fait("f", "Il y a Dupont pages.")],
    );
    expect(p.nonCorriges[0]?.motif).toBe("zone-protegee");
  });
  it("saut de ligne proposé : refusé", () => {
    const p = un(
      "Intro. Il y a Dupont  pages. Suite.",
      {
        claim: "Il y a Dupont  pages.",
        suggestedText: "Il y a Dupont pages.\n\nNouveau paragraphe.",
      },
      [fait("f", "Il y a Dupont pages. Nouveau paragraphe.")],
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("zone-protegee");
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
  it("plusieurs chapitres, plusieurs corrections : toutes vérifiées", () => {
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
  });
  it("suppression après une abréviation : à valider (bords incertains)", () => {
    const p = un("Intro. Il parle à Dr. Une phrase fausse. Suite.", {
      claim: "Une phrase fausse.",
      recommendation: "supprimer",
    });
    attendAValider(p, "Une phrase fausse.");
  });
  it("suppression d'un passage à initiale minuscule : refusée", () => {
    const p = un("Intro. une phrase fausse. Suite.", {
      claim: "une phrase fausse.",
      recommendation: "supprimer",
    });
    attendAValider(p, "une phrase fausse.");
  });
  it("suppression de plusieurs phrases à la fois : refusée", () => {
    const p = un("Intro. Phrase une. Phrase deux. Suite.", {
      claim: "Phrase une. Phrase deux.",
      recommendation: "supprimer",
    });
    attendAValider(p, "Phrase une. Phrase deux.");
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
    const livre = [piece(1, "Intro. Il vit à Sud-Aldo. Il vit à  Aldo. Suite.")];
    const plan = prep(
      rapport([constat({ claim: " Aldo.", suggestedText: " Aldo." })]),
      livre,
      [fait("f", "Il vit à Aldo.")],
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
) => prep(rapport([constat(surcharge)]), [piece(1, contenu)], faits, langue);

describe("PR 56 second passage, point 2 : une atténuation qui raccourcit est posée", () => {
  it("« …, un record mondial » devient « … mètres » : proposé à l'auteur, avec une ancre qui s'applique", () => {
    const contenu = "Intro. La tour mesure Dupont  mètres, un record mondial. Suite.";
    const p = sur(
      contenu,
      {
        claim: "La tour mesure Dupont  mètres, un record mondial",
        suggestedText: "La tour mesure Dupont  mètres",
      },
      [fait("t", "La tour mesure Dupont  mètres.")],
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges).toHaveLength(1);
    expect(p.nonCorriges[0]?.motif).toBe("a-valider");
    const av = p.nonCorriges[0]?.aValider;
    expect(av?.avant).toBe("La tour mesure Dupont  mètres, un record mondial");
    expect(av?.apres).toBe("La tour mesure Dupont  mètres");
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
      [{ chapterId: "1", before: av?.avant ?? "", after: av?.apres ?? "" }],
    );
    expect(res.updated[0]?.content).toBe("Intro. La tour mesure Dupont  mètres. Suite.");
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
  it("guillemet ouvrant seul : à valider", () => {
    attendAValider(supprimer(livre, "« Phrase fausse."), "« Phrase fausse.");
  });
  it("guillemet fermant seul : à valider", () => {
    attendAValider(supprimer(livre, "Suite saine. »"), "Suite saine. »");
  });
  it("guillemets anglais et droits : à valider de même", () => {
    attendAValider(
      supprimer("Intro. “Phrase fausse. Suite saine.” Suite.", "“Phrase fausse."),
      "“Phrase fausse.",
    );
    attendAValider(
      supprimer('Intro. "Phrase fausse. Suite saine." Suite.', '"Phrase fausse.'),
      '"Phrase fausse.',
    );
  });
  it("parenthèse ouvrante seule : à valider", () => {
    attendAValider(
      supprimer("Intro. (Phrase fausse. Suite saine.) Suite.", "(Phrase fausse."),
      "(Phrase fausse.",
    );
  });
  it("une phrase entre guillemets complets : à valider", () => {
    attendAValider(
      supprimer("Intro. « Phrase fausse. » Fin saine.", "« Phrase fausse. »"),
      "« Phrase fausse. »",
    );
  });
});

describe("PR 56 second passage, point 5 : pas de suppression avant une incise", () => {
  const supprimer = (contenu: string, claim: string, langue = "fr") =>
    sur(contenu, { claim, recommendation: "supprimer" }, FAITS, langue);
  it.each(["—", "–", "-"])("la suite commence par un tiret « %s » : à valider", (tiret) => {
    attendAValider(
      supprimer(`Intro. Phrase fausse. ${tiret} dit-il. Suite.`, "Phrase fausse."),
      "Phrase fausse.",
    );
  });
  it("citation finissant par « ! » ou « ? » hors français : à valider", () => {
    for (const fin of ["!", "?"]) {
      const claim = `"Is it false${fin}"`;
      attendAValider(supprimer(`Start. ${claim} She left. End.`, claim, "en"), claim);
    }
  });
  it("en français, la même citation entre guillemets : à valider", () => {
    attendAValider(
      supprimer("Intro. « Est-ce faux ? » Elle partit. Suite.", "« Est-ce faux ? »"),
      "« Est-ce faux ? »",
    );
  });
  it("hors français, une phrase sans guillemets finissant par « ! » : à valider", () => {
    attendAValider(
      supprimer("Start. It is false! She left. End.", "It is false!", "en"),
      "It is false!",
    );
  });
});

describe("PR 56 second passage, point 6 : ponctuation finale ni double ni perdue", () => {
  const faits = [fait("t", "La tour mesure Dupont mètres. Il naquit en 45 av. J.-C.")];
  const remplacer = (contenu: string, claim: string, suggestedText: string) =>
    sur(contenu, { claim, suggestedText }, faits);
  it("« Dupont mètres. » » suivi d'un point : à valider", () => {
    const p = remplacer(
      "Intro. Il dit « La tour mesure Dupont  mètres ». Suite.",
      "La tour mesure Dupont  mètres ».",
      "La tour mesure Dupont mètres. »",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("a-valider");
  });
  it("« J.-C. » dont le point serait perdu : à valider", () => {
    const p = remplacer(
      "Intro. Il naquit en 44 av. J.-C, dit-on. Suite.",
      "Il naquit en 44 av. J.-C",
      "Il naquit en 45 av. J.-C.",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("a-valider");
  });
  it("une abréviation (« etc. ») conservée quand le passage la finissait déjà", () => {
    const p = sur(
      "Intro. Il a Dupont  pages, 5 cartes, etc. Suite.",
      {
        claim: "Il a Dupont  pages, 5 cartes, etc.",
        suggestedText: "Il a Dupont pages, 5 cartes, etc.",
      },
      [fait("e", "Il a Dupont pages, 5 cartes, etc.")],
    );
    expect(p.corrections).toHaveLength(1);
    expect(p.corrections[0]?.edition.after).toContain("etc.");
  });
  it("proposition qui finit par » sans point alors que le passage en avait un : à valider", () => {
    const p = remplacer(
      "Intro. Il dit « La tour mesure Dupont  mètres. » Suite.",
      "La tour mesure Dupont  mètres. »",
      "La tour mesure Dupont mètres »",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("a-valider");
  });
  it("même ponctuation et mêmes fermants : posée telle quelle", () => {
    const p = remplacer(
      "Intro. Il dit « La tour mesure Dupont  mètres.\u00a0» Suite.",
      "La tour mesure Dupont  mètres.\u00a0»",
      "La tour mesure Dupont mètres.\u00a0»",
    );
    expect(p.corrections).toHaveLength(1);
    expect(p.corrections[0]?.edition.after).toMatch(/^La tour mesure Dupont mètres\.\s»$/u);
  });
  it("point déjà présent après le passage : pas de double point", () => {
    const p = remplacer(
      "Intro. Il dit La tour mesure Dupont  mètres.. Suite.",
      "La tour mesure Dupont  mètres.",
      "La tour mesure Dupont mètres.",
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
      "Intro. Pour  Aldo - puis pour Berto. Suite.",
      { claim: "Pour  Aldo - puis", suggestedText: "Pour Aldo - puis" },
      [fait("g", "Pour Aldo.")],
    );
    expect(p.corrections).toHaveLength(1);
  });
});

describe("PR 56 second passage, point 8 : bords du passage et date ISO avec heure", () => {
  it("les espaces au début et à la fin du passage cité sont ignorés", () => {
    for (const claim of [
      " Il a  Aldo chats. ",
      "\u00a0Il a  Aldo chats.\u202f",
      "\tIl a  Aldo chats.\n",
    ]) {
      const p = sur(
        "Intro. Il a  Aldo chats. Suite.",
        { claim, suggestedText: "Il a Aldo chats." },
        [fait("c", "Il a Aldo chats.")],
      );
      expect(p.nonCorriges).toEqual([]);
      expect(p.corrections).toHaveLength(1);
    }
  });
});

describe("PR 56 second passage, point 9 : deux corrections voisines", () => {
  const mk = (claim: string, suggestedText: string) =>
    constat({ claim, suggestedText, kind: "nombre" });
  const livre = [piece(1, "Intro. Il a Aria  chats MAria  chats. Suite.")];
  const faits = [fait("f", "Il a Arie chats MArie chats.")];

  it("zones élargies qui se touchent : la seconde n'est pas posée, elle est signalée", () => {
    const plan = prep(
      rapport([mk("Aria  chats", "Aria chats"), mk("MAria  chats", "MAria chats")]),
      livre,
      faits,
      "fr",
    );
    expect(plan.corrections).toHaveLength(1);
    expect(plan.corrections[0]?.constat.claim).toBe("Aria  chats");
    expect(plan.nonCorriges).toHaveLength(1);
    expect(plan.nonCorriges[0]?.claim).toBe("MAria  chats");
    expect(plan.nonCorriges[0]?.motif).toBe("chevauchement");
  });
  it("le plan posé s'applique sans échec et se vérifie « reussi » pour ce qui est posé", () => {
    const plan = prep(
      rapport([mk("Aria  chats", "Aria chats"), mk("MAria  chats", "MAria chats")]),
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
    const plan = prep(
      rapport([mk("Aria  chats", "Aria chats"), mk("MAria  chiens", "MAria chiens")]),
      [
        piece(
          1,
          "Intro. Il a Aria  chats. Plus loin, au milieu de rien du tout, il a MAria  chiens. Suite.",
        ),
      ],
      [fait("f", "Il a Arie chats et MArie chiens.")],
      "fr",
    );
    expect(plan.corrections).toHaveLength(2);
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
    const livre = "Intro. Il a Ario  chats noirs et Orio  chiens blancs. Suite.";
    const r = rapport([
      constat({
        claim: "Ario  chats noirs",
        suggestedText: "Ario chats noirs",
        severity: "mineur",
      }),
      constat({
        claim: "noirs et Orio  chiens",
        suggestedText: "noirs et Orio chiens",
        severity: "mineur",
      }),
    ]);
    const p = prep(r, [piece(1, livre)], [fait("a", "Erio chats noirs et Urio chiens.")], "fr");
    expect(p.corrections).toHaveLength(1);
    expect(p.nonCorriges.map((n) => n.motif)).toContain("chevauchement");
  });
});

describe("PR 56 quatrième passage : borne du chevauchement (point 9 du troisième passage)", () => {
  const livre = [piece(1, "Intro. Voici (Ario  chats)(Mario  chiens) Suite.")];
  const faits = [fait("f", "Il a Erio chats et Merio chiens.")];
  const chats = (severity: FactFinding["severity"]) =>
    constat({ claim: "(Ario  chats)", suggestedText: "(Ario chats)", kind: "nombre", severity });
  const chiens = (severity: FactFinding["severity"]) =>
    constat({
      claim: "(Mario  chiens)",
      suggestedText: "(Mario chiens)",
      kind: "nombre",
      severity,
    });

  it("zone gardée avant celle qui la suit sans espace : la seconde n'est pas posée", () => {
    const p = prep(rapport([chats("important"), chiens("mineur")]), livre, faits, "fr");
    expect(p.corrections.map((c) => c.constat.claim)).toEqual(["(Ario  chats)"]);
    expect(p.nonCorriges.map((n) => n.motif)).toEqual(["chevauchement"]);
  });
  it("zone gardée après celle qui la précède sans espace : la seconde n'est pas posée", () => {
    const p = prep(rapport([chats("mineur"), chiens("important")]), livre, faits, "fr");
    expect(p.corrections.map((c) => c.constat.claim)).toEqual(["(Mario  chiens)"]);
    expect(p.nonCorriges.map((n) => n.motif)).toEqual(["chevauchement"]);
  });
});

describe("PR 56 sixième passage : les contre-exemples accumulés rendent « à valider » (D-190)", () => {
  const CAS: [string, string, string, string][] = [
    ["Tiré en 1450 exemplaires.", "Tiré en 1500 exemplaires.", "Tiré en 1500 exemplaires.", "fr"],
    ["Du 4 mai.", "Du 5 mai.", "Du lundi 3 au mercredi 5 mai 2021.", "fr"],
    ["Opened in March 2019.", "Opened in March 2021.", "Opened before March 2021.", "en"],
    ["Built en 1205.", "Built en 1250.", "Built in 1250 BC.", "en"],
    ["Built in 1205.", "Built in 1250.", "Built in 1250 B.C.", "en"],
    ["Built in 1205.", "Built in 1250.", "Built in 1250 BCE.", "en"],
    [
      "Deux ans et demi plus tard.",
      "Deux ans et demi plus tôt.",
      "Deux ans et demi plus tôt.",
      "fr",
    ],
    ["Ten years or so later.", "Ten years or so earlier.", "Ten years or so earlier.", "en"],
    ["Une dizaine de longues années.", "Une trentaine de longues années.", "Une trentaine.", "fr"],
    ["Il ne vient pas en mars 2021.", "Il ne vient jamais en mars 2021.", "Jamais.", "fr"],
    ["Bulletin 4 (mars 2021).", "Bulletin 5 (mars 2021).", "Bulletin 5.", "fr"],
    ["Du 3 au 2021-03-04.", "Du 3 au 2021-03-05.", "2021-03-05.", "fr"],
    ["Né en 799.", "Né en 800.", "Né en 800.", "fr"],
    ["En mil neuf cent douze.", "En mil neuf cent treize.", "En mil neuf cent treize.", "fr"],
    ["Il faut 2 h.", "Il faut 3 h.", "3 h.", "fr"],
    ["Il faut 90 min.", "Il faut 95 min.", "95 min.", "fr"],
    ["Après trois nuits.", "Après cinq nuits.", "Cinq nuits.", "fr"],
    ["Un quinquennat.", "Un septennat.", "Un septennat.", "fr"],
    ["Elle compte 30 salles.", "Elle compte 40 salles.", "40 salles.", "fr"],
  ];
  it.each(CAS)("%s → %s : à valider, avec ses champs", (avant, apres, claimFait, langue) => {
    const plan = preparerCorrections(
      rapport([constat({ claim: avant, factId: "f1", suggestedText: apres })]),
      [piece(1, `Intro. ${avant} Suite.`)],
      [fait("f1", claimFait)],
      langue,
    );
    expect(plan.corrections).toEqual([]);
    expect(plan.nonCorriges).toHaveLength(1);
    expect(plan.nonCorriges[0]?.motif).toBe("a-valider");
    expect(plan.nonCorriges[0]?.aValider).toMatchObject({
      position: 1,
      passage: avant,
      proposition: apres,
      factId: "f1",
      phraseFait: claimFait,
    });
  });
});

describe("PR 56 septième passage : ancre unique et propositions voisines (D-190)", () => {
  it("« 250 euros » ne touche jamais « 1 250 euros » : l'ancre rendue est unique", () => {
    const contenu = "Intro. Il a 1 250 euros et 250 euros. Suite.";
    const p = sur(contenu, { claim: "250 euros", suggestedText: "300 euros" }, [
      fait("e", "Il a 1 250 euros et 300 euros."),
    ]);
    expect(p.corrections).toEqual([]);
    const av = p.nonCorriges[0]?.aValider;
    expect(p.nonCorriges[0]?.motif).toBe("a-valider");
    expect(contenu.split(av?.avant ?? "§")).toHaveLength(2);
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
      [{ chapterId: "1", before: av?.avant ?? "", after: av?.apres ?? "" }],
    );
    expect(res.updated[0]?.content).toBe("Intro. Il a 1 250 euros et 300 euros. Suite.");
  });
});

describe("PR 56 huitième passage : paragraphe, bords incertains, ancre après corrections (D-190)", () => {
  const LIEN = [fait("f", "Il a 6 chats. Voir Dupont ici.")];
  const cinq = constat({ claim: "Il a 5 chats", suggestedText: "Il a 6 chats" });
  const typo = (claim: string, suggestedText: string) => constat({ claim, suggestedText });

  it("une correction automatique dans le paragraphe d'une proposition en attente est retenue", () => {
    const contenu = "Intro. Il a 5 chats. Elle  vit à Aldo. Suite.\n\nAutre  paragraphe ici.";
    const p = prep(
      rapport([
        cinq,
        typo("Elle  vit à Aldo.", "Elle vit à Aldo."),
        typo("Autre  paragraphe ici.", "Autre paragraphe ici."),
      ]),
      [piece(1, contenu)],
      LIEN,
      "fr",
    );
    expect(p.corrections.map((c) => c.constat.claim)).toEqual(["Autre  paragraphe ici."]);
    expect(p.nonCorriges.map((n) => [n.claim, n.motif])).toEqual([
      ["Il a 5 chats", "a-valider"],
      ["Elle  vit à Aldo.", "a-valider"],
    ]);
    const retenue = p.nonCorriges[1]?.aValider;
    expect(retenue?.passage).toBe("Elle  vit à Aldo.");
    expect(retenue?.proposition).toBe("Elle vit à Aldo.");
  });
  it("une suppression dans ce paragraphe est retenue aussi", () => {
    const p = prep(
      rapport([cinq, constat({ claim: "Phrase fausse.", recommendation: "supprimer" })]),
      [piece(1, "Intro. Il a 5 chats. Phrase fausse. Suite.")],
      LIEN,
      "fr",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges.map((n) => n.motif)).toEqual(["a-valider", "a-valider"]);
    expect(p.nonCorriges[1]?.aValider?.proposition).toBe("");
  });
  it("une proposition en attente dans un autre chapitre ne retient rien", () => {
    const p = prep(
      rapport([cinq, typo("Elle  vit là.", "Elle vit là.")]),
      [piece(1, "Intro. Il a 5 chats. Suite."), piece(2, "Intro. Elle  vit là. Suite.")],
      LIEN,
      "fr",
    );
    expect(p.corrections.map((c) => c.constat.claim)).toEqual(["Elle  vit là."]);
  });
  it("sans proposition en attente, la même correction reste automatique", () => {
    const p = prep(
      rapport([typo("Elle  vit là.", "Elle vit là.")]),
      [piece(1, "Intro. Elle  vit là. Suite.")],
      LIEN,
      "fr",
    );
    expect(p.corrections).toHaveLength(1);
    expect(p.nonCorriges).toEqual([]);
  });
  it("le plan avec propositions en attente n'est jamais « reussi »", () => {
    const p = prep(rapport([cinq]), [piece(1, "Intro. Il a 5 chats. Suite.")], LIEN, "fr");
    expect(verifierCorrections(p, [piece(1, "Intro. Il a 5 chats. Suite.")], "fr").etat).toBe(
      "echoue",
    );
  });

  it.each([
    [
      "abréviation dans la phrase",
      "Intro. Il parle à M. Martin hier. Autre. Suite.",
      "Il parle à M. Martin hier.",
    ],
    [
      "lettre seule suivie d'un point",
      "Intro. Voir le plan B. Autre phrase. Suite.",
      "Voir le plan B.",
    ],
    [
      "abréviation juste avant",
      "Intro. Il parle à Mme. Une phrase fausse. Suite.",
      "Une phrase fausse.",
    ],
    [
      "lettre seule juste avant",
      "Intro. Voir le plan B. Une phrase fausse. Suite.",
      "Une phrase fausse.",
    ],
  ])("suppression, bords incertains (%s) : à valider", (_nom, contenu, claim) => {
    const p = prep(
      rapport([constat({ claim, recommendation: "supprimer" })]),
      [piece(1, contenu)],
      LIEN,
      "fr",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("a-valider");
    expect(p.nonCorriges[0]?.aValider?.proposition).toBe("");
  });

  it("une suppression « à valider » retient la correction automatique de son paragraphe", () => {
    const contenu = "Intro. La  fin. Milieu fixe. La fin. Suite.";
    const p = prep(
      rapport([
        typo("La  fin.", "La fin."),
        constat({ claim: "La fin.", recommendation: "supprimer" }),
      ]),
      [piece(1, contenu)],
      LIEN,
      "fr",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges.map((n) => n.motif)).toEqual(["a-valider", "a-valider"]);
  });
  it("l'ancre d'une proposition en attente reste unique après les corrections automatiques", () => {
    const contenu = "Intro. Voir Dupond ici. Suite.\n\nVoir  Dupond ici.";
    const p = prep(
      rapport([
        constat({
          claim: "Voir Dupond ici.",
          kind: "nom-propre",
          suggestedText: "Voir Dupont ici.",
        }),
        typo("Voir  Dupond ici.", "Voir Dupond ici."),
      ]),
      [piece(1, contenu)],
      LIEN,
      "fr",
    );
    expect(p.corrections).toHaveLength(1);
    const av = p.nonCorriges[0]?.aValider;
    expect(av?.proposition).toBe("Voir Dupont ici.");
    expect(av?.avant).not.toBe("Voir Dupond ici.");
    const apresAuto = contenu.replace(
      p.corrections[0]!.edition.before,
      p.corrections[0]!.edition.after,
    );
    expect(apresAuto.split(av?.avant ?? "§")).toHaveLength(2);
    expect(apresAuto.replace(av?.avant ?? "§", av?.apres ?? "")).toBe(
      "Intro. Voir Dupont ici. Suite.\n\nVoir Dupond ici.",
    );
  });
});

describe("PR 56 huitième passage : tous les contre-exemples jouent aussi par preparerCorrections", () => {
  const CAS = [
    ["Smith isn't guilty.", "Smith is guilty."],
    ["I can't go.", "I can go."],
    ["Il fait 5 degrés.", "Il fait -5 degrés."],
    ["Il fait -5 degrés.", "Il fait 5 degrés."],
    ["Il pèse 1,5 kg.", "Il pèse 1-5 kg."],
    ["Il est peut-être coupable.", "Il est coupable."],
    ["Il y vit des 1950.", "Il y vit dès 1950."],
    ["Un pêcheur.", "Un pécheur."],
    ["— Votre frère.", "— Notre frère."],
    ["Il voit **Votre** frère.", "Il voit **Notre** frère."],
    ["« Votre frère. »", "« Notre frère. »"],
    ["Voir le plan B.", "Voir le plan C."],
    ["Au XVIIe siècle.", "Au XVIIIe siècle."],
    ["Au XIVe siècle.", "Au XVe siècle."],
    ["Louis XIV régna.", "Louis XV régna."],
    ["Un Million de morts.", "Un Billion de morts."],
    ["M. Martin vint.", "M. Marlin vint."],
    ["Avant la guerre.", "Après la guerre."],
    ["Built in 1205 BC.", "Built in 1250 BC."],
    ["Zehn Jahre später.", "Zehn Jahre früher."],
    ["Le coefficient est bas.", "Le cœfficient est bas."],
    ["Voir Dupond.", "Voir Dupont."],
  ] as const;
  it.each(CAS)("%s → %s : jamais posée seule", (avant, apres) => {
    for (const langue of ["fr", "en", "de"]) {
      const p = prep(
        rapport([constat({ claim: avant, suggestedText: apres })]),
        [piece(1, `Intro. ${avant} Suite.`)],
        [fait("f", apres)],
        langue,
      );
      expect(p.corrections).toEqual([]);
      expect(p.nonCorriges[0]?.motif).toBe("a-valider");
    }
  });
});

describe("PR 56 neuvième passage, points 1 et 5 : toute suppression est à valider (D-190)", () => {
  const FAITS9 = [fait("f", "Rien.")];
  const CAS_RELECTURE = [
    ["Mr.", "Intro. Mr. Martin partit hier. Suite saine.", "Mr. Martin partit hier."],
    ["Prof.", "Intro. Il vit le Prof. Durand hier. Suite saine.", "Il vit le Prof. Durand hier."],
    [
      "av.",
      "Intro. Il naquit en 300 av. J.-C. à Rome. Suite saine.",
      "Il naquit en 300 av. J.-C. à Rome.",
    ],
    ["Le 3.", "Intro. Le 3. Il partit. Suite saine.", "Il partit."],
    ["points de suspension", "Intro. Il hésita… Puis partit. Suite saine.", "Il hésita…"],
    ["tiret de dialogue", "Intro.\n\n— Phrase fausse. Suite saine.", "— Phrase fausse."],
    ["gras non refermé", "Intro. **Phrase fausse. Suite** saine. Fin.", "Phrase fausse."],
    ["phrase simple", "Intro. Phrase fausse. Suite saine.", "Phrase fausse."],
  ] as const;

  it.each(CAS_RELECTURE)("%s : à valider, rien de posé seul", (_nom, contenu, claim) => {
    const p = prep(
      rapport([constat({ claim, recommendation: "supprimer" })]),
      [piece(1, contenu)],
      FAITS9,
      "fr",
    );
    expect(p.corrections).toEqual([]);
    const n = p.nonCorriges[0];
    expect(n?.motif).toBe("a-valider");
    expect(n?.detail).toContain("suppression");
    expect(n?.aValider?.passage).toBe(claim);
    expect(n?.aValider?.proposition).toBe("");
    expect(contenu).toContain(n?.aValider?.avant ?? "§");
  });

  it("puce : jamais posée seule (zone protégée)", () => {
    const p = prep(
      rapport([constat({ claim: "Phrase fausse.", recommendation: "supprimer" })]),
      [piece(1, "Intro.\n\n- Phrase fausse. Suite saine.")],
      FAITS9,
      "fr",
    );
    expect(p.corrections).toEqual([]);
  });
});

/** Le plan ne pose rien seul : la suppression de `passage` est « à valider » avec le passage exact. */
function attendAValider(p: PlanCorrections, passage: string): void {
  expect(p.corrections).toEqual([]);
  const n = p.nonCorriges.find((x) => x.aValider?.passage === passage);
  expect(n?.motif).toBe("a-valider");
  expect(n?.detail).toContain("suppression");
  expect(n?.aValider?.proposition).toBe("");
}

/** Le texte du livre quand l'auteur accepte l'unique proposition du plan. */
function appliquerAValider(contenu: string, p: PlanCorrections): string {
  const av = p.nonCorriges[0]?.aValider;
  expect(av).toBeDefined();
  expect(contenu.split(av?.avant ?? "§")).toHaveLength(2);
  return contenu.replace(av?.avant ?? "§", av?.apres ?? "");
}

describe("PR 56 neuvième passage, point 3 : aucune typographie dans une adresse (D-190)", () => {
  const CAS_ADRESSE = [
    ["web", "Voir http://a.fr  ici.", "Voir http://a.fr ici."],
    ["web sécurisé", "Voir https://a.fr/x?q=1;b=2  ici.", "Voir https://a.fr/x?q=1;b=2 ici."],
    ["e-mail", "Écrire à a@b.fr  ici !", "Écrire à a@b.fr ici !"],
    ["git", "Voir git://depot.fr/x  ici.", "Voir git://depot.fr/x ici."],
    ["tel", "Appeler tel:+33123  ici.", "Appeler tel:+33123 ici."],
    ["mailto", "Écrire mailto:a@b.fr  ici.", "Écrire mailto:a@b.fr ici."],
  ] as const;
  it.each(CAS_ADRESSE)("%s : à valider, l'adresse reste intacte", (_nom, claim, proposition) => {
    const contenu = `Intro. ${claim} Suite.`;
    const p = prep(
      rapport([constat({ claim, suggestedText: proposition })]),
      [piece(1, contenu)],
      [fait("f", "Rien.")],
      "fr",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("a-valider");
    const apres = p.nonCorriges[0]?.aValider?.apres ?? "";
    expect(apres).not.toMatch(/\w :(?:\/\/|[+\w])/);
    expect(apres).toContain(
      proposition.match(/\w+:\/\/\S+|(?:mailto|tel):\S+|\S+@\S+/)?.[0] ?? "§",
    );
  });
});

describe("PR 56 onzième passage, point 1 : débuts d'adresse élargis, « : » collé au bord", () => {
  it.each([
    ["tel", "Appeler tel:+33123 ici.", "Appeler tel", "Appeler  tel"],
    ["schéma inconnu", "Voir git://depot/x ici.", "Voir git", "Voir  git"],
    ["mailto", "Écrire mailto:a@b.fr ici.", "Écrire mailto", "Écrire  mailto"],
  ])("%s : le passage s'arrête contre « : », à valider", (_nom, ligne, claim, proposition) => {
    const p = prep(
      rapport([constat({ claim, suggestedText: proposition })]),
      [piece(1, `Intro. ${ligne} Suite.`)],
      [fait("f", "Rien.")],
      "fr",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("a-valider");
    expect(p.nonCorriges[0]?.detail).toContain("adresse");
  });
});

describe("PR 56 neuvième passage, point 4 : la bonne correction est écartée, le motif dit la cause", () => {
  const LIEN4 = [fait("f", "Voir Dupont ici.")];
  const typo4 = (claim: string, suggestedText: string) => constat({ claim, suggestedText });
  const proposition = constat({
    claim: "Voir Dupond ici.",
    kind: "nom-propre",
    suggestedText: "Voir Dupont ici.",
  });
  // Sans la correction « Voir  Dupond ici. », l'ancre de la proposition est unique. La correction
  // inoffensive « Autre  paragraphe ici. » vient d'abord dans le rapport et dans le chapitre.
  const contenu = "Autre  paragraphe ici.\n\nVoir Dupond ici.\n\nVoir  Dupond ici.";

  it("retient la correction dont le retrait rend l'ancre unique, pas la première du chapitre", () => {
    const p = prep(
      rapport([
        typo4("Autre  paragraphe ici.", "Autre paragraphe ici."),
        proposition,
        typo4("Voir  Dupond ici.", "Voir Dupond ici."),
      ]),
      [piece(1, contenu)],
      LIEN4,
      "fr",
    );
    expect(p.corrections.map((c) => c.constat.claim)).toEqual(["Autre  paragraphe ici."]);
    const ecartee = p.nonCorriges.find((n) => n.claim === "Voir  Dupond ici.");
    expect(ecartee?.motif).toBe("passage-ambigu");
    expect(ecartee?.detail).toContain("Voir Dupond ici.");
    const av = p.nonCorriges.find((n) => n.motif === "a-valider")?.aValider;
    const apresAuto = contenu.replace(
      p.corrections[0]?.edition.before ?? "§",
      p.corrections[0]?.edition.after ?? "",
    );
    expect(apresAuto.split(av?.avant ?? "§")).toHaveLength(2);
  });
});

describe("PR 56 onzième passage, point 2 : contrôle final des ancres", () => {
  it("borne de boucle épuisée : la proposition dont l'ancre est devenue double est retirée", () => {
    const contenu = "Voir Dupond ici.\n\nVoir  Dupond ici.";
    const r = {
      ...rapport([
        constat({ claim: "Voir  Dupond ici.", suggestedText: "Voir Dupond ici." }),
        constat({ claim: "Voir Dupond", kind: "nom-propre", suggestedText: "Voir Dupont" }),
      ]),
    };
    const lancer = (tours?: number) =>
      preparerCorrections(
        { ...r, findings: r.findings.map((f) => ({ factId: "f", ...f })) } as FactCheckReport,
        [piece(1, contenu)],
        [fait("f", "Voir Dupont ici.")],
        "fr",
        tours === undefined ? undefined : { tours },
      );
    const normal = lancer();
    const bride = lancer(0);
    // Sans borne, la boucle règle le cas ; bridée à zéro tour, le contrôle final le règle aussi.
    expect(bride.nonCorriges.some((n) => n.motif === "a-valider")).toBe(false);
    expect(bride.nonCorriges.map((n) => n.motif)).toContain("passage-ambigu");
    for (const p of [normal, bride]) {
      for (const n of p.nonCorriges.filter((x) => x.motif === "a-valider")) {
        const apres = p.corrections.reduce(
          (t, c) => t.replace(c.edition.before, c.edition.after),
          contenu,
        );
        expect(apres.split(n.aValider?.avant ?? "§")).toHaveLength(2);
      }
    }
  });
});

describe("PR 56 neuvième passage, point 5 : virgule ajoutée ou retirée, texte inchangé", () => {
  it.each([
    ["Viens manger Paul.", "Viens manger, Paul."],
    ["Viens manger, Paul.", "Viens manger Paul."],
  ])("« %s » → « %s » : à valider, rien de posé seul", (claim, suggestedText) => {
    const contenu = `Intro. ${claim} Suite.`;
    const p = prep(
      rapport([constat({ claim, suggestedText })]),
      [piece(1, contenu)],
      [fait("f", "Rien.")],
      "fr",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("a-valider");
    expect(p.nonCorriges[0]?.aValider?.proposition).toBe(suggestedText);
  });

  it("les exemples de la relecture : après les corrections automatiques, le texte est inchangé", () => {
    const cas9 = [
      ["Mr. Martin partit hier.", "Intro. Mr. Martin partit hier. Suite saine."],
      ["Il vit le Prof. Durand hier.", "Intro. Il vit le Prof. Durand hier. Suite saine."],
      ["Le 3.", "Intro. Le 3. Il partit. Suite saine."],
      ["Il hésita…", "Intro. Il hésita… Puis partit. Suite saine."],
      ["— Phrase fausse.", "Intro.\n\n— Phrase fausse. Suite saine."],
      ["Phrase fausse.", "Intro. **Phrase fausse. Suite** saine. Fin."],
    ] as const;
    for (const [claim, contenu] of cas9) {
      const p = prep(
        rapport([constat({ claim, recommendation: "supprimer" })]),
        [piece(1, contenu)],
        [fait("f", "Rien.")],
        "fr",
      );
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
      expect(res.updated[0]?.content ?? contenu).toBe(contenu);
      expect(p.nonCorriges[0]?.motif).toBe("a-valider");
    }
  });
});

describe("PR 56 neuvième passage, point 5 : mutations restées vertes", () => {
  it("rejouée : l'ancre n'est jamais contenue dans le texte posé à sa place", () => {
    const contenu = "Intro. Il a 5 chats. Suite.";
    const p = prep(
      rapport([constat({ claim: "Il a 5 chats", suggestedText: "Il a 5 chats noirs" })]),
      [piece(1, contenu)],
      [fait("f", "Rien.")],
      "fr",
    );
    const av = p.nonCorriges[0]?.aValider;
    expect(av?.avant).toBeDefined();
    expect(av?.apres.includes(av?.avant ?? "§")).toBe(false);
    const une = contenu.replace(av?.avant ?? "§", av?.apres ?? "");
    expect(une.split(av?.avant ?? "§")).toHaveLength(1);
  });

  it("rejouée, correction automatique : rejouer l'édition sur le texte corrigé ne change plus rien", () => {
    const contenu = "Intro. La  tour. Suite.";
    const p = prep(
      rapport([constat({ claim: "La  tour", suggestedText: "La tour" })]),
      [piece(1, contenu)],
      [fait("f", "Rien.")],
      "fr",
    );
    const e = p.corrections[0]?.edition;
    expect(e).toBeDefined();
    expect(e?.after.includes(e?.before ?? "§")).toBe(false);
    const une = contenu.replace(e?.before ?? "§", e?.after ?? "");
    expect(une.includes(e?.before ?? "§")).toBe(false);
  });
});

describe("PR 56 neuvième passage, point 5 : l'ancre n'est plus unique après une autre correction", () => {
  it("la seconde correction n'est pas posée, le motif nomme la cause", () => {
    const contenu = "Elle   vit.\n\nElle  vit.";
    const p = prep(
      rapport([
        constat({ claim: "Elle   vit.", suggestedText: "Elle  vit." }),
        constat({ claim: "Elle  vit.", suggestedText: "Elle vit." }),
      ]),
      [piece(1, contenu)],
      [fait("f", "Rien.")],
      "fr",
    );
    expect(p.corrections).toHaveLength(1);
    const ecartee = p.nonCorriges.find((n) => n.motif === "passage-ambigu");
    expect(ecartee?.detail).toContain("plus unique");
    const e = p.corrections[0]?.edition;
    expect(contenu.split(e?.before ?? "§")).toHaveLength(2);
  });
});

describe("PR 56 dixième passage, point 1 : ancre restée double (D-190)", () => {
  it("aucune correction ne suffit seule : toutes celles qui touchent l'ancre sont écartées", () => {
    const contenu = "Voir Dupond ici.\n\nVoir  Dupond ici.\n\nVoir Dupond  ici.";
    const p = prep(
      rapport([
        constat({
          claim: "Voir Dupond ici.",
          kind: "nom-propre",
          suggestedText: "Voir Dupont ici.",
        }),
        constat({ claim: "Voir  Dupond ici.", suggestedText: "Voir Dupond ici." }),
        constat({ claim: "Voir Dupond  ici.", suggestedText: "Voir Dupond ici." }),
      ]),
      [piece(1, contenu)],
      [fait("f", "Voir Dupont ici.")],
      "fr",
    );
    const av = p.nonCorriges.find((n) => n.motif === "a-valider")?.aValider;
    expect(av).toBeDefined();
    // Quelles que soient les corrections retenues, l'ancre est unique une fois posées.
    let apres = contenu;
    for (const c of p.corrections) apres = apres.replace(c.edition.before, c.edition.after);
    expect(apres.split(av?.avant ?? "§")).toHaveLength(2);
    // Les corrections écartées le disent.
    const ecartees = p.nonCorriges.filter((n) => n.motif === "passage-ambigu");
    expect(ecartees.length + p.corrections.length).toBe(2);
    expect(ecartees.length).toBeGreaterThan(0);
  });
});

describe("PR 56 dixième passage, point 2 : un morceau d'adresse n'est jamais passé à la typographie (D-190)", () => {
  it.each([
    ["avec ?", "Voir http://a.fr/page?ref=abc ici.", "page?ref=abc", "page?ref=abd"],
    ["avec ;", "Voir http://a.fr/x;jsessionid=1 ici.", "x;jsessionid=1", "x;jsessionid=2"],
    ["sans préfixe", "Voir exemple.fr/page?ref=abc ici.", "page?ref=abc", "page?ref=abd"],
    ["e-mail partiel", "Écrire à nom@exemple.fr ici.", "nom@exemple", "nom@exemple2"],
  ])("%s : à valider, proposition posée telle quelle", (_nom, ligne, claim, suggestedText) => {
    const p = prep(
      rapport([constat({ claim, suggestedText, kind: "nom-propre" })]),
      [piece(1, `Intro.\n\n${ligne}`)],
      [fait("f", "Rien.")],
      "fr",
    );
    expect(p.corrections).toEqual([]);
    const n = p.nonCorriges[0];
    expect(n?.motif).toBe("a-valider");
    expect(n?.aValider?.proposition).toBe(suggestedText);
    expect(n?.aValider?.apres).toContain(suggestedText);
  });
});

describe("PR 56 dixième passage, point 3 : la proposition de W5 passe telle quelle (D-190)", () => {
  it.each([
    [
      "point au milieu d'une phrase",
      "Intro. La tour mesure 300 m de haut.",
      "mesure 300 m",
      "mesure 330 m.",
    ],
    ["abréviation sans point", "Intro. Il vit M. Dupond hier.", "M. Dupond", "M Dupont"],
    ["parenthèse déséquilibrée", "Intro. Il dit (oui) hier.", "(oui)", "(oui"],
    ["ponctuation changée", "Intro. Il part ? Elle reste.", "Il part ?", "Il part."],
  ])("%s : à valider, proposition exacte", (_nom, contenu, claim, suggestedText) => {
    const p = prep(
      rapport([constat({ claim, suggestedText, kind: "nom-propre" })]),
      [piece(1, contenu)],
      [fait("f", "Rien.")],
      "fr",
    );
    expect(p.corrections).toEqual([]);
    expect(p.nonCorriges[0]?.motif).toBe("a-valider");
    expect(p.nonCorriges[0]?.aValider?.proposition).toBe(suggestedText);
  });
});

describe("PR 56 dixième passage, point 5 : le contrôle `rejouee` est prouvé", () => {
  it("un `after` brut qui contient le `before` est élargi jusqu'à ne plus le contenir", () => {
    const contenu = "Intro. Alors  « fin.";
    const debut = contenu.indexOf("Alors");
    const fin = debut + "Alors  «".length;
    const apres = "Alors  «\u00a0";
    // Sans élargissement, le texte posé contient encore l'ancre : rejouer l'édition la retrouve.
    expect(apres.includes(contenu.slice(debut, fin))).toBe(true);
    const r = ancrerSansAmbiguite(contenu, debut, fin, apres);
    expect(r).not.toBeNull();
    expect(r?.after.includes(r?.before ?? "§")).toBe(false);
    expect(contenu.split(r?.before ?? "§")).toHaveLength(2);
  });
});

describe("PR 56 dixième passage, point 6 : une correction automatique rend l'ancre d'une autre double, elle est élargie", () => {
  it("deux corrections typographiques dans des paragraphes différents : les deux sont posées", () => {
    const contenu = "Alors Voir  tout ici.\n\nVoir   tout ici.";
    const p = prep(
      rapport([
        constat({ claim: "Voir  tout", suggestedText: "Voir tout" }),
        constat({ claim: "Voir   tout", suggestedText: "Voir  tout" }),
      ]),
      [piece(1, contenu)],
      [fait("f", "Rien.")],
      "fr",
    );
    expect(p.nonCorriges).toEqual([]);
    expect(p.corrections).toHaveLength(2);
    const premiere = p.corrections.find((c) => c.constat.claim === "Voir  tout");
    // Élargie : « Voir  tout » seul serait double une fois l'autre correction posée.
    expect(premiere?.edition.before.length).toBeGreaterThan("Voir  tout".length);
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
    expect(res.updated[0]?.content).toBe("Alors Voir tout ici.\n\nVoir  tout ici.");
    expect(verifierCorrections(p, [piece(1, res.updated[0]?.content ?? "")], "fr").etat).toBe(
      "reussi",
    );
  });
});
