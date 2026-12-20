import { describe, expect, it } from "vitest";
import {
  commandeSchema,
  placeMarqueDeLancer,
  etatLivreSchema,
  lireEtat,
  lireEtatJson,
  empreintePerimee,
  lireCommande,
  raisonRefusMiseAJourLangue,
  ETATS_GENERAUX,
  ACCORDS,
  type EtatLivre,
  type Commande,
} from "./index";
import {
  EXEMPLES,
  accordDebut,
  accordLivreFini,
  accordSommaire,
  creditsEpuises,
  norvegienCreditsEpuises,
  termine,
} from "./exemples/livres";
import { emp } from "./exemples/aide";

const clone = <T>(x: T): T => structuredClone(x);
/** Le refus doit viser le bon CHAMP (chemin exact) et dire la bonne raison. */
const refuse = (e: unknown, champ: string, raison: string | RegExp) => {
  const r = etatLivreSchema.safeParse(e);
  expect(r.success, `refus attendu sur ${champ}`).toBe(false);
  if (r.success) return;
  const trouve = r.error.issues.some(
    (i) =>
      i.path.join(".") === champ &&
      (typeof raison === "string" ? i.message.includes(raison) : raison.test(i.message)),
  );
  expect(trouve, JSON.stringify(r.error.issues.map((i) => [i.path.join("."), i.message]))).toBe(
    true,
  );
};
const accepte = (e: unknown) => {
  const r = etatLivreSchema.safeParse(e);
  expect(r.success, JSON.stringify(r.success ? "" : r.error.issues)).toBe(true);
};

describe("exemples", () => {
  it("sont treize et tous valides", () => {
    expect(EXEMPLES).toHaveLength(13);
    for (const e of EXEMPLES) {
      const r = etatLivreSchema.safeParse(e);
      expect(r.success, `${e.id}: ${JSON.stringify(r.success ? "" : r.error.issues)}`).toBe(true);
    }
  });
  it("ont des identifiants uniques", () => {
    expect(new Set(EXEMPLES.map((e) => e.id)).size).toBe(13);
  });
  it("couvrent chaque état général", () => {
    for (const s of ETATS_GENERAUX)
      expect(
        EXEMPLES.some((e) => e.etat === s),
        s,
      ).toBe(true);
  });
  it("couvrent les trois accords", () => {
    for (const a of ACCORDS)
      expect(
        EXEMPLES.some((e) => e.accordAttendu?.accord === a),
        a,
      ).toBe(true);
  });
  it("le livre exemple au stade du sommaire n'a aucun chapitre prêt", () => {
    expect(accordSommaire.chapitres.some((c) => c.etat === "pret")).toBe(false);
  });
  it("norvégien en cours alors que les crédits sont épuisés", () => {
    expect(norvegienCreditsEpuises.etat).toBe("credits_epuises");
    expect(norvegienCreditsEpuises.langues.map((l) => [l.code, l.etat])).toEqual([
      ["no", "en_cours"],
    ]);
  });
  it("le livre terminé a anglais prêt, norvégien en cours, allemand à mettre à jour", () => {
    expect(termine.langues.map((l) => [l.code, l.etat])).toEqual([
      ["en", "prete"],
      ["no", "en_cours"],
      ["de", "a_mettre_a_jour"],
    ]);
  });
});

