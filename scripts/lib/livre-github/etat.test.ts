import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { EXEMPLES } from "../../../packages/shared/src/console/exemples";
import { ETAPES, etatLivreSchema, type EtatLivre, type NomEtape } from "@bookforge/shared";
import { construireEtat, phraseDePanne, type DonneesEtat } from "./etat";

const E1 = "a".repeat(64);

const base = (surcharge: Partial<DonneesEtat> = {}): DonneesEtat => ({
  id: "livre-001",
  titre: "Dormir mieux, pas plus",
  sousTitre: null,
  auteur: { nom: "Camille Exemple", versionFiche: 3 },
  type: "guide-pratique",
  style: "conversation",
  creeLe: "2026-12-01T10:00:00Z",
  misAJourLe: "2026-12-02T10:00:00Z",
  longueurVisee: 40000,
  formatPapier: "6x9",
  statut: "en_cours",
  derniereNouvelle: null,
  etapes: { cadrage: "fait", plan: "en_cours" },
  controles: [],
  chapitres: [],
  accordAttendu: null,
  defauts: [],
  empreinteLivre: null,
  depense: { totalUsd: 0, plafondCentimes: 6000, parEtape: {}, parLangue: {}, parCompte: {} },
  langues: [],
  schemas: [],
  couverture: null,
  ficheAmazon: null,
  demandeImage: null,
  fichiersPublies: [],
  commandesTraitees: [],
  cause: null,
  ...surcharge,
});

describe("construireEtat : forme", () => {
  it("rend un état valide, version 1, avec fr toujours présent", () => {
    const e = construireEtat(base());
    expect(etatLivreSchema.safeParse(e).success).toBe(true);
    expect(e.version).toBe(1);
    expect(e.depense.parLangue.map((x) => x.langue)).toContain("fr");
    expect(e.etapes.map((x) => x.nom)).toEqual([...ETAPES]);
    expect(e.etapes.find((x) => x.nom === "fabrication")?.etat).toBe("a_faire");
  });

  it("un contrôle non exécuté vaut « non fait », jamais « réussi »", () => {
    const e = construireEtat(
      base({
        controles: [
          { nom: "lisibilité" },
          { nom: "faits", resultat: null },
          { nom: "orthographe", resultat: "reussi" },
        ],
      }),
    );
    expect(e.controles.map((c) => c.resultat)).toEqual(["non_fait", "non_fait", "reussi"]);
  });

  it.each([
    ["plafond", "plafond_atteint"],
    ["credits", "credits_epuises"],
    ["attend_auteur", "a_toi_de_jouer"],
    ["arrete", "arrete"],
    ["panne", "en_panne"],
    ["brouillon", "brouillon"],
    ["en_cours", "en_cours"],
    ["ancien", "ancien"],
  ] as const)("statut %s devient état %s", (statut, attendu) => {
    const accordAttendu =
      statut === "attend_auteur"
        ? { accord: "sommaire" as const, empreinte: E1, parties: [] }
        : null;
    const e = construireEtat(base({ statut, accordAttendu }));
    expect(e.etat).toBe(attendu);
    expect(e.phraseEtat.length).toBeGreaterThan(0);
  });

  it("« à toi de jouer » sans accord attendu est refusé", () => {
    expect(() => construireEtat(base({ statut: "attend_auteur" }))).toThrow();
  });

  it("terminé exige l'empreinte du livre", () => {
    expect(() => construireEtat(base({ statut: "termine" }))).toThrow();
    expect(construireEtat(base({ statut: "termine", empreinteLivre: E1 })).etat).toBe("termine");
  });

  it("garde les 200 dernières commandes traitées, refus compris", () => {
    const traitees = Array.from({ length: 230 }, (_, i) => ({
      id: `cmd-${String(i).padStart(4, "0")}`,
      resultat: i % 2 ? ("refusee" as const) : ("acceptee" as const),
      raison: i % 2 ? "Ce texte a changé depuis ta lecture. Recharge la page." : null,
      le: "2026-12-02T10:00:00Z",
    }));
    const e = construireEtat(base({ commandesTraitees: traitees }));
    expect(e.commandesTraitees).toHaveLength(200);
    expect(e.commandesTraitees[0]?.id).toBe("cmd-0030");
    expect(e.commandesTraitees.at(-1)?.id).toBe("cmd-0229");
  });

  it("fichiers publiés : empreinte donnée ou calculée sur le contenu", () => {
    const contenu = Buffer.from("contenu du pdf");
    const e = construireEtat(
      base({
        fichiersPublies: [
          { nom: "Livre PDF", chemin: "sortie/livre.pdf", contenu },
          { nom: "EPUB", chemin: "sortie/livre.epub", empreinte: E1 },
        ],
      }),
    );
    expect(e.fichiersPublies[0]?.empreinte).toBe(
      createHash("sha256").update(contenu).digest("hex"),
    );
    expect(e.fichiersPublies[1]?.empreinte).toBe(E1);
  });

  it("fichier publié sans empreinte ni contenu : refus", () => {
    expect(() =>
      construireEtat(base({ fichiersPublies: [{ nom: "PDF", chemin: "sortie/livre.pdf" }] })),
    ).toThrow(/empreinte/);
  });

  it("chemin absolu ou avec « .. » : refus", () => {
    expect(() => construireEtat(base({ couverture: "/etc/passwd" }))).toThrow();
    expect(() => construireEtat(base({ couverture: "a/../../b.png" }))).toThrow();
  });
});

