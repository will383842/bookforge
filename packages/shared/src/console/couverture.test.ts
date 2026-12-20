import { describe, expect, it } from "vitest";
import {
  commandeSchema,
  empreintePerimee,
  etatLivreSchema,
  lireCommande,
  lireEtat,
  type Commande,
  type EtatLivre,
} from "./index";
import { EXEMPLES, enCours } from "./exemples/livres";
import { emp } from "./exemples/aide";

const clone = <T>(x: T): T => structuredClone(x);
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

const attente = {
  mode: "texte-incorpore" as const,
  empreinteDemande: emp("d"),
  demandeImage: "couverture/demande-image.txt",
  cotes: { largeurPx: 1838, hauteurPx: 2775 },
};
/** Livre en pause « dépose l'image » : à toi de jouer, sans accord attendu. */
const enAttenteImage = (): EtatLivre => ({
  ...clone(enCours),
  id: "ex-attente-image",
  etat: "a_toi_de_jouer",
  phraseEtat: "Dépose l'image de la couverture.",
  accordAttendu: null,
  attenteCouverture: attente,
});

describe("attente « image de couverture » (7.1-B0)", () => {
  it("est valide, et n'est pas un quatrième accord", () => {
    const e = enAttenteImage();
    expect(etatLivreSchema.safeParse(e).success).toBe(true);
    expect(e.accordAttendu).toBeNull();
  });
  it("un ancien état sans le champ reste lisible", () => {
    for (const ex of EXEMPLES) {
      const ancien = clone(ex) as Record<string, unknown>;
      delete ancien.attenteCouverture;
      expect(lireEtat(ancien).statut, String(ancien.id)).toBe("valide");
    }
  });
  it("« à toi de jouer » sans accord ni image est refusé", () => {
    const e = enAttenteImage();
    e.attenteCouverture = null;
    refuse(e, "accordAttendu", "exige un accord attendu");
    delete (e as Partial<EtatLivre>).attenteCouverture;
    refuse(e, "accordAttendu", "exige un accord attendu");
  });
  it("un accord ET une image en même temps sont refusés", () => {
    const e = enAttenteImage();
    e.accordAttendu = clone(EXEMPLES.find((x) => x.accordAttendu !== null)!.accordAttendu);
    refuse(e, "attenteCouverture", /pas en même temps/);
  });
  it("l'attente d'image hors « à toi de jouer » est refusée", () => {
    const e = enAttenteImage();
    e.etat = "en_cours";
    refuse(e, "attenteCouverture", /à toi de jouer/);
  });
  it("refuse une demande d'image au chemin absolu ou avec « .. »", () => {
    for (const chemin of ["/etc/x", "../x", "a/../x"]) {
      const e = enAttenteImage();
      e.attenteCouverture = { ...attente, demandeImage: chemin };
      expect(etatLivreSchema.safeParse(e).success, chemin).toBe(false);
    }
  });
  it("refuse un mode inconnu, une empreinte mal formée, une clé en trop", () => {
    for (const mauvais of [
      { ...attente, mode: "autre" },
      { ...attente, empreinteDemande: "abc" },
      { ...attente, extra: 1 },
      { ...attente, cotes: { largeurPx: 0, hauteurPx: 10 } },
    ]) {
      const e = enAttenteImage() as Record<string, unknown>;
      e.attenteCouverture = mauvais;
      expect(etatLivreSchema.safeParse(e).success).toBe(false);
    }
  });
});

const entete = { version: 1 as const, id: "cmd-0900", livre: "ex-attente-image" };
const depot = (extra: object = {}): unknown => ({
  ...entete,
  type: "deposer_image_couverture",
  reference: "depot/face.png",
  empreinteImage: emp("e"),
  empreinteDemande: attente.empreinteDemande,
  confirmation: { titre: true, sousTitre: true, auteur: true, aucunAutreNom: true },
  ...extra,
});
const titreOutil = (extra: object = {}): unknown => ({
  ...entete,
  id: "cmd-0901",
  type: "choisir_titre_par_outil",
  empreinteDemande: attente.empreinteDemande,
  ...extra,
});