describe("règles croisées refusées", () => {
  it("« à toi de jouer » sans accord attendu", () => {
    refuse({ ...clone(accordSommaire), accordAttendu: null }, "accordAttendu", "accord attendu");
  });
  it("une panne sans cause", () => {
    const e = clone(EXEMPLES.find((x) => x.etat === "en_panne")!);
    e.causePanne = null;
    refuse(e, "causePanne", "cause");
  });

  // Règle 1 : une langue peut être en cours dans TOUT état dès que le français est fini.
  const BASE: Record<string, Partial<EtatLivre>> = {
    a_toi_de_jouer: { accordAttendu: accordLivreFini.accordAttendu },
    en_panne: { causePanne: "Le service ne répond plus." },
  };
  for (const etat of ETATS_GENERAUX) {
    it(`langue en cours, état « ${etat} » : acceptée avec l'empreinte du livre, refusée sans`, () => {
      const e = { ...clone(termine), ...BASE[etat], etat } as EtatLivre;
      accepte(e);
      refuse(
        { ...e, empreinteLivre: null },
        etat === "termine" ? "empreinteLivre" : "langues.0.etat",
        etat === "termine" ? "terminé" : "livre français terminé",
      );
    });
  }
  it("langue commencée sans livre français fini, quelle que soit la langue", () => {
    const e = clone(EXEMPLES.find((x) => x.etat === "en_cours")!);
    e.langues = clone(termine).langues.slice(1, 2);
    e.depense = clone(norvegienCreditsEpuises).depense;
    refuse(e, "langues.0.etat", "empreinteLivre nulle");
  });
  it("« terminé » sans empreinte du livre", () => {
    refuse({ ...clone(termine), empreinteLivre: null, langues: [] }, "empreinteLivre", "terminé");
  });

  it("« à mettre à jour » exige une empreinte source différente", () => {
    const e = clone(termine);
    e.langues[2]!.empreinteFrancaisTraduit = e.empreinteLivre;
    refuse(e, "langues.2.empreinteFrancaisTraduit", "différente");
    e.langues[2]!.empreinteFrancaisTraduit = null;
    refuse(e, "langues.2.empreinteFrancaisTraduit", "exige une empreinte source");
  });
  it("« à lire » et « prête » exigent une empreinte source non nulle et égale", () => {
    for (const etat of ["a_lire", "prete"] as const) {
      const e = clone(termine);
      e.langues[0]!.etat = etat;
      accepte(e);
      e.langues[0]!.empreinteFrancaisTraduit = emp("f");
      refuse(e, "langues.0.empreinteFrancaisTraduit", "français actuel");
      e.langues[0]!.empreinteFrancaisTraduit = null;
      refuse(e, "langues.0.empreinteFrancaisTraduit", "empreinte source");
    }
  });
  it("« en cours » exige une empreinte source non nulle", () => {
    const e = clone(termine);
    e.langues[1]!.empreinteFrancaisTraduit = null;
    refuse(e, "langues.1.empreinteFrancaisTraduit", "empreinte source");
  });
  it("« pas commencée » : avancement 0", () => {
    const e = clone(termine);
    e.langues[1]!.etat = "pas_commencee";
    refuse(e, "langues.1.avancement", "avancement 0");
    e.langues[1]!.avancement = 0;
    e.langues[1]!.empreinteFrancaisTraduit = null;
    e.langues[1]!.depenseCentimes = 0;
    e.depense.parLangue.find((x) => x.langue === "fr")!.centimes += 400;
    e.depense.parLangue.find((x) => x.langue === "no")!.centimes = 0;
    accepte(e);
  });
  it("« pas commencée » : empreinte et dépense nulles", () => {
    const e = clone(termine);
    e.langues[1]!.etat = "pas_commencee";
    e.langues[1]!.avancement = 0;
    refuse(e, "langues.1.empreinteFrancaisTraduit", "aucune empreinte");
    refuse(e, "langues.1.depenseCentimes", "dépense nulle");
  });
  it("« prête » exige un avancement de 100", () => {
    const e = clone(termine);
    e.langues[0]!.avancement = 99;
    refuse(e, "langues.0.avancement", "avancement 100");
  });
  it("cause de panne : retour chariot et caractères de contrôle refusés", () => {
    for (const c of ["a\rb", "a\nb", "a\u0007b", "a\u0000b", "a\tb"]) {
      const e = clone(EXEMPLES.find((x) => x.etat === "en_panne")!);
      e.causePanne = c;
      refuse(e, "causePanne", "caractère de contrôle");
    }
  });
  it("accord attendu non nul seulement si « à toi de jouer »", () => {
    const e = clone(EXEMPLES.find((x) => x.etat === "en_cours")!);
    e.accordAttendu = clone(accordSommaire.accordAttendu!);
    refuse(e, "accordAttendu", "n'est attendu que si");
  });
  it("commandes traitées : doublon et refus sans raison refusés, 201 refusées", () => {
    const c = (id: string, resultat: "acceptee" | "refusee", raison: string | null) => ({
      id,
      resultat,
      raison,
      le: "2026-01-12T16:30:00Z",
    });
    const e = clone(termine);
    e.commandesTraitees = [c("cmd-001", "acceptee", null)];
    accepte(e);
    e.commandesTraitees = [c("cmd-001", "acceptee", null), c("cmd-001", "acceptee", null)];
    refuse(e, "commandesTraitees.1.id", "en double");
    e.commandesTraitees = [c("cmd-002", "refusee", null)];
    refuse(e, "commandesTraitees.0.raison", "raison");
    e.commandesTraitees = Array.from({ length: 201 }, (_, i) =>
      c(`cmd-${i + 100}`, "acceptee", null),
    );
    expect(etatLivreSchema.safeParse(e).success).toBe(false);
  });
  it("fichier publié : empreinte SHA-256 obligatoire", () => {
    const e = clone(termine);
    expect(e.fichiersPublies[0]!.empreinte).toMatch(/^[0-9a-f]{64}$/);
    (e.fichiersPublies[0] as { empreinte?: string }).empreinte = "abc";
    expect(etatLivreSchema.safeParse(e).success).toBe(false);
  });
  it("avancement hors de 0 à 100", () => {
    const e = clone(termine);
    e.langues[0]!.avancement = 101;
    refuse(e, "langues.0.avancement", /<=100|less than or equal/i);
  });

  it("numéros de chapitre en double", () => {
    const e = clone(accordSommaire);
    e.chapitres[1]!.numero = e.chapitres[0]!.numero;
    refuse(e, "chapitres.1.numero", "en double");
  });
  it("somme du détail différente du total", () => {
    for (const d of ["parEtape", "parLangue", "parCompte"] as const) {
      const e = clone(termine);
      e.depense[d][0]!.centimes += 1;
      refuse(e, `depense.${d}`, "somme du détail");
    }
  });
  it("doublon dans le détail par étape, langue ou compte", () => {
    const e = clone(termine);
    // somme conservée (4000 + 1400 + 2000 = 7400) : on scinde « ecriture » en deux lignes
    e.depense.parEtape = [
      { etape: "ecriture", centimes: 2000 },
      { etape: "relecture", centimes: 1400 },
      { etape: "fabrication", centimes: 2000 },
      { etape: "ecriture", centimes: 2000 },
    ];
    refuse(e, "depense.parEtape.3", "doublon");
    const f = clone(termine);
    f.depense.parCompte = [
      { compte: "A", centimes: 5000 },
      { compte: "A", centimes: 2400 },
    ];
    refuse(f, "depense.parCompte.1", "doublon");
    const g = clone(termine);
    g.depense.parLangue.push({ langue: "en", centimes: 0 });
    refuse(g, "depense.parLangue.4", "doublon");
  });
  it("le détail par langue contient toujours « fr »", () => {
    const e = clone(accordSommaire);
    e.depense.parLangue = [{ langue: "en", centimes: e.depense.totalCentimes }];
    refuse(e, "depense.parLangue", "« fr »");
    const vide = clone(EXEMPLES[0]!);
    expect(vide.depense.parLangue).toEqual([{ langue: "fr", centimes: 0 }]);
    vide.depense.parLangue = [];
    refuse(vide, "depense.parLangue", "« fr »");
  });
  it("la dépense d'une langue égale sa ligne du détail", () => {
    const e = clone(termine);
    e.langues[0]!.depenseCentimes += 1;
    refuse(e, "langues.0.depenseCentimes", "diffère de sa ligne");
    const f = clone(termine);
    f.depense.parLangue = f.depense.parLangue.filter((x) => x.langue !== "en");
    f.depense.parLangue[0]!.centimes += 1500;
    refuse(f, "langues.0.depenseCentimes", "absente du détail");
  });
  it("chemin absolu, avec .., retour à la ligne ou caractère de contrôle", () => {
    for (const chemin of [
      "/etc/passwd",
      "a/../b",
      "..",
      "C:\\x",
      "\\x",
      "a\0b",
      "a\nb",
      "a\rb",
      "a\tb",
      "a\u007fb",
    ]) {
      const e = clone(EXEMPLES.find((x) => x.chapitres.length > 1 && x.chapitres[0]!.chemin)!);
      e.chapitres[0]!.chemin = chemin;
      const r = etatLivreSchema.safeParse(e);
      expect(r.success, JSON.stringify(chemin)).toBe(false);
      if (!r.success) {
        expect(r.error.issues.some((i) => i.path.join(".") === "chapitres.0.chemin")).toBe(true);
      }
      const f = clone(termine);
      f.couverture = chemin;
      refuse(f, "couverture", /interdit/);
    }
  });
  it("raisons précises des chemins refusés", () => {
    const e = clone(termine);
    e.ficheAmazon = "/abs";
    refuse(e, "ficheAmazon", "chemin absolu");
    e.ficheAmazon = "a/../b";
    refuse(e, "ficheAmazon", "..");
    e.ficheAmazon = "a\nb";
    refuse(e, "ficheAmazon", "retour à la ligne");
    e.ficheAmazon = null;
    e.demandeImage = "a\u0001b";
    refuse(e, "demandeImage", "caractère de contrôle");
  });
  it("la mise à jour ne précède pas la création", () => {
    const e = clone(termine);
    e.misAJourLe = "2025-12-31T23:59:59Z";
    refuse(e, "misAJourLe", "précéder");
    e.misAJourLe = e.creeLe;
    accepte(e);
  });
  it("coût en nombre non entier, version absente, champ inconnu", () => {
    const e = clone(termine);
    e.depense.totalCentimes = 74.5;
    refuse(e, "depense.totalCentimes", /integer|entier/i);
    const { version: _v, ...sans } = clone(termine);
    refuse(sans, "version", /.+/);
    refuse({ ...clone(termine), secret: "x" }, "", "Unrecognized key");
  });
  it("un contrôle sans résultat vaut « non fait »", () => {
    const e = clone(termine) as Record<string, unknown>;
    e.controles = [{ nom: "lisibilité" }];
    const r = etatLivreSchema.parse(e);
    expect(r.controles[0]!.resultat).toBe("non_fait");
  });
  it("code de langue libre mais validé", () => {
    const e = clone(termine);
    e.langues[1]!.code = "pt-BR";
    e.depense.parLangue[2]!.langue = "pt-BR";
    accepte(e);
    e.langues[1]!.code = "Norvégien !";
    refuse(e, "langues.1.code", "BCP 47");
  });

  it("phrase d'état sur une seule ligne, dernière nouvelle datée", () => {
    const e = clone(termine);
    e.phraseEtat = "a\nb";
    refuse(e, "phraseEtat", "une seule ligne");
    const f = clone(termine);
    f.derniereNouvelle = { texte: "Nouvelle", le: "hier" };
    refuse(f, "derniereNouvelle.le", /.+/);
  });

  it("défauts : id unique, chapitre connu, accepté avec raison", () => {
    const e = clone(accordLivreFini);
    e.defauts[1]!.id = e.defauts[0]!.id;
    refuse(e, "defauts.1.id", "en double");
    const f = clone(accordLivreFini);
    f.defauts[0]!.chapitre = 99;
    refuse(f, "defauts.0.chapitre", "chapitre inconnu");
    const g = clone(accordLivreFini);
    delete g.defauts[1]!.raison;
    refuse(g, "defauts.1.raison", "raison");
    const h = clone(accordLivreFini);
    h.defauts[0]!.gravite = "enorme" as never;
    refuse(h, "defauts.0.gravite", /.+/);
  });
  it("parties d'un accord : clé unique", () => {
    const e = clone(accordSommaire);
    e.accordAttendu!.parties[1]!.cle = e.accordAttendu!.parties[0]!.cle;
    refuse(e, "accordAttendu.parties.1.cle", "en double");
  });
  it("schémas : id unique, prêt ou à refaire avec empreinte", () => {
    const e = clone(termine);
    e.schemas.push({ ...e.schemas[0]!, nom: "Autre" });
    refuse(e, "schemas.1.id", "en double");
    const f = clone(termine);
    f.schemas[0]!.empreinte = null;
    refuse(f, "schemas.0.empreinte", "empreinte");
    f.schemas[0]!.etat = "en_preparation";
    accepte(f);
  });
});

