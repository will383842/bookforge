/** Branches limites de la lecture : formes inattendues, champs trop longs, sources ambiguës. */
import { describe, expect, it } from "vitest";
import { construireBlocs, enligne, texteBrut } from "./blocs";
import { preparerCommentaire, preparerRefaire, preparerRemplacement } from "./commandes";
import { analyserSource } from "./correspondance";
import { issueCommande } from "./issue";
import { evaluerSelection, MAX_PASSAGE } from "./passage";

const EMP = "a".repeat(64);
const base = { id: "cmd-0001", livre: "ex-termine", numero: 1, empreinte: EMP };

describe("blocs : cas limites", () => {
  it("n'affiche jamais un lien portant un identifiant (user:mdp@)", () => {
    const e = enligne("[x](https://user:mdp@exemple.fr/a)");
    expect(e.every((x) => x.t !== "lien")).toBe(true);
    expect(e.map((x) => x.v).join("")).toContain("[x]");
  });
  it("garde un lien https sans identifiant", () => {
    expect(enligne("[x](https://exemple.fr/a)")).toEqual([
      { t: "lien", v: "x", href: "https://exemple.fr/a" },
    ]);
  });
  it("liste ordonnée suivie d'une liste non ordonnée : deux listes", () => {
    const { blocs } = construireBlocs("1. un\n2. deux\n- puce\n- autre");
    expect(blocs.map((b) => (b.type === "liste" ? b.ordonnee : b.type))).toEqual([true, false]);
  });
  it("balise de lexique sans terme : texte lisible, sans balise, signalé simplifié", () => {
    const r = construireBlocs("Le {{lexique:}} protège.");
    expect(r.simplifie).toBe(true);
    expect(texteBrut(r.blocs)).not.toMatch(/\{\{/);
  });
  it("encadré d'une variante inconnue : rendu simplifié, jamais une balise visible", () => {
    const r = construireBlocs("{{encadre:inconnu}}Texte.{{/encadre}}");
    expect(r.simplifie).toBe(true);
    expect(texteBrut(r.blocs)).toBe("Texte.");
  });
});

describe("issue : commandesTraitees mal formée", () => {
  it.each([
    ["non tableau", { commandesTraitees: "x" }],
    ["élément non objet", { commandesTraitees: [null, 3, "a"] }],
    ["élément sans identifiant", { commandesTraitees: [{ resultat: "acceptee" }] }],
    ["résultat inconnu", { commandesTraitees: [{ id: "cmd-1", resultat: "peut-être" }] }],
  ])("%s : la commande reste en attente", (_n, etat) => {
    expect(issueCommande(etat, "cmd-1")).toEqual({ statut: "en_attente" });
  });
});

describe("commandes : champs trop longs", () => {
  it("remarque trop longue (commentaire)", () => {
    const r = preparerCommentaire({
      ...base,
      texte: "Un passage.",
      selection: "Un passage.",
      commentaire: "x".repeat(5001),
    });
    expect(r).toEqual({
      ok: false,
      raison: "Ta remarque est trop long : 1 caractère de trop (5000 au plus).",
    });
  });
  it("remarque trop longue (refaire)", () => {
    const r = preparerRefaire({ ...base, remarque: "x".repeat(5002) });
    expect(r.ok).toBe(false);
  });
  it("nouvelle phrase trop longue, vide, identique", () => {
    const e = { ...base, texte: "Une phrase.", avant: "Une phrase." };
    expect(preparerRemplacement({ ...e, apres: "x".repeat(2001) }).ok).toBe(false);
    expect(preparerRemplacement({ ...e, apres: " " })).toEqual({
      ok: false,
      raison: "Écris la phrase qui doit la remplacer.",
    });
    expect(preparerRemplacement({ ...e, apres: "Une phrase." })).toEqual({
      ok: false,
      raison: "La nouvelle phrase est identique à l'ancienne.",
    });
  });
  it("chapitre non lu : refusé pour les trois", () => {
    const e = { ...base, empreinte: null, texte: "T.", selection: "T.", avant: "T." };
    expect(preparerCommentaire({ ...e, commentaire: "x" }).ok).toBe(false);
    expect(preparerRemplacement({ ...e, apres: "y" }).ok).toBe(false);
    expect(preparerRefaire({ ...e, remarque: "x" }).ok).toBe(false);
  });
  it("commande refusée par le contrat : phrase générique, jamais une erreur brute", () => {
    const r = preparerRefaire({ ...base, id: "pas un identifiant !", remarque: "x" });
    expect(r).toEqual({ ok: false, raison: "Cette demande n'est pas valide." });
  });
  it("sélection trop longue et absente : phrases dédiées", () => {
    const long = "mot ".repeat(600);
    const r = preparerCommentaire({
      ...base,
      texte: long,
      selection: long,
      commentaire: "x",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.raison).toMatch(/trop long/);
  });
});

describe("passage : blocs ambigus ou trop longs", () => {
  it("un bloc répété dans la source : à élargir", () => {
    const source = "Un **mot** ici.\n\nAutre.\n\nUn **mot** ici.";
    const r = evaluerSelection(source, "Un mot ici.", analyserSource(source));
    expect(r).toEqual({ statut: "repete", nombre: 2 });
  });
  it("un bloc dont la source dépasse la limite : trop long, avec le dépassement", () => {
    const source = `**a** ${"x".repeat(MAX_PASSAGE)}`;
    const r = evaluerSelection(source, `a ${"x".repeat(MAX_PASSAGE)}`.slice(0, MAX_PASSAGE), {
      rendu: `a ${"x".repeat(MAX_PASSAGE)}`,
      paragraphes: [{ source, rendu: `a ${"x".repeat(MAX_PASSAGE)}`.slice(0, MAX_PASSAGE) }],
    });
    expect(r.statut).toBe("trop_long");
  });
  it("aiguille vide : zéro occurrence", () => {
    expect(evaluerSelection("abc", "").statut).toBe("vide");
  });
  it("analyse : lignes vides multiples ignorées", () => {
    expect(analyserSource("\n\n\nA.\n\n\n\nB.\n").paragraphes.map((p) => p.source)).toEqual([
      "A.",
      "B.",
    ]);
  });
});