describe("commandes de couverture (7.1-B0)", () => {
  it("déposer une image est valide, avec ou sans confirmation (fond sans texte)", () => {
    expect(commandeSchema.safeParse(depot()).success).toBe(true);
    expect(commandeSchema.safeParse(depot({ confirmation: null })).success).toBe(true);
  });
  it("choisir le titre par l'outil est valide", () => {
    expect(commandeSchema.safeParse(titreOutil()).success).toBe(true);
  });
  it("refuse une référence absolue ou avec « .. »", () => {
    for (const reference of ["/tmp/a.png", "../a.png", "x/../a.png", ""]) {
      expect(commandeSchema.safeParse(depot({ reference })).success, reference).toBe(false);
    }
  });
  it("refuse empreintes mal formées, confirmation partielle mal typée, clé en trop", () => {
    expect(commandeSchema.safeParse(depot({ empreinteImage: "xyz" })).success).toBe(false);
    expect(commandeSchema.safeParse(depot({ empreinteDemande: "xyz" })).success).toBe(false);
    expect(commandeSchema.safeParse(depot({ confirmation: { titre: true } })).success).toBe(false);
    expect(
      commandeSchema.safeParse(
        depot({
          confirmation: { titre: "oui", sousTitre: true, auteur: true, aucunAutreNom: true },
        }),
      ).success,
    ).toBe(false);
    expect(commandeSchema.safeParse(depot({ extra: 1 })).success).toBe(false);
    expect(commandeSchema.safeParse(titreOutil({ empreinteDemande: undefined })).success).toBe(
      false,
    );
  });
  it("exige la version et l'identifiant", () => {
    expect(commandeSchema.safeParse(depot({ version: 2 })).success).toBe(false);
    expect(commandeSchema.safeParse(depot({ id: "a" })).success).toBe(false);
  });
  it("lireCommande rend la commande, jamais d'exception", () => {
    expect(lireCommande(depot())?.type).toBe("deposer_image_couverture");
    expect(lireCommande(titreOutil())?.type).toBe("choisir_titre_par_outil");
    expect(lireCommande(depot({ reference: 3 }))).toBeNull();
  });
  it("les anciennes commandes restent lisibles", () => {
    const anciennes = [
      { ...entete, type: "arreter" },
      { ...entete, type: "reprendre" },
      { ...entete, type: "changer_plafond", plafondCentimes: 500 },
    ];
    for (const c of anciennes) expect(commandeSchema.safeParse(c).success).toBe(true);
  });
});

describe("empreinte périmée pour la couverture (7.1-B0)", () => {
  const parse = (c: unknown): Commande => commandeSchema.parse(c);
  it("empreinte de demande actuelle : pas périmée", () => {
    const e = enAttenteImage();
    expect(empreintePerimee(parse(depot()), e)).toBe(false);
    expect(empreintePerimee(parse(titreOutil()), e)).toBe(false);
  });
  it("empreinte de demande changée : périmée (jamais acceptée)", () => {
    const e = enAttenteImage();
    expect(empreintePerimee(parse(depot({ empreinteDemande: emp("f") })), e)).toBe(true);
    expect(empreintePerimee(parse(titreOutil({ empreinteDemande: emp("f") })), e)).toBe(true);
  });
  it("aucune attente d'image en cours : périmée", () => {
    expect(empreintePerimee(parse(depot()), clone(enCours))).toBe(true);
    expect(empreintePerimee(parse(titreOutil()), clone(enCours))).toBe(true);
  });
  it("attente d'un accord à la place : périmée", () => {
    const e = EXEMPLES.find((x) => x.accordAttendu !== null)!;
    expect(empreintePerimee(parse(depot()), e)).toBe(true);
  });
});