describe("lireEtatJson et lireCommande", () => {
  it("lireEtatJson valide un état sérialisé", () => {
    const r = lireEtatJson(JSON.stringify(termine));
    expect(r.statut).toBe("valide");
    if (r.statut === "valide") expect(r.etat.id).toBe("ex-termine");
  });
  it("lireEtatJson : version inconnue et JSON vide", () => {
    expect(lireEtatJson(JSON.stringify({ ...termine, version: 7 }))).toEqual({
      statut: "version_inconnue",
      version: 7,
    });
    expect(lireEtatJson("").statut).toBe("invalide");
  });
  it("lireCommande rend la commande valide, null sinon, sans lever", () => {
    const bonne = { version: 1, id: "cmd-0002", livre: "ex-termine", type: "arreter" };
    expect(lireCommande(bonne)).toEqual(bonne);
    for (const x of [null, undefined, 3, "x", [], {}, { ...bonne, type: "inconnu" }]) {
      expect(lireCommande(x)).toBeNull();
    }
    const piege = new Proxy(
      {},
      {
        get() {
          throw new Error("boum");
        },
      },
    );
    expect(lireCommande(piege)).toBeNull();
  });
});

describe("lireEtat", () => {
  it("valide", () => expect(lireEtat(clone(termine)).statut).toBe("valide"));
  it("version inconnue refusée proprement", () => {
    const r = lireEtat({ ...clone(termine), version: 2 });
    expect(r).toEqual({ statut: "version_inconnue", version: 2 });
  });
  it("invalide, sans exception, pour toute entrée", () => {
    for (const x of [null, undefined, 3, "x", [], {}, { version: 1 }, { version: "1" }]) {
      const r = lireEtat(x);
      expect(r.statut).toBe("invalide");
      if (r.statut === "invalide") expect(r.erreurs.length).toBeGreaterThan(0);
    }
    const piege = new Proxy(
      {},
      {
        get() {
          throw new Error("boum");
        },
      },
    );
    expect(lireEtat(piege).statut).toBe("invalide");
    expect(lireEtatJson("{pas du json").statut).toBe("invalide");
  });
});

