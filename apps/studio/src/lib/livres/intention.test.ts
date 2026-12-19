import { describe, expect, it } from "vitest";
import {
  DELAI_SUIVI_MS,
  delaiSuivi,
  TENTATIVES_SUIVI_MAX,
  cleContenu,
  doitChangerIdentifiant,
  etatApresIssue,
  etatApresVerification,
  intentionInitiale,
  intentionApresEnvoi,
} from "./intention";

const cmd = (id: string, plafond: number) => ({
  version: 1,
  id,
  livre: "ex-1",
  type: "changer_plafond",
  plafondCentimes: plafond,
});

describe("identifiant d'une intention (règle 9)", () => {
  it("la clé de contenu ignore l'identifiant et l'ordre des champs", () => {
    expect(cleContenu(cmd("cmd-a", 6000))).toBe(cleContenu(cmd("cmd-b", 6000)));
    expect(cleContenu(cmd("a", 6000))).not.toBe(cleContenu(cmd("a", 8000)));
    expect(cleContenu({ b: 1, a: 2, id: "x" })).toBe(cleContenu({ id: "y", a: 2, b: 1 }));
  });
  it("premier envoi : l'identifiant fourni sert", () => {
    expect(doitChangerIdentifiant(intentionInitiale(), cleContenu(cmd("a", 1)))).toBe(false);
  });
  it("plafond 60 $ envoyé puis 80 $ : nouvel identifiant", () => {
    const cle60 = cleContenu(cmd("a", 6000));
    const apres = intentionApresEnvoi(intentionInitiale(), cle60, "envoyee");
    expect(doitChangerIdentifiant(apres, cleContenu(cmd("a", 8000)))).toBe(true);
  });
  it("même contenu après une issue obtenue : nouvel identifiant", () => {
    const cle = cleContenu(cmd("a", 6000));
    const apres = intentionApresEnvoi(intentionInitiale(), cle, "envoyee");
    expect(doitChangerIdentifiant(apres, cle)).toBe(true);
  });
  it("après « incertaine » : même identifiant pour le même contenu seulement", () => {
    const cle = cleContenu(cmd("a", 6000));
    const apres = intentionApresEnvoi(intentionInitiale(), cle, "incertaine");
    expect(doitChangerIdentifiant(apres, cle)).toBe(false);
    expect(doitChangerIdentifiant(apres, cleContenu(cmd("a", 8000)))).toBe(true);
  });
  it("un refus immédiat est une issue obtenue : nouvel identifiant", () => {
    const cle = cleContenu(cmd("a", 6000));
    const apres = intentionApresEnvoi(intentionInitiale(), cle, "refusee");
    expect(doitChangerIdentifiant(apres, cle)).toBe(true);
  });
});

describe("suivi jusqu'à l'issue", () => {
  const attente = { phase: "en_attente", id: "cmd-1" } as const;
  it("bornes explicites, pas de sondage serré", () => {
    expect(DELAI_SUIVI_MS).toBeGreaterThanOrEqual(15_000);
    expect(TENTATIVES_SUIVI_MAX).toBeGreaterThan(0);
    expect(TENTATIVES_SUIVI_MAX).toBeLessThanOrEqual(20);
  });
  it("première lecture rapide, les suivantes espacées", () => {
    expect(delaiSuivi(0)).toBeLessThan(DELAI_SUIVI_MS);
    expect(delaiSuivi(1)).toBe(DELAI_SUIVI_MS);
  });
  it("acceptée", () => {
    expect(etatApresIssue(attente, { statut: "acceptee" })).toEqual({
      phase: "acceptee",
      id: "cmd-1",
    });
  });
  it("refusée avec sa raison", () => {
    expect(etatApresIssue(attente, { statut: "refusee", raison: "Plafond trop haut." })).toEqual({
      phase: "refusee",
      raison: "Plafond trop haut.",
    });
  });
  it("empreinte périmée reconnue dans un refus tardif", () => {
    const e = etatApresIssue(attente, {
      statut: "refusee",
      raison: "Le texte a changé depuis ta lecture : relis-le puis recommence.",
    });
    expect(e).toMatchObject({ phase: "refusee", perimee: true });
  });
  it("toujours en attente : on continue, puis après la borne on propose d'actualiser", () => {
    expect(etatApresVerification(attente, { statut: "en_attente" }, 1)).toEqual(attente);
    const fin = etatApresVerification(attente, { statut: "en_attente" }, TENTATIVES_SUIVI_MAX);
    expect(fin).toEqual({ phase: "attente_longue", id: "cmd-1" });
  });
  it("ne touche pas un état qui n'est plus en attente", () => {
    const rep = { phase: "repos" } as const;
    expect(etatApresVerification(rep, { statut: "acceptee" }, 1)).toEqual(rep);
  });
});
