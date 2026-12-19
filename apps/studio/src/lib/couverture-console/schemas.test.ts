import { describe, expect, it } from "vitest";
import { commandeSchema, lireCommande, type EtatLivre } from "@bookforge/shared";
import { termine } from "../../../../../packages/shared/src/console/exemples";
import { commandeRefaire, fichesSchemas, MESSAGE_SCHEMA_NON_PRET } from "./schemas";

const avec = (etat: EtatLivre["schemas"][number]["etat"], empreinte: string | null): EtatLivre => ({
  ...termine,
  schemas: [
    { id: "sch-001", nom: "Calendrier", chemin: "schemas/c.svg", etat, empreinte },
    {
      id: "sch-002",
      nom: "Plan",
      chemin: "schemas/p.svg",
      etat: "en_preparation",
      empreinte: null,
    },
  ],
});
const ID = "cmd-0123456789abcdef";

describe("fichesSchemas", () => {
  it("une fiche par schéma, avec son libellé français", () => {
    const f = fichesSchemas(avec("pret", "a".repeat(64)));
    expect(f.map((x) => x.libelle)).toEqual(["Prêt", "En préparation"]);
  });
  it("« À refaire » n'est proposé que pour un schéma prêt, lu avec son empreinte", () => {
    const f = fichesSchemas(avec("pret", "a".repeat(64)));
    expect(f[0]?.peutRefaire).toBe(true);
    expect(f[1]?.peutRefaire).toBe(false);
  });
  it("schéma prêt sans empreinte : pas de bouton (la commande serait périmée d'avance)", () => {
    expect(fichesSchemas(avec("pret", null))[0]?.peutRefaire).toBe(false);
  });
  it("schéma déjà à refaire : pas de nouveau bouton, la demande est signalée", () => {
    const f = fichesSchemas(avec("a_refaire", "a".repeat(64)))[0];
    expect(f?.peutRefaire).toBe(false);
    expect(f?.demandeEnCours).toBe(true);
  });
  it("aucun schéma : liste vide", () => {
    expect(fichesSchemas({ ...termine, schemas: [] })).toEqual([]);
  });
  it("un schéma en préparation n'a pas d'image à montrer", () => {
    expect(fichesSchemas(avec("pret", "a".repeat(64)))[1]?.aImage).toBe(false);
    expect(fichesSchemas(avec("pret", "a".repeat(64)))[0]?.aImage).toBe(true);
  });
});

describe("commandeRefaire", () => {
  const etat = avec("pret", "b".repeat(64));
  it("produit une commande valide pour commandeSchema, avec l'empreinte affichée", () => {
    const r = commandeRefaire(etat, "sch-001", "  Les mois sont illisibles.  ", ID);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(commandeSchema.safeParse(r.commande).success).toBe(true);
    expect(lireCommande(r.commande)).toMatchObject({
      type: "refaire_schema",
      livre: "ex-termine",
      schema: "sch-001",
      remarque: "Les mois sont illisibles.",
      empreinte: "b".repeat(64),
      id: ID,
    });
  });
  it("garde la remarque au caractère près (accents, guillemets)", () => {
    const texte = "Le titre « Été » est coupé ; l’apostrophe aussi.";
    const r = commandeRefaire(etat, "sch-001", texte, ID);
    expect(r.ok && lireCommande(r.commande)).toMatchObject({ remarque: texte });
  });
  it("refuse une remarque vide ou faite d'espaces", () => {
    for (const t of ["", "   ", "\n\t"]) {
      const r = commandeRefaire(etat, "sch-001", t, ID);
      expect(r).toMatchObject({ ok: false });
      if (!r.ok) expect(r.raison).toMatch(/remarque/i);
    }
  });
  it("refuse une remarque trop longue en disant le dépassement", () => {
    const r = commandeRefaire(etat, "sch-001", "x".repeat(5003), ID);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.raison).toContain("3");
  });
  it("refuse un schéma inconnu, ou non prêt", () => {
    expect(commandeRefaire(etat, "sch-999", "ok", ID).ok).toBe(false);
    const r = commandeRefaire(etat, "sch-002", "ok", ID);
    expect(r).toMatchObject({ ok: false, raison: MESSAGE_SCHEMA_NON_PRET });
  });
  it("refuse un identifiant de commande invalide", () => {
    expect(commandeRefaire(etat, "sch-001", "ok", "x").ok).toBe(false);
  });
});

describe("empreinte affichée", () => {
  it("la commande porte l'empreinte montrée à l'écran, pas une autre", () => {
    const etat = avec("pret", "b".repeat(64));
    const r = commandeRefaire(etat, "sch-001", "ok", ID, "c".repeat(64));
    expect(r.ok && lireCommande(r.commande)).toMatchObject({ empreinte: "c".repeat(64) });
  });
  it("une empreinte affichée mal formée est refusée par le contrat", () => {
    const etat = avec("pret", "b".repeat(64));
    expect(commandeRefaire(etat, "sch-001", "ok", ID, "zz").ok).toBe(false);
  });
});