const entete = { version: 1 as const, id: "cmd-0001", livre: "ex-termine" };
const acc = (extra: object): unknown => ({
  ...entete,
  type: "accord",
  accord: "sommaire",
  decision: "continuer",
  empreinte: emp("a"),
  ...extra,
});

describe("commandes", () => {
  it("« à revoir » exige une remarque non vide", () => {
    expect(commandeSchema.safeParse(acc({ decision: "a_revoir" })).success).toBe(false);
    expect(commandeSchema.safeParse(acc({ decision: "a_revoir", remarque: "   " })).success).toBe(
      false,
    );
    expect(
      commandeSchema.safeParse(acc({ decision: "a_revoir", remarque: "Trop long." })).success,
    ).toBe(true);
  });
  it("longueurs maximales et version", () => {
    expect(commandeSchema.safeParse(acc({ remarque: "x".repeat(5001) })).success).toBe(false);
    expect(commandeSchema.safeParse({ ...(acc({}) as object), version: 2 }).success).toBe(false);
    expect(commandeSchema.safeParse({ ...(acc({}) as object), extra: 1 }).success).toBe(false);
  });
  it("accord sans empreinte refusé", () => {
    const { empreinte: _e, ...sans } = acc({}) as Record<string, unknown>;
    expect(commandeSchema.safeParse(sans).success).toBe(false);
  });
  it("langues en double refusées, code libre accepté", () => {
    const cmd = (langues: unknown) => ({ ...entete, type: "ajouter_langues", langues });
    const l = (code: string) => ({ code, titreTraduit: null, plafondCentimes: 2000 });
    expect(commandeSchema.safeParse(cmd([l("en"), l("no")])).success).toBe(true);
    expect(commandeSchema.safeParse(cmd([l("en"), l("en")])).success).toBe(false);
    expect(commandeSchema.safeParse(cmd([])).success).toBe(false);
  });
  it("accepter un défaut sans raison est refusé, avec raison accepté", () => {
    const d = (extra: object) =>
      acc({ defauts: [{ id: "def-001", action: "accepter", ...extra }] });
    for (const extra of [{}, { raison: "   " }, { raison: "" }]) {
      const r = commandeSchema.safeParse(d(extra));
      expect(r.success).toBe(false);
      if (!r.success) expect(r.error.issues.some((i) => i.message.includes("raison"))).toBe(true);
    }
    expect(commandeSchema.safeParse(d({ raison: "Voulu." })).success).toBe(true);
    expect(
      commandeSchema.safeParse(acc({ defauts: [{ id: "def-001", action: "corriger" }] })).success,
    ).toBe(true);
  });
  it("plus de vingt langues demandées est refusé", () => {
    const l = (i: number) => ({
      code: `x${String.fromCharCode(97 + (i % 26))}${"b".repeat(i >= 26 ? 2 : 1)}`,
      titreTraduit: null,
      plafondCentimes: 2000,
    });
    const cmd = (n: number) => ({
      ...entete,
      type: "ajouter_langues",
      langues: Array.from({ length: n }, (_, i) => l(i)),
    });
    expect(commandeSchema.safeParse(cmd(20)).success).toBe(true);
    const r = commandeSchema.safeParse(cmd(21));
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues.some((i) => i.path.join(".") === "langues")).toBe(true);
  });
  it("lien de publication : http, identifiant dans le lien ou texte quelconque refusés", () => {
    const pub = (lien: string) => ({ ...entete, type: "declarer_publication", lien });
    for (const lien of [
      "http://www.amazon.fr/dp/EXEMPLE",
      "https://utilisateur:motdepasse@www.amazon.fr/dp/EXEMPLE",
      "https://utilisateur@www.amazon.fr/dp/EXEMPLE",
      "ftp://x.fr/a",
      "pas un lien",
    ]) {
      const r = commandeSchema.safeParse(pub(lien));
      expect(r.success, lien).toBe(false);
      if (!r.success) expect(r.error.issues.some((i) => i.path.join(".") === "lien")).toBe(true);
    }
    expect(commandeSchema.safeParse(pub("https://www.amazon.fr/dp/EXEMPLE")).success).toBe(true);
  });
  it("lancer : Axion-IA éteint par défaut, style d'après un livre", () => {
    const base = {
      ...entete,
      type: "lancer",
      titre: "Un titre",
      sousTitre: null,
      auteur: "Camille Exemple",
      sujet: "s",
      lecteur: "l",
      typeLivre: "guide",
      style: "direct",
      histoires: [],
      longueurVisee: 40000,
      formatPapier: "6x9",
      paiement: "credits_api",
      plafondCentimes: 6000,
    };
    const r = commandeSchema.parse(base);
    expect(r.type === "lancer" && r.mentionAxionIa).toBeUndefined();
    expect(r.type === "lancer" && placeMarqueDeLancer(r)).toBe("aucune");
    expect(r.type === "lancer" && r.styleModele).toBeNull();
    const m = commandeSchema.parse({
      ...base,
      mentionAxionIa: true,
      styleModele: { titre: "Un livre", auteur: "Quelqu'un" },
    });
    expect(m.type === "lancer" && m.styleModele?.auteur).toBe("Quelqu'un");
    expect(commandeSchema.safeParse({ ...base, styleModele: { titre: "x" } }).success).toBe(false);
    expect(commandeSchema.safeParse({ ...base, mentionAxionIa: "oui" }).success).toBe(false);
  });
  it("réglages : auteur et plafond par défaut, au moins un, aucun e-mail ni clé", () => {
    const base = { version: 1, id: "cmd-0009", type: "changer_reglages" };
    expect(commandeSchema.safeParse({ ...base, auteurParDefaut: "Camille" }).success).toBe(true);
    expect(commandeSchema.safeParse({ ...base, plafondParDefautCentimes: 6000 }).success).toBe(
      true,
    );
    expect(commandeSchema.safeParse(base).success).toBe(false);
    expect(
      commandeSchema.safeParse({ ...base, auteurParDefaut: "C", email: "a@b.fr" }).success,
    ).toBe(false);
    expect(
      commandeSchema.safeParse({ ...base, plafondParDefautCentimes: 1, cleApi: "k" }).success,
    ).toBe(false);
    const noms = commandeSchema
      .innerType()
      .options.flatMap((o) => Object.keys(o.shape))
      .join(" ");
    expect(noms).not.toMatch(/mail|cle[A-Z_]|apikey|token|secret|motdepasse/i);
  });
  it("arrêter, reprendre, plafond, biographie, publication", () => {
    for (const c of [
      { type: "arreter" },
      { type: "reprendre" },
      { type: "changer_plafond", plafondCentimes: 8000 },
      { type: "mettre_biographie_a_jour", versionFiche: 2 },
      { type: "declarer_publication", lien: "https://www.amazon.fr/dp/EXEMPLE" },
    ])
      expect(commandeSchema.safeParse({ ...entete, ...c }).success, c.type).toBe(true);
    expect(
      commandeSchema.safeParse({
        ...entete,
        type: "declarer_publication",
        lien: "javascript:alert(1)",
      }).success,
    ).toBe(false);
  });

  const parse = (c: unknown): Commande => commandeSchema.parse(c);
  it("aucune commande avec empreinte périmée n'est acceptée", () => {
    const chapitre = termine.chapitres[1]!;
    const bonnes: unknown[] = [
      {
        ...entete,
        type: "refaire_chapitre",
        chapitre: 1,
        remarque: "Plus court.",
        empreinte: chapitre.empreinte,
      },
      {
        ...entete,
        type: "commenter",
        chapitre: 1,
        passage: "un passage",
        commentaire: "flou",
        empreinte: chapitre.empreinte,
      },
      {
        ...entete,
        type: "remplacer_phrase",
        chapitre: 1,
        avant: "a",
        apres: "b",
        empreinte: chapitre.empreinte,
      },
      { ...entete, type: "mettre_langue_a_jour", langue: "de", empreinte: termine.empreinteLivre },
    ];
    for (const b of bonnes) {
      expect(empreintePerimee(parse(b), termine)).toBe(false);
      expect(empreintePerimee(parse({ ...(b as object), empreinte: emp("0") }), termine)).toBe(
        true,
      );
    }
    // chapitre inconnu
    expect(empreintePerimee(parse({ ...(bonnes[0] as object), chapitre: 99 }), termine)).toBe(true);
    // accords : bonne empreinte, mauvaise empreinte, mauvais accord, aucun accord attendu
    for (const [ex, a] of [
      [accordSommaire, "sommaire"],
      [accordDebut, "debut"],
      [accordLivreFini, "livre_fini"],
    ] as const) {
      const c = acc({ accord: a, empreinte: ex.accordAttendu!.empreinte });
      expect(empreintePerimee(parse(c), ex)).toBe(false);
      expect(empreintePerimee(parse(acc({ accord: a, empreinte: emp("0") })), ex)).toBe(true);
    }
    expect(empreintePerimee(parse(acc({ accord: "debut" })), accordSommaire)).toBe(true);
    expect(empreintePerimee(parse(acc({})), termine)).toBe(true);
  });
  it("accord visant une partie : promesse refusée sans refuser le sommaire", () => {
    const [promesse, sommaire] = accordSommaire.accordAttendu!.parties;
    const sur = (p: typeof promesse, extra: object = {}) =>
      parse(
        acc({
          partie: p!.cle,
          empreinte: p!.empreinte,
          decision: "a_revoir",
          remarque: "Non.",
          ...extra,
        }),
      );
    expect(empreintePerimee(sur(promesse), accordSommaire)).toBe(false);
    expect(empreintePerimee(sur(sommaire), accordSommaire)).toBe(false);
    // partie absente ou empreinte de la partie changée
    expect(empreintePerimee(parse(acc({ partie: "inconnue" })), accordSommaire)).toBe(true);
    expect(empreintePerimee(sur({ ...promesse!, empreinte: emp("0") }), accordSommaire)).toBe(true);
    // l'empreinte globale ne vaut pas pour une partie
    expect(
      empreintePerimee(
        parse(acc({ partie: promesse!.cle, empreinte: accordSommaire.accordAttendu!.empreinte })),
        accordSommaire,
      ),
    ).toBe(true);
  });
  it("défaut absent ou déjà décidé : réponse périmée", () => {
    const e = accordLivreFini;
    const emp0 = e.accordAttendu!.empreinte;
    const avec = (id: string) =>
      parse(acc({ accord: "livre_fini", empreinte: emp0, defauts: [{ id, action: "corriger" }] }));
    expect(empreintePerimee(avec("def-001"), e)).toBe(false); // en attente
    expect(empreintePerimee(avec("def-002"), e)).toBe(true); // déjà accepté
    expect(empreintePerimee(avec("def-999"), e)).toBe(true); // absent
  });
  it("mise à jour de langue : langue absente, pas traduite, empreinte changée", () => {
    const maj = (langue: string, empreinte = termine.empreinteLivre) =>
      parse({ ...entete, type: "mettre_langue_a_jour", langue, empreinte });
    expect(empreintePerimee(maj("de"), termine)).toBe(false);
    expect(empreintePerimee(maj("fi"), termine)).toBe(true);
    expect(empreintePerimee(maj("de", emp("0")), termine)).toBe(true);
    const e = clone(termine);
    e.langues[2]!.etat = "pas_commencee";
    e.langues[2]!.empreinteFrancaisTraduit = null;
    e.langues[2]!.avancement = 0;
    expect(empreintePerimee(maj("de"), e)).toBe(true);
    expect(empreintePerimee(maj("de"), creditsEpuises)).toBe(true);
  });
  it("refaire un schéma : absent ou changé = périmé", () => {
    const s = termine.schemas[0]!;
    const refaire = (schema: string, empreinte: string) =>
      parse({ ...entete, type: "refaire_schema", schema, remarque: "Plus clair.", empreinte });
    expect(empreintePerimee(refaire(s.id, s.empreinte!), termine)).toBe(false);
    expect(empreintePerimee(refaire(s.id, emp("0")), termine)).toBe(true);
    expect(empreintePerimee(refaire("sch-999", s.empreinte!), termine)).toBe(true);
    const { empreinte: _e, ...sans } = {
      ...entete,
      type: "refaire_schema",
      schema: s.id,
      remarque: "x",
      empreinte: "",
    };
    expect(commandeSchema.safeParse(sans).success).toBe(false);
  });
  it("mise à jour de langue : refusée si en cours ou déjà à jour, avec raison", () => {
    const maj = (langue: string) =>
      parse({ ...entete, type: "mettre_langue_a_jour", langue, empreinte: termine.empreinteLivre });
    if (maj("no").type !== "mettre_langue_a_jour") throw new Error("type");
    expect(empreintePerimee(maj("no"), termine)).toBe(true); // en cours
    expect(raisonRefusMiseAJourLangue(maj("no") as never, termine)).toMatch(/en cours/);
    expect(empreintePerimee(maj("en"), termine)).toBe(true); // prête, même empreinte
    expect(raisonRefusMiseAJourLangue(maj("en") as never, termine)).toMatch(/déjà à jour/);
    expect(raisonRefusMiseAJourLangue(maj("de") as never, termine)).toBeNull();
  });
});