describe("construireEtat : dépense en centimes", () => {
  it("arrondit le total vers le haut", () => {
    const e = construireEtat(
      base({
        depense: {
          totalUsd: 0.001,
          plafondCentimes: 6000,
          parEtape: { cadrage: 0.001 },
          parLangue: { fr: 0.001 },
          parCompte: { A: 0.001 },
        },
      }),
    );
    expect(e.depense.totalCentimes).toBe(1);
  });

  it("zéro dollar reste zéro centime", () => {
    const e = construireEtat(base());
    expect(e.depense.totalCentimes).toBe(0);
  });

  it("le reste est ajouté à la plus grosse ligne", () => {
    const e = construireEtat(
      base({
        depense: {
          totalUsd: 1.0,
          plafondCentimes: 6000,
          parEtape: { cadrage: 0.333333333, plan: 0.333333333, ecriture: 0.333333334 },
          parLangue: { fr: 1.0 },
          parCompte: { A: 1.0 },
        },
      }),
    );
    expect(e.depense.totalCentimes).toBe(100);
    expect(e.depense.parEtape.reduce((s, x) => s + x.centimes, 0)).toBe(100);
  });

  it("ventilation absente alors que de l'argent est dépensé : refus clair", () => {
    expect(() =>
      construireEtat(
        base({
          depense: {
            totalUsd: 2,
            plafondCentimes: 6000,
            parEtape: {},
            parLangue: {},
            parCompte: {},
          },
        }),
      ),
    ).toThrow(/ventilation/i);
  });

  describe("répartition qui dépasse le total", () => {
    const avec = (parEtape: Record<string, number>, totalUsd: number) =>
      base({
        depense: {
          totalUsd,
          plafondCentimes: 6000,
          parEtape: parEtape as Partial<Record<NomEtape, number>>,
          parLangue: { fr: totalUsd },
          parCompte: { A: totalUsd },
        },
      });

    it("somme égale au total : acceptée (à la limite)", () => {
      const e = construireEtat(avec({ ecriture: 0.6, relecture: 0.4 }, 1));
      expect(e.depense.parEtape.reduce((s, x) => s + x.centimes, 0)).toBe(100);
    });

    it("somme plus grande d'un dixième de centime : refusée, message « dépasse »", () => {
      expect(() => construireEtat(avec({ ecriture: 0.6, relecture: 0.4001 }, 1))).toThrow(
        /dépasse/,
      );
    });

    it("somme plus grande de moins d'un centime : refusée aussi", () => {
      expect(() => construireEtat(avec({ ecriture: 0.6, relecture: 0.4049 }, 1))).toThrow(
        /dépasse/,
      );
    });

    it("somme plus petite de plus d'un centime : « ne correspond pas »", () => {
      expect(() => construireEtat(avec({ ecriture: 0.6, relecture: 0.38 }, 1))).toThrow(
        /ne correspond pas/,
      );
    });
  });

  it("la dépense d'une langue égale sa ligne du détail", () => {
    const e = construireEtat(
      base({
        statut: "termine",
        empreinteLivre: E1,
        depense: {
          totalUsd: 3.456,
          plafondCentimes: 12000,
          parEtape: { ecriture: 3.456 },
          parLangue: { fr: 3.0, en: 0.456 },
          parCompte: { A: 3.456 },
        },
        langues: [
          {
            code: "en",
            nom: "Anglais",
            etat: "en_cours",
            titreTraduit: null,
            empreinteFrancaisTraduit: E1,
            avancement: 40,
            plafondCentimes: 2000,
            estimationMiseAJourCentimes: null,
            ficheAmazon: null,
          },
        ],
      }),
    );
    const ligne = e.depense.parLangue.find((x) => x.langue === "en");
    expect(e.langues[0]?.depenseCentimes).toBe(ligne?.centimes);
    expect(e.depense.totalCentimes).toBe(346);
  });

  it("200 cas aléatoires : chaque répartition retombe exactement sur le total", () => {
    let graine = 12345;
    const alea = () => {
      graine = (graine * 1103515245 + 12345) & 0x7fffffff;
      return graine / 0x7fffffff;
    };
    for (let i = 0; i < 200; i++) {
      const etapes = ETAPES.filter(() => alea() < 0.7);
      if (etapes.length === 0) etapes.push("ecriture");
      const part = (n: number) => Array.from({ length: n }, () => Math.round(alea() * 5e8) / 1e9);
      const vE = part(etapes.length);
      const total = vE.reduce((s, x) => s + x, 0);
      const parEtape = Object.fromEntries(etapes.map((n, k) => [n, vE[k]])) as Partial<
        Record<NomEtape, number>
      >;
      // Mêmes montants répartis autrement par langue et par compte.
      const f = total * alea();
      const parLangue = { fr: f, en: total - f };
      const c = total * alea();
      const parCompte = { A: c, B: total - c };
      const e = construireEtat(
        base({
          depense: { totalUsd: total, plafondCentimes: 6000, parEtape, parLangue, parCompte },
        }),
      );
      const t = e.depense.totalCentimes;
      expect(t).toBe(Math.ceil(Math.round(total * 1e9) / 1e7));
      for (const detail of ["parEtape", "parLangue", "parCompte"] as const) {
        expect(e.depense[detail].reduce((s, x) => s + x.centimes, 0)).toBe(t);
        for (const x of e.depense[detail]) expect(x.centimes).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe("construireEtat : cause de panne", () => {
  it.each(["Le chapitre 429 sur 500 est introuvable", "Impossible de lire 4290 mots", "page 529"])(
    "un nombre 429 ou 529 isolé ne veut pas dire « saturé » : %s",
    (brut) => {
      expect(phraseDePanne(brut)).not.toMatch(/saturé/);
    },
  );

  const dangereux = [
    "Error: ENOENT: no such file or directory, open '/home/runner/work/livre/etat.json'\n    at Object.openSync (node:fs:573:18)",
    "401 invalid x-api-key sk-ant-api03-AbCdEf0123456789",
    "C:\\Users\\will\\secret.txt introuvable",
    "PrismaClientKnownRequestError: Invalid `prisma.book.update()` invocation",
  ];

  it.each(dangereux)("n'affiche jamais le détail interne : %s", (brut) => {
    const phrase = phraseDePanne(brut);
    expect(phrase).not.toMatch(/\/|\\|sk-|\bat\b.*\(|Error|Prisma|\.json|node:/);
    expect(phrase.length).toBeGreaterThan(10);
    expect(phrase.length).toBeLessThanOrEqual(300);
    expect(phrase).not.toMatch(/[\r\n]/);
  });

  it("reconnaît les familles simples", () => {
    expect(phraseDePanne("429 rate limit exceeded")).toMatch(/saturé|trop de demandes/i);
    expect(phraseDePanne("HTTP 429")).toMatch(/saturé/);
    expect(phraseDePanne("status code 529")).toMatch(/saturé/);
    expect(phraseDePanne("credit balance is too low")).toMatch(/crédit/i);
    expect(phraseDePanne("getaddrinfo ENOTFOUND api.example.com")).toMatch(/connexion|réseau/i);
  });

  it("un livre en panne porte toujours une cause, même sans détail", () => {
    const e = construireEtat(base({ statut: "panne", cause: null }));
    expect(e.causePanne).not.toBeNull();
  });

  it("un livre qui n'est pas en panne n'a pas de cause", () => {
    const e = construireEtat(base({ statut: "en_cours", cause: "Error: boom" }));
    expect(e.causePanne).toBeNull();
  });
});

/** Remonte un état d'exemple vers les données brutes : le moteur doit le reconstruire à l'identique. */
function donneesDepuis(e: EtatLivre): DonneesEtat {
  const statut = {
    brouillon: "brouillon",
    en_cours: "en_cours",
    a_toi_de_jouer: "attend_auteur",
    arrete: "arrete",
    credits_epuises: "credits",
    plafond_atteint: "plafond",
    en_panne: "panne",
    termine: "termine",
    ancien: "ancien",
  } as const;
  const usd = (c: number) => c / 100;
  return {
    id: e.id,
    titre: e.titre,
    sousTitre: e.sousTitre,
    auteur: e.auteur,
    type: e.type,
    style: e.style,
    creeLe: e.creeLe,
    misAJourLe: e.misAJourLe,
    longueurVisee: e.longueurVisee,
    formatPapier: e.formatPapier,
    statut: statut[e.etat],
    phraseEtat: e.phraseEtat,
    derniereNouvelle: e.derniereNouvelle,
    etapes: Object.fromEntries(e.etapes.map((x) => [x.nom, x.etat])),
    controles: e.controles,
    chapitres: e.chapitres,
    accordAttendu: e.accordAttendu,
    defauts: e.defauts,
    empreinteLivre: e.empreinteLivre,
    depense: {
      totalUsd: usd(e.depense.totalCentimes),
      plafondCentimes: e.depense.plafondCentimes,
      parEtape: Object.fromEntries(e.depense.parEtape.map((x) => [x.etape, usd(x.centimes)])),
      parLangue: Object.fromEntries(e.depense.parLangue.map((x) => [x.langue, usd(x.centimes)])),
      parCompte: Object.fromEntries(e.depense.parCompte.map((x) => [x.compte, usd(x.centimes)])),
    },
    langues: e.langues.map(({ depenseCentimes: _d, ...l }) => l),
    schemas: e.schemas,
    couverture: e.couverture,
    ficheAmazon: e.ficheAmazon,
    demandeImage: e.demandeImage,
    fichiersPublies: e.fichiersPublies,
    commandesTraitees: e.commandesTraitees,
    cause: e.causePanne,
  };
}

describe("les exemples de la console restent lisibles", () => {
  it.each(EXEMPLES.map((e) => [e.id, e] as const))(
    "%s : reconstruit à l'identique",
    (_id, exemple) => {
      const reconstruit = construireEtat(donneesDepuis(exemple));
      // La cause est toujours réécrite par `phraseDePanne` : on ne recopie jamais un texte brut.
      const attendu =
        exemple.etat === "en_panne" ? { ...exemple, causePanne: reconstruit.causePanne } : exemple;
      expect(reconstruit).toEqual(attendu);
    },
  );

  it("au moins les douze exemples de 3.8a sont couverts", () => {
    expect(EXEMPLES.length).toBeGreaterThanOrEqual(12);
  });
});

describe("accents et guillemets", () => {
  it("titre et nouvelle gardent leurs caractères", () => {
    const e = construireEtat(
      base({
        titre: "L'été d'Éloïse : « ça va »",
        derniereNouvelle: { texte: "Chapitre 2 envoyé — « bravo »", le: "2026-12-02T10:00:00Z" },
      }),
    );
    expect(e.titre).toBe("L'été d'Éloïse : « ça va »");
    expect(e.derniereNouvelle?.texte).toBe("Chapitre 2 envoyé — « bravo »");
  });
});

describe("construireEtat : plafond par langue (D-203 §4 point 5)", () => {
  const langue = (code: string, plafondCentimes?: number) => ({
    code,
    nom: code,
    etat: "en_cours" as const,
    titreTraduit: null,
    empreinteFrancaisTraduit: E1,
    avancement: 0,
    ...(plafondCentimes === undefined ? {} : { plafondCentimes }),
    estimationMiseAJourCentimes: null,
    ficheAmazon: null,
  });
  const depense = (extra: Record<string, number>) => ({
    totalUsd: 0,
    parEtape: {},
    parLangue: {},
    parCompte: {},
    ...extra,
  });

  it("une langue sans plafond stocké vaut 2 000 centimes ; le total = français + langues", () => {
    const e = construireEtat(
      base({
        statut: "termine",
        empreinteLivre: E1,
        depense: {
          ...depense({ plafondFrancaisCentimes: 6000 }),
          totalUsd: 0.1,
          parEtape: { ecriture: 0.1 },
          parLangue: { fr: 0.08, en: 0.01, es: 0.01 },
          parCompte: { A: 0.1 },
        },
        langues: [langue("en", 1500), langue("es")],
      }),
    );
    expect(e.langues.map((l) => l.plafondCentimes)).toEqual([1500, 2000]);
    expect(e.depense.plafondCentimes).toBe(6000 + 1500 + 2000);
  });
  it("sans langue : le total est le plafond français", () => {
    const e = construireEtat(base({ depense: depense({ plafondFrancaisCentimes: 6000 }) }));
    expect(e.depense.plafondCentimes).toBe(6000);
  });
  it("le plafond donné de deux façons, ou d'aucune : refus", () => {
    expect(() =>
      construireEtat(
        base({ depense: depense({ plafondFrancaisCentimes: 6000, plafondCentimes: 6000 }) }),
      ),
    ).toThrow(/plafond/);
    expect(() => construireEtat(base({ depense: depense({}) }))).toThrow(/plafond/);
  });
});
