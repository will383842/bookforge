import { afterEach, describe, expect, it, vi } from "vitest";
import { termine } from "../../../../../../../packages/shared/src/console/exemples";

vi.mock("server-only", () => ({}));
const chargerEtat = vi.fn();
const envoyerLaCommande = vi.fn();
const verifierLaCommande = vi.fn();
vi.mock("../../../../lib/couverture-console/donnees", () => ({
  chargerEtat: (...a: unknown[]) => chargerEtat(...a),
}));
vi.mock("../../../../lib/livres/actions", () => ({
  envoyerLaCommande: (...a: unknown[]) => envoyerLaCommande(...a),
  verifierLaCommande: (...a: unknown[]) => verifierLaCommande(...a),
}));

import { demanderRefaire, suivreCommande } from "./actions";

const SCHEMA = termine.schemas.find((s) => s.etat === "pret")!;
const ID = "cmd-11111111-1111-4111-8111-111111111111";
const entree = () => ({
  livre: termine.id,
  schema: SCHEMA.id,
  remarque: "Les mois sont illisibles.",
  idCommande: ID,
  empreinte: SCHEMA.empreinte,
});
const lecture = (etat = termine) => ({
  statut: "ok",
  etat,
  lueLe: null,
  depuisCache: false,
  horsLigne: false,
});

afterEach(() => {
  chargerEtat.mockReset();
  envoyerLaCommande.mockReset();
  verifierLaCommande.mockReset();
});

describe("demanderRefaire : ce que dit le retour", () => {
  it("envoyée : « attente », jamais « fait », avec l'identifiant et l'empreinte affichée", async () => {
    chargerEtat.mockResolvedValue(lecture());
    envoyerLaCommande.mockResolvedValue({ statut: "envoyee", id: ID });
    expect(await demanderRefaire(entree())).toEqual({ statut: "attente", id: ID });
    expect(envoyerLaCommande).toHaveBeenCalledTimes(1);
    expect(envoyerLaCommande.mock.calls[0]![0]).toMatchObject({
      type: "refaire_schema",
      id: ID,
      empreinte: SCHEMA.empreinte,
    });
  });

  it("incertaine et la vérification ne confirme pas : « incertaine », même identifiant, jamais « attente »", async () => {
    chargerEtat.mockResolvedValue(lecture());
    envoyerLaCommande.mockResolvedValue({ statut: "incertaine", id: ID });
    verifierLaCommande.mockResolvedValue({ statut: "incertaine", id: ID });
    expect(await demanderRefaire(entree())).toEqual({ statut: "incertaine", id: ID });
  });

  it("incertaine puis la vérification trouve la commande : « attente »", async () => {
    chargerEtat.mockResolvedValue(lecture());
    envoyerLaCommande.mockResolvedValue({ statut: "incertaine", id: ID });
    verifierLaCommande.mockResolvedValue({ statut: "envoyee", id: ID });
    expect(await demanderRefaire(entree())).toEqual({ statut: "attente", id: ID });
  });

  it("incertaine puis la vérification dit refusée : refusée avec la raison", async () => {
    chargerEtat.mockResolvedValue(lecture());
    envoyerLaCommande.mockResolvedValue({ statut: "incertaine", id: ID });
    verifierLaCommande.mockResolvedValue({ statut: "refusee", raison: "Commande inconnue." });
    expect(await demanderRefaire(entree())).toEqual({
      statut: "refusee",
      raison: "Commande inconnue.",
    });
  });

  it("la vérification elle-même échoue : toujours « incertaine »", async () => {
    chargerEtat.mockResolvedValue(lecture());
    envoyerLaCommande.mockResolvedValue({ statut: "incertaine", id: ID });
    verifierLaCommande.mockRejectedValue(new Error("réseau"));
    expect(await demanderRefaire(entree())).toEqual({ statut: "incertaine", id: ID });
  });

  it("refusée par la source : la raison est rendue telle quelle", async () => {
    chargerEtat.mockResolvedValue(lecture());
    envoyerLaCommande.mockResolvedValue({
      statut: "refusee",
      raison: "Le texte a changé depuis ta lecture : relis-le puis recommence.",
    });
    expect(await demanderRefaire(entree())).toMatchObject({
      statut: "refusee",
      raison: expect.stringMatching(/texte a changé/),
    });
  });

  it("entrée invalide ou livre illisible : refusée sans rien envoyer", async () => {
    expect(await demanderRefaire({ nimporte: "quoi" })).toMatchObject({ statut: "refusee" });
    chargerEtat.mockResolvedValue({ statut: "erreur", code: "hors_ligne", message: "x" });
    expect(await demanderRefaire(entree())).toMatchObject({ statut: "refusee" });
    expect(envoyerLaCommande).not.toHaveBeenCalled();
  });
});

describe("suivreCommande : l'issue lue dans l'état du livre", () => {
  const avec = (traitees: unknown[]) =>
    lecture({ ...termine, commandesTraitees: traitees } as typeof termine);

  it("pas encore traitée : en attente", async () => {
    chargerEtat.mockResolvedValue(avec([]));
    expect(await suivreCommande({ livre: termine.id, id: ID })).toEqual({ statut: "en_attente" });
  });
  it("acceptée", async () => {
    chargerEtat.mockResolvedValue(avec([{ id: ID, resultat: "acceptee", raison: null }]));
    expect(await suivreCommande({ livre: termine.id, id: ID })).toEqual({ statut: "acceptee" });
  });
  it("refusée : la raison du moteur", async () => {
    chargerEtat.mockResolvedValue(
      avec([{ id: ID, resultat: "refusee", raison: "Le schéma a déjà été refait." }]),
    );
    expect(await suivreCommande({ livre: termine.id, id: ID })).toEqual({
      statut: "refusee",
      raison: "Le schéma a déjà été refait.",
    });
  });
  it("livre illisible : on ne sait pas, jamais « acceptée »", async () => {
    chargerEtat.mockResolvedValue({ statut: "erreur", code: "hors_ligne", message: "x" });
    expect(await suivreCommande({ livre: termine.id, id: ID })).toEqual({ statut: "inconnue" });
  });
  it("entrée invalide : inconnue", async () => {
    expect(await suivreCommande({ livre: "../x", id: ID })).toEqual({ statut: "inconnue" });
  });
});