describe("commandes : défauts, publication, taille de lancer", () => {
  const lancer = (extra: object = {}) => ({
    version: 1,
    id: "cmd-lancer-1",
    livre: "ex-livre-001",
    type: "lancer",
    titre: "Titre",
    sousTitre: null,
    auteur: "Camille",
    sujet: "Un sujet",
    lecteur: "Un lecteur",
    typeLivre: "guide",
    style: "simple",
    histoires: [],
    longueurVisee: 40000,
    formatPapier: "5x8",
    paiement: "credits_api",
    plafondCentimes: 1000,
    ...extra,
  });
  it("valeurs par défaut de lancer", () => {
    const c = commandeSchema.parse(lancer());
    expect(c).toMatchObject({ styleModele: null });
    expect(c.type === "lancer" && placeMarqueDeLancer(c)).toBe("aucune");
  });
  it("lancer : des histoires trop longues ou trop nombreuses sont refusées par leurs limites", () => {
    const grosses = Array.from({ length: 13 }, () => "x".repeat(5000));
    expect(commandeSchema.safeParse(lancer({ histoires: grosses })).success).toBe(false);
    expect(commandeSchema.safeParse(lancer({ histoires: grosses.slice(0, 1) })).success).toBe(
      false,
    );
    const permises = Array.from({ length: 30 }, () => "x\n".repeat(1000));
    expect(commandeSchema.safeParse(lancer({ histoires: permises })).success).toBe(true);
  });
  it("publication : identifiant, mot de passe ou jeton dans la requête refusés", () => {
    const pub = (lien: string) => ({
      version: 1,
      id: "cmd-pub-001",
      livre: "ex-livre-001",
      type: "declarer_publication",
      lien,
    });
    const ok = "https://www.amazon.fr/dp/B000000000?tag=abc&language=fr_FR";
    expect(commandeSchema.safeParse(pub(ok)).success).toBe(true);
    for (const q of [
      "token=abc",
      "access_token=abc",
      "password=x",
      "user_id=3",
      "api_key=zz",
      "sid=1",
      "secret=1",
    ]) {
      expect(commandeSchema.safeParse(pub(`https://exemple.fr/livre?${q}`)).success, q).toBe(false);
    }
    expect(commandeSchema.safeParse(pub("https://u:p@exemple.fr/livre")).success).toBe(false);
  });
});
